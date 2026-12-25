"""Scritture della sync nel database (RNF-03, spec 6.2, 6.4, 6.5, 6.9).

Un push gira in una sola transazione, quella della richiesta, perché `app.user_id` vale
fino al commit. La prima istruzione blocca la riga dell'utente in `app_user`: i push dello
stesso utente vanno in fila e i `server_seq` arrivano al commit in ordine, senza buchi.
Ogni riga ha il suo savepoint: una riga rifiutata non fa cadere le altre.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable, Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import ValidationError
from sqlalchemy import (
    ColumnElement,
    RowMapping,
    Table,
    and_,
    delete,
    func,
    insert,
    select,
    text,
    update,
)
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.orm import Session

from tara_api.db.models import AppUser, NutrientValue, SyncMeta
from tara_api.sync_wire import (
    CLOCK_TOLERANCE_SECONDS,
    ORDER,
    TABLES,
    WIRE_MODELS,
    Change,
    FoodRow,
    PullResponse,
    PushRequest,
    PushResult,
    Version,
    WireRow,
    parse_row,
    server_values,
    to_wire,
    wins,
    wire_key,
)

CONSENT = "consent_record"

Stored = Mapping[Any, Any]
"""Una riga letta dal database, con i nomi del server."""

FOOD_REFS = {
    "favorite_food": "food_id",
    "saved_meal_item": "food_id",
    "recipe_item": "ingredient_food_id",
}
"""Colonne che puntano a un alimento generico o dell'utente (`food_ref_allowed`)."""

NATURAL_KEYS: dict[str, tuple[str, ...]] = {
    "day_type_target": ("day_type_id", "valid_from"),
    "day_plan": ("date",),
    "day_type_water": ("day_type_id",),
    "favorite_food": ("food_id",),
    "weight_entry": ("date",),
    "diary_entry": ("date", "plan_item_id"),
    "supplement_intake": ("date", "dose_id"),
}
"""Tabelle senza figli con un'unicità oltre all'id (spec 6.2), sempre per utente: due righe
vive con la stessa chiave sono la stessa riga, e la più vecchia diventa un tombstone."""


class AccountGoneError(Exception):
    """L'account è stato cancellato: il push non può ricreare l'utente."""


class ConsentMissingError(Exception):
    """Righe di dati senza un consenso `health_data` attivo."""


class SeqCounter:
    """I `server_seq` del push, dopo l'ultimo assegnato all'utente."""

    def __init__(self, last: int) -> None:
        self.value = last

    def __call__(self) -> int:
        self.value += 1
        return self.value


def lock_user(session: Session, user_id: uuid.UUID) -> int:
    """Blocca la riga dell'utente e restituisce il suo ultimo `server_seq`; la crea se manca,
    ma mai per un account cancellato (R15)."""
    lock = text("UPDATE app_user SET sync_seq = sync_seq WHERE id = :uid RETURNING sync_seq")
    params = {"uid": user_id}
    seq = session.scalar(lock, params)
    if seq is None:
        session.execute(
            text(
                "INSERT INTO app_user (id) SELECT :uid WHERE NOT EXISTS "
                "(SELECT 1 FROM account_deletion WHERE user_id = :uid) ON CONFLICT DO NOTHING"
            ),
            params,
        )
        seq = session.scalar(lock, params)
    # A new statement sees a DELETE /v1/me committed while this push waited for the lock.
    deleted = session.scalar(
        text("SELECT EXISTS (SELECT 1 FROM account_deletion WHERE user_id = :uid)"), params
    )
    if seq is None or deleted:
        raise AccountGoneError
    return int(seq)


def has_active_consent(session: Session, user_id: uuid.UUID) -> bool:
    return bool(
        session.scalar(
            text(
                "SELECT EXISTS (SELECT 1 FROM consent_record WHERE user_id = :uid "
                "AND purpose = 'health_data' AND revoked_at IS NULL AND deleted_at IS NULL)"
            ),
            {"uid": user_id},
        )
    )


def consent_changes(session: Session, user_id: uuid.UUID) -> list[Change]:
    """Tutte le righe di consenso dell'utente, e nient'altro: viaggiano con il 403 del pull,
    così una revoca arriva anche ai telefoni a cui il server non manda più dati (spec 6.9).

    Senza cursore né taglio dell'eco: sono poche, e il telefono che ha dato il consenso può
    risultare l'origine anche della riga revocata (`_apply_consent`)."""
    table = TABLES[CONSENT]
    query = select(table).where(table.c.user_id == user_id).order_by(table.c.server_seq)
    return [
        Change(table=CONSENT, row=to_wire(CONSENT, row))
        for row in session.execute(query).mappings()
    ]


def push_changes(session: Session, user_id: uuid.UUID, request: PushRequest) -> list[PushResult]:
    """Applica un lotto e restituisce un esito per riga, nell'ordine della richiesta.

    Prima le righe di consenso, poi le altre nell'ordine del contratto (genitori prima). Se
    il lotto ha righe di dati e, dopo il consenso, l'utente non ne ha uno attivo, solleva
    `ConsentMissingError` senza scrivere righe di dati: le righe di consenso già applicate,
    con il loro `sync_seq`, restano da salvare, perché una revoca deve arrivare al server
    anche se i dati vengono rifiutati (R23, spec 6.9). Non fa commit.
    """
    last = lock_user(session, user_id)
    counter = SeqCounter(last)
    # Deferred keys and `food_ref_allowed` fail on the row that breaks them, inside its
    # savepoint, instead of at commit. Rows arrive parents first, so nothing waits.
    session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))

    def rank(item: tuple[int, Change]) -> tuple[int, int]:
        table = item[1].table
        return (table != CONSENT, ORDER.index(table) if table in ORDER else len(ORDER))

    results: dict[int, PushResult] = {}
    consent_checked = False
    for index, change in sorted(enumerate(request.changes), key=rank):
        if change.table != CONSENT and not consent_checked:
            if not has_active_consent(session, user_id):
                _save_seq(session, user_id, last, counter.value)
                raise ConsentMissingError
            consent_checked = True
        mark = counter.value
        result = apply_change(session, user_id, request.device_id, change, counter)
        if result.status == "rejected":
            counter.value = mark  # its savepoint is gone, and so are its numbers
        results[index] = result
    _save_seq(session, user_id, last, counter.value)
    return [results[i] for i in range(len(request.changes))]


def _save_seq(session: Session, user_id: uuid.UUID, last: int, seq: int) -> None:
    if seq != last:
        session.execute(
            text("UPDATE app_user SET sync_seq = :seq WHERE id = :uid"),
            {"seq": seq, "uid": user_id},
        )


def apply_change(
    session: Session,
    user_id: uuid.UUID,
    device_id: uuid.UUID,
    change: Change,
    next_seq: Callable[[], int],
) -> PushResult:
    """Applica una riga in un savepoint: `applied`, `stale` con la riga del server, oppure
    `rejected` con il motivo."""
    table = change.table
    key = wire_key(table, change.row)

    def rejected(reason: str) -> PushResult:
        return PushResult(table=table, key=key, status="rejected", reason=reason)

    if table not in WIRE_MODELS:
        return rejected("invalid")
    try:
        row = parse_row(table, change.row)
    except ValidationError:
        return rejected("invalid")
    if row.user_id != user_id:
        return rejected("wrong_user")
    if row.updated_at > datetime.now(UTC) + timedelta(seconds=CLOCK_TOLERANCE_SECONDS):
        return rejected("clock_ahead")
    writer = _RowWriter(session, user_id, device_id, table, row, next_seq)
    try:
        with session.begin_nested():
            outcome = writer.apply()
    except IntegrityError as exc:
        return rejected(constraint_reason(exc))
    except DataError:
        return rejected("invalid")
    if isinstance(outcome, str):
        return rejected(outcome)
    status, server_row = outcome
    return PushResult(table=table, key=key, status=status, row=server_row)


def constraint_reason(exc: IntegrityError) -> str:
    sqlstate = getattr(exc.orig, "sqlstate", None)
    diag = getattr(exc.orig, "diag", None)
    constraint = getattr(diag, "constraint_name", None)
    if sqlstate == "23505":
        return f"unique:{constraint}"
    if constraint == "food_ref_allowed":
        return "food_not_allowed"
    return "invalid"


Outcome = tuple[Any, dict[str, Any] | None] | str
"""`(status, riga per stale)` oppure il motivo di un rifiuto."""


class _RowWriter:
    """Precedenza e scrittura di una riga già validata, dentro il suo savepoint."""

    def __init__(
        self,
        session: Session,
        user_id: uuid.UUID,
        device_id: uuid.UUID,
        table: str,
        row: WireRow,
        next_seq: Callable[[], int],
    ) -> None:
        self.session = session
        self.user_id = user_id
        self.device_id = device_id
        self.name = table
        self.table: Table = TABLES[table]
        self.row = row
        self.values = server_values(table, row)
        self.next_seq = next_seq

    def apply(self) -> Outcome:
        if self._owned_by_someone_else():
            return "wrong_user"
        existing = self._find(self._primary_key())
        incoming = Version(self.row.updated_at, self.device_id)
        if existing is not None:
            if self.name == CONSENT:
                return self._apply_consent(existing)
            if not wins(incoming, _version(existing)):
                return "stale", self._wire(existing)
        if not self._food_ref_allowed(existing):
            return "food_not_allowed"
        other = self._natural_twin()
        if other is not None:
            if not wins(incoming, _version(other)):
                # The newcomer loses: it is kept as a tombstone with the winner's version.
                instant = other["updated_at"]
                self.values |= {"deleted_at": instant, "updated_at": instant}
                self._write(existing, other["origin_device"])
                stored = self._find(self._primary_key())
                assert stored is not None
                return "stale", self._wire(stored)
            self._tombstone(other)
        self._write(existing, self.device_id)
        return "applied", None

    def _primary_key(self) -> dict[str, Any]:
        columns = [c.name for c in self.table.primary_key.columns]
        return {c: self.user_id if c == "user_id" else self.values[c] for c in columns}

    def _where(self, key: Mapping[str, Any]) -> ColumnElement[bool]:
        return and_(*(self.table.c[c] == v for c, v in key.items()))

    def _owned_by_someone_else(self) -> bool:
        """La chiave è di una riga visibile ma non dell'utente: un generico del catalogo.

        Va letta senza `FOR UPDATE`: sotto la RLS di `tara_api` il blocco applica la policy
        di scrittura, che nasconde i generici. Le righe personali di altri utenti restano
        invisibili, e il loro id fallisce poi come `unique:pk_<tabella>`.
        """
        query = select(self.table.c.user_id).where(self._where(self._primary_key()))
        found = self.session.execute(query).first()
        return found is not None and found.user_id != self.user_id

    def _find(self, key: Mapping[str, Any]) -> RowMapping | None:
        query = select(self.table).where(self._where(key)).with_for_update()
        return self.session.execute(query).mappings().one_or_none()

    def _wire(self, stored: Stored) -> dict[str, Any]:
        nutrients = None
        if self.name == "food":
            nutrients = [
                dict(n)
                for n in self.session.execute(
                    select(NutrientValue.__table__).where(NutrientValue.food_id == stored["id"])
                ).mappings()
            ]
        return to_wire(self.name, stored, nutrients)

    def _write(self, existing: Stored | None, origin: uuid.UUID) -> None:
        data = self.values | {
            "user_id": self.user_id,
            "server_seq": self.next_seq(),
            "origin_device": origin,
            "received_at": func.now(),
        }
        if existing is None:
            self.session.execute(insert(self.table).values(data))
        else:
            # Every column is explicit: the ORM's `onupdate` of food.updated_at never runs.
            key = self._primary_key()
            self.session.execute(update(self.table).where(self._where(key)).values(data))
        if isinstance(self.row, FoodRow):
            self._replace_nutrients(self.row)

    def _replace_nutrients(self, food: FoodRow) -> None:
        self.session.execute(delete(NutrientValue).where(NutrientValue.food_id == food.id))
        if food.nutrients:
            self.session.execute(
                insert(NutrientValue),
                [
                    {
                        "food_id": food.id,
                        "nutrient_code": n.code,
                        "amount_per_100": n.amount_per_100,
                        "provenance": n.provenance,
                        "confidence": float(n.confidence),
                    }
                    for n in food.nutrients
                ],
            )

    def _food_ref_allowed(self, existing: Stored | None) -> bool:
        """Lo stesso controllo del trigger `food_ref_allowed`, per rispondere riga per riga:
        quando il riferimento è nuovo o cambia, e quando una riga tolta torna viva, perché il
        suo alimento può essere stato purgato nel frattempo."""
        column = FOOD_REFS.get(self.name)
        if column is None:
            return True
        food_id = self.values[column]
        revived = (
            existing is not None
            and existing["deleted_at"] is not None
            and self.values["deleted_at"] is None
        )
        if existing is not None and existing[column] == food_id and not revived:
            return True
        return bool(
            self.session.scalar(
                text(
                    "SELECT EXISTS (SELECT 1 FROM food WHERE id = :food "
                    "AND (user_id IS NULL OR user_id = :uid))"
                ),
                {"food": food_id, "uid": self.user_id},
            )
        )

    def _natural_twin(self) -> RowMapping | None:
        """Un'altra riga viva dell'utente con la stessa chiave naturale."""
        columns = NATURAL_KEYS.get(self.name)
        if columns is None or self.values["deleted_at"] is not None:
            return None
        key = {c: self.values[c] for c in columns}
        if any(v is None for v in key.values()):
            return None  # a diary entry outside the plan has no natural key
        query = (
            select(self.table)
            .where(
                self._where(key | {"user_id": self.user_id}),
                self.table.c.id != self.values["id"],
                self.table.c.deleted_at.is_(None),
            )
            .with_for_update()
        )
        return self.session.execute(query).mappings().first()

    def _tombstone(self, other: Stored) -> None:
        instant = self.row.updated_at
        self.session.execute(
            update(self.table)
            .where(self.table.c.id == other["id"])
            .values(
                deleted_at=instant,
                updated_at=instant,
                origin_device=self.device_id,
                server_seq=self.next_seq(),
                received_at=func.now(),
            )
        )

    def _apply_consent(self, existing: Stored) -> Outcome:
        """Solo aggiunte, più la revoca: `revoked_at` da vuoto a valorizzato, o più avanti se
        un altro telefono revoca dopo (spec 6.9). Mai indietro e mai di nuovo vuoto."""
        changed = {c for c, v in self.values.items() if c != "updated_at" and existing[c] != v}
        if not changed:
            return "stale", self._wire(existing)
        if changed == {"revoked_at"} and _revokes_later(self.values, existing):
            # The revocation always lands, but the version never moves backwards.
            origin = self.device_id
            if not wins(Version(self.row.updated_at, self.device_id), _version(existing)):
                self.values["updated_at"] = existing["updated_at"]
                origin = existing["origin_device"]
            self._write(existing, origin)
            return "applied", None
        return "consent_append_only"


def _revokes_later(values: Mapping[str, Any], existing: Stored) -> bool:
    revoked, known = values["revoked_at"], existing["revoked_at"]
    return revoked is not None and (known is None or revoked > known)


def _version(row: Stored) -> Version:
    return Version(row["updated_at"], row["origin_device"])


def pull_changes(
    session: Session,
    user_id: uuid.UUID,
    device_id: uuid.UUID,
    since: int,
    limit: int,
    epoch: uuid.UUID | None,
) -> PullResponse:
    """Le righe dell'utente con `server_seq > since`, al massimo `limit`, in ordine.

    `reset` se il telefono ha un `epoch` diverso da quello del server (ripristino da backup)
    o un cursore sotto `purged_seq` (tombstone già purgati); con `since=0` il telefono sta
    già scaricando tutto. Le righe scritte da `device_id` contano per `next` ma non
    viaggiano: sono le sue (spec 6.4).
    """
    server_epoch = session.scalar(select(SyncMeta.epoch))
    assert server_epoch is not None
    user = session.execute(
        select(AppUser.sync_seq, AppUser.purged_seq).where(AppUser.id == user_id)
    ).first()
    last, purged = (user.sync_seq, user.purged_seq) if user is not None else (0, 0)
    if (0 < since < purged) or (epoch is not None and epoch != server_epoch):
        return PullResponse(epoch=server_epoch, changes=[], next=0, has_more=False, reset=True)

    # Each statement sees its own snapshot: rows are read only up to the `sync_seq` read
    # above, all committed by then. A row pushed meanwhile has a higher seq: next round.
    found: list[tuple[int, str, RowMapping]] = []
    for name in ORDER:
        found += [
            (row["server_seq"], name, row)
            for row in _read_table(session, name, user_id, since, last, limit + 1)
        ]
    # A purge committed during the reads (another device's push, the nightly job) may have
    # removed a tombstone after `since` that the reads skipped: the phone must start over.
    if 0 < since < _purged_seq(session, user_id):
        return PullResponse(epoch=server_epoch, changes=[], next=0, has_more=False, reset=True)
    found.sort(key=lambda item: item[0])
    page = found[:limit]
    others = [(name, row) for _, name, row in page if row["origin_device"] != device_id]
    nutrients = nutrients_of([row["id"] for name, row in others if name == "food"], session)
    return PullResponse(
        epoch=server_epoch,
        changes=[
            Change(
                table=name,
                row=to_wire(name, row, nutrients.get(row["id"]) if name == "food" else None),
            )
            for name, row in others
        ],
        next=page[-1][0] if page else since,
        has_more=len(found) > limit,
        reset=False,
    )


def nutrients_of(food_ids: list[uuid.UUID], session: Session) -> dict[uuid.UUID, list[Stored]]:
    by_food: dict[uuid.UUID, list[Stored]] = {}
    if food_ids:
        query = select(NutrientValue.__table__).where(NutrientValue.food_id.in_(food_ids))
        for value in session.execute(query).mappings():
            by_food.setdefault(value["food_id"], []).append(value)
    return by_food


def _read_table(
    session: Session, name: str, user_id: uuid.UUID, since: int, last: int, limit: int
) -> list[RowMapping]:
    table = TABLES[name]
    query = (
        select(table)
        .where(
            table.c.user_id == user_id,
            table.c.server_seq > since,
            table.c.server_seq <= last,
        )
        .order_by(table.c.server_seq)
        .limit(limit)
    )
    return list(session.execute(query).mappings())


def _purged_seq(session: Session, user_id: uuid.UUID) -> int:
    return int(session.scalar(select(AppUser.purged_seq).where(AppUser.id == user_id)) or 0)
