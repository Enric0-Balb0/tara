"""`POST /v1/sync/push` (RNF-03, spec 6.2, 6.4, 6.9): vince l'ultima scrittura per riga.

Quasi tutti i test passano dal client HTTP con la sessione del test (ruolo `tara`, tutto
annullato alla fine). Due usano connessioni vere con dati committati: i push concorrenti e
il giro completo come `tara_api` (R13); puliscono come `tara`.
"""

from __future__ import annotations

import re
import threading
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta, timezone
from decimal import Decimal
from types import UnionType
from typing import Annotated, Any, Literal, Union, cast, get_args, get_origin

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tara_api import sync
from tara_api.auth import AuthenticatedUser, current_user
from tara_api.db.models import AccountDeletion, AppUser
from tara_api.db.session import get_session
from tara_api.main import app
from tara_api.sync_store import (
    AccountGoneError,
    ConsentMissingError,
    constraint_reason,
    lock_user,
    push_changes,
)
from tara_api.sync_wire import (
    MIN_SCHEMA_VERSION,
    SERVER_COLUMNS,
    WIRE_MODELS,
    Change,
    PushRequest,
    RecipeRow,
    Version,
    parse_row,
    to_wire_instant,
    wins,
)
from tests.sync_rows import CONTRACT, TABLES, example_rows, insert_generic_food, insert_row

USER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000a1")
OTHER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000a2")
DEVICE_A = uuid.UUID("0190a3c4-0000-7000-8000-00000000000a")
DEVICE_B = uuid.UUID("0190a3c4-0000-7000-8000-00000000000b")
T0 = "2026-12-05T10:41:00.000Z"
T1 = "2026-12-05T10:42:00.123Z"
T2 = "2026-12-05T10:43:00.456Z"
T3 = "2026-12-05T10:44:00.789Z"
ISO_INSTANT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")
URL = "/v1/sync/push"

Changes = list[tuple[str, dict[str, Any]]]


def body(
    changes: Changes, *, device: uuid.UUID = DEVICE_A, schema_version: int = MIN_SCHEMA_VERSION
) -> dict[str, Any]:
    return {
        "device_id": str(device),
        "schema_version": schema_version,
        "changes": [{"table": table, "row": row} for table, row in changes],
    }


def push(api: TestClient, changes: Changes, device: uuid.UUID = DEVICE_A) -> list[dict[str, Any]]:
    response = api.post(URL, json=body(changes, device=device))
    assert response.status_code == 200, response.text
    results: list[dict[str, Any]] = response.json()["results"]
    return results


def stored(session: Session, table: str, **key: Any) -> dict[str, Any]:
    where = " AND ".join(f"{column} = :{column}" for column in key)
    row = session.execute(text(f"SELECT * FROM {table} WHERE {where}"), key).mappings().one()
    return dict(row)


def count(session: Session, table: str, **key: Any) -> int:
    where = " AND ".join(f"{column} = :{column}" for column in key) or "true"
    return int(session.scalar(text(f"SELECT count(*) FROM {table} WHERE {where}"), key) or 0)


def instant(value: str) -> datetime:
    return datetime.fromisoformat(value)


def wire_now(delta: timedelta) -> str:
    return to_wire_instant(datetime.now(UTC) + delta)


@pytest.fixture
def api(client: TestClient) -> TestClient:
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(id=USER_ID, email=None)
    return client


@pytest.fixture
def generic(session: Session) -> uuid.UUID:
    return insert_generic_food(session)


@pytest.fixture
def rows(generic: uuid.UUID) -> dict[str, dict[str, Any]]:
    return example_rows(USER_ID, generic)


@pytest.fixture
def consented(api: TestClient, rows: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """L'utente ha dato il consenso: la sua riga arriva con un push, che crea `app_user`."""
    assert push(api, [("consent_record", rows["consent_record"])])[0]["status"] == "applied"
    return rows


def renamed(row: dict[str, Any], **changes: Any) -> dict[str, Any]:
    return row | changes


# --- Unità --------------------------------------------------------------------------------


def test_wins_compares_instant_then_device_as_text() -> None:
    early = datetime(2026, 12, 5, 10, 42, tzinfo=UTC)
    late = early + timedelta(milliseconds=1)
    assert wins(Version(late, DEVICE_A), Version(early, DEVICE_B))
    assert not wins(Version(early, DEVICE_B), Version(late, DEVICE_A))
    assert wins(Version(early, DEVICE_B), Version(early, DEVICE_A))
    assert not wins(Version(early, DEVICE_A), Version(early, DEVICE_A))


def test_to_wire_instant_matches_to_iso_string() -> None:
    value = datetime(2026, 12, 5, 11, 42, 0, 123456, tzinfo=timezone(timedelta(hours=1)))
    assert to_wire_instant(value) == "2026-12-05T10:42:00.123Z"
    assert to_wire_instant(datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC)) == "2026-01-02T03:04:05.000Z"


def test_wire_models_match_the_contract() -> None:
    """Colonne e nullabilità dal contratto; `food` è più severo (R9) e porta `nutrients`.
    Può mancare sul filo solo ciò che il contratto dice `optional`, e allora vale NULL."""
    stricter = {"food": {"user_id", "source", "created_at", "updated_at"}}
    assert set(WIRE_MODELS) == set(TABLES)
    for table in TABLES:
        columns: dict[str, str] = CONTRACT["tables"][table]["columns"]
        fields = WIRE_MODELS[table].model_fields
        embedded = set(CONTRACT["tables"][table].get("embedded", {}))
        optional = set(CONTRACT["tables"][table].get("optional", []))
        assert set(fields) == set(columns) | embedded, table
        for column, type_ in columns.items():
            nullable = type_.endswith("?") and column not in stricter.get(table, set())
            assert fields[column].is_required() == (column not in optional), (table, column)
            if column in optional:
                assert fields[column].default is None, (table, column)
            accepts_none = WIRE_MODELS[table].model_fields[column].annotation
            assert (type(None) in getattr(accepts_none, "__args__", ())) == nullable, (
                table,
                column,
            )


# --- Accesso, versione, limiti ------------------------------------------------------------


def test_push_requires_token(client: TestClient) -> None:
    response = client.post(URL, json=body([]))
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_push_after_account_deletion_is_gone(
    api: TestClient, session: Session, rows: dict[str, dict[str, Any]]
) -> None:
    session.add(AccountDeletion(user_id=USER_ID, deleted_at=datetime.now(UTC)))
    session.flush()
    response = api.post(URL, json=body([("consent_record", rows["consent_record"])]))
    assert response.status_code == 410
    assert count(session, "app_user", id=USER_ID) == 0
    assert count(session, "consent_record", user_id=USER_ID) == 0


def test_push_old_schema_version_is_426(api: TestClient, rows: dict[str, dict[str, Any]]) -> None:
    response = api.post(
        URL,
        json=body(
            [("consent_record", rows["consent_record"])], schema_version=MIN_SCHEMA_VERSION - 1
        ),
    )
    assert response.status_code == 426
    assert response.json()["detail"] == "Aggiorna l'app"


def test_batch_over_limits_is_413(api: TestClient, rows: dict[str, dict[str, Any]]) -> None:
    water = rows["water_entry"]
    many = [("water_entry", water | {"id": str(uuid.uuid4())}) for _ in range(501)]
    assert api.post(URL, json=body(many)).status_code == 413

    huge = [("user_setting", rows["user_setting"] | {"value": "x" * 1_000_001})]
    assert api.post(URL, json=body(huge)).status_code == 413


def test_push_creates_app_user_when_missing(
    api: TestClient, session: Session, rows: dict[str, dict[str, Any]]
) -> None:
    assert count(session, "app_user", id=USER_ID) == 0
    push(api, [("consent_record", rows["consent_record"])])
    assert stored(session, "app_user", id=USER_ID)["sync_seq"] == 1


# --- Consenso -----------------------------------------------------------------------------


def test_data_push_without_active_consent_is_403(
    api: TestClient, session: Session, rows: dict[str, dict[str, Any]]
) -> None:
    response = api.post(URL, json=body([("meal_slot", rows["meal_slot"])]))
    assert response.status_code == 403
    assert response.json()["detail"] == "Consenso mancante"

    revoked = rows["consent_record"] | {"revoked_at": T2, "updated_at": T2}
    response = api.post(
        URL, json=body([("meal_slot", rows["meal_slot"]), ("consent_record", revoked)])
    )
    assert response.status_code == 403
    # R23: the batch's consent rows are kept, its data rows are not.
    assert stored(session, "consent_record", id=revoked["id"])["revoked_at"] == instant(T2)
    assert count(session, "meal_slot", user_id=USER_ID) == 0
    assert stored(session, "app_user", id=USER_ID)["sync_seq"] == 1

    # A batch of consent rows only is always accepted, a revoked one too.
    other = revoked | {"id": str(uuid.uuid4())}
    assert push(api, [("consent_record", other)])[0]["status"] == "applied"
    assert api.post(URL, json=body([("meal_slot", rows["meal_slot"])])).status_code == 403


def test_revocation_in_a_refused_batch_reaches_other_devices(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    """R23 (spec 6.9): una revoca arriva al server anche se poi i dati vengono rifiutati."""
    revoked = consented["consent_record"] | {"revoked_at": T2, "updated_at": T2}
    response = api.post(
        URL, json=body([("meal_slot", consented["meal_slot"]), ("consent_record", revoked)])
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "Consenso mancante"
    assert stored(session, "consent_record", id=revoked["id"])["revoked_at"] == instant(T2)
    assert count(session, "meal_slot", user_id=USER_ID) == 0

    pull: dict[str, str | int] = {"since": 1, "device_id": str(DEVICE_B)}
    refused = api.get("/v1/sync/pull", params=pull)
    assert refused.status_code == 403
    assert refused.json()["changes"] == [{"table": "consent_record", "row": revoked}]
    # Once device B gives its consent again, its next pull brings A's revocation too.
    again = consented["consent_record"] | {"id": str(uuid.uuid4()), "updated_at": T2}
    assert push(api, [("consent_record", again)], device=DEVICE_B)[0]["status"] == "applied"
    pulled = api.get("/v1/sync/pull", params=pull).json()["changes"]
    assert pulled == [{"table": "consent_record", "row": revoked}]


def test_consent_in_the_same_batch_unlocks_the_data(
    api: TestClient, session: Session, rows: dict[str, dict[str, Any]]
) -> None:
    results = push(
        api, [("meal_slot", rows["meal_slot"]), ("consent_record", rows["consent_record"])]
    )
    assert [r["status"] for r in results] == ["applied", "applied"]
    assert count(session, "meal_slot", user_id=USER_ID) == 1


def test_consent_rows_are_append_only(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    consent = consented["consent_record"]
    key = {"id": consent["id"]}

    changed = push(api, [("consent_record", consent | {"policy_version": "x", "updated_at": T2})])
    assert changed[0]["status"] == "rejected"
    assert changed[0]["reason"] == "consent_append_only"

    revoked = consent | {"revoked_at": T2, "updated_at": T2}
    assert push(api, [("consent_record", revoked)])[0]["status"] == "applied"
    assert stored(session, "consent_record", **key)["revoked_at"] == instant(T2)
    again = push(api, [("consent_record", revoked)])[0]
    assert (again["status"], again["row"]) == ("stale", revoked)

    for change in ({"revoked_at": None}, {"revoked_at": T1}, {"deleted_at": T2}):
        for version in (T2, T3):
            result = push(api, [("consent_record", revoked | change | {"updated_at": version})])[0]
            assert (result["status"], result["reason"]) == ("rejected", "consent_append_only")
    # A later revocation never carries another change with it.
    mixed = revoked | {"revoked_at": T3, "policy_version": "x", "updated_at": T3}
    assert push(api, [("consent_record", mixed)])[0]["reason"] == "consent_append_only"
    assert stored(session, "consent_record", **key)["revoked_at"] == instant(T2)


def test_a_later_revocation_of_a_revoked_consent_reaches_other_devices(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    """Il telefono B revoca senza sapere che A ha già revocato la stessa riga e poi ha dato un
    consenso nuovo: la revoca di B vale anche per quello, quindi deve arrivare ad A."""
    consent = consented["consent_record"]
    first = consent | {"revoked_at": T1, "updated_at": T1}
    again = consent | {"id": str(uuid.uuid4()), "granted_at": T2, "created_at": T2}
    push(api, [("consent_record", first)])
    push(api, [("consent_record", again | {"updated_at": T2})])

    later = consent | {"revoked_at": T3, "updated_at": T3}
    assert push(api, [("consent_record", later)], DEVICE_B)[0]["status"] == "applied"
    row = stored(session, "consent_record", id=consent["id"])
    assert (row["revoked_at"], row["updated_at"]) == (instant(T3), instant(T3))

    pull: dict[str, str | int] = {"since": 3, "device_id": str(DEVICE_A)}
    pulled = api.get("/v1/sync/pull", params=pull).json()["changes"]
    assert pulled == [{"table": "consent_record", "row": later}]


# --- Quantità a pezzi (RF-41) ---------------------------------------------------------------

PIECE_PARENTS = {
    "plan_item": ("meal_slot", "day_type"),
    "diary_entry": ("meal_slot",),
    "recipe_item": ("recipe_food", "recipe"),
    "saved_meal_item": ("saved_meal",),
}


@pytest.fixture(params=sorted(PIECE_PARENTS))
def piece_row(
    request: pytest.FixtureRequest, api: TestClient, consented: dict[str, dict[str, Any]]
) -> tuple[str, dict[str, Any]]:
    """Una riga con i pezzi di ogni tabella che li ha, con i suoi genitori già sul server."""
    table: str = request.param
    parents: Changes = [
        ("food" if parent == "recipe_food" else parent, consented[parent])
        for parent in PIECE_PARENTS[table]
    ]
    assert all(r["status"] == "applied" for r in push(api, parents))
    return table, consented[table] | {"pieces": 1.5, "piece_name": "uovo"}


def test_pieces_are_stored_and_pulled(
    api: TestClient, session: Session, piece_row: tuple[str, dict[str, Any]]
) -> None:
    table, row = piece_row
    assert push(api, [(table, row)])[0]["status"] == "applied"
    saved = stored(session, table, id=row["id"])
    assert (saved["pieces"], saved["piece_name"]) == (Decimal("1.5"), "uovo")
    query: dict[str, str | int] = {"since": 0, "device_id": str(DEVICE_B)}
    pulled = api.get("/v1/sync/pull", params=query).json()["changes"]
    assert {"table": table, "row": row} in pulled


def test_row_without_pieces_from_an_old_app_is_applied_as_grams(
    api: TestClient, session: Session, piece_row: tuple[str, dict[str, Any]]
) -> None:
    """Un'app prima dello schema 19 non conosce le colonne: la riga vale solo in grammi."""
    table, row = piece_row
    old = {c: v for c, v in row.items() if c not in ("pieces", "piece_name")}
    assert push(api, [(table, old)])[0]["status"] == "applied"
    saved = stored(session, table, id=row["id"])
    assert (saved["pieces"], saved["piece_name"]) == (None, None)


def test_old_app_changing_the_grams_clears_the_pieces(
    api: TestClient, session: Session, piece_row: tuple[str, dict[str, Any]]
) -> None:
    """Mai "2 uova" accanto a 200 g cambiati da chi non vede i pezzi."""
    table, row = piece_row
    push(api, [(table, row)])
    grams = "grams_raw" if table == "recipe_item" else "quantity"
    old = {c: v for c, v in row.items() if c not in ("pieces", "piece_name")}
    changed = old | {grams: 200.0, "updated_at": T2}
    assert push(api, [(table, changed)], device=DEVICE_B)[0]["status"] == "applied"
    saved = stored(session, table, id=row["id"])
    assert (saved[grams], saved["pieces"], saved["piece_name"]) == (200, None, None)

    # An older version from the same app loses, and the server row comes back with the fields.
    stale = push(api, [(table, old)])[0]
    assert stale["status"] == "stale"
    assert stale["row"] == changed | {"pieces": None, "piece_name": None}


# --- Precedenza ---------------------------------------------------------------------------


def test_new_row_is_applied_with_server_seq_and_origin_device(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    slot = consented["meal_slot"]
    results = push(api, [("meal_slot", slot)])

    assert results == [
        {
            "table": "meal_slot",
            "key": {"id": slot["id"]},
            "status": "applied",
            "reason": None,
            "row": None,
        }
    ]
    row = stored(session, "meal_slot", id=slot["id"])
    assert row["server_seq"] == 2  # the consent took 1
    assert row["origin_device"] == DEVICE_A
    assert row["received_at"] is not None
    assert row["updated_at"] == instant(T1)
    assert stored(session, "app_user", id=USER_ID)["sync_seq"] == 2


def test_newer_version_wins(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    slot = consented["meal_slot"]
    push(api, [("meal_slot", slot)])
    result = push(api, [("meal_slot", renamed(slot, name="Pranzo", updated_at=T2))], DEVICE_B)[0]

    assert result["status"] == "applied"
    row = stored(session, "meal_slot", id=slot["id"])
    assert (row["name"], row["updated_at"], row["origin_device"]) == (
        "Pranzo",
        instant(T2),
        DEVICE_B,
    )
    assert row["server_seq"] == 3


def test_older_version_is_stale_and_returns_server_row(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    slot, entry = consented["meal_slot"], consented["diary_entry"]
    push(api, [("meal_slot", slot), ("diary_entry", entry)])

    older = renamed(entry, quantity=99.0, updated_at=T0)
    result = push(api, [("diary_entry", older)], DEVICE_B)[0]

    assert result["status"] == "stale"
    assert result["reason"] is None
    assert result["row"] == entry
    assert ISO_INSTANT.match(result["row"]["updated_at"])
    assert stored(session, "diary_entry", id=entry["id"])["quantity"] == 150


def test_equal_instant_is_decided_by_device_id(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    slot = consented["meal_slot"]
    push(api, [("meal_slot", slot)], DEVICE_B)
    lower = push(api, [("meal_slot", renamed(slot, name="Da A"))], DEVICE_A)[0]
    assert lower["status"] == "stale"
    assert lower["row"]["name"] == "Colazione"

    other = consented["day_type"]
    push(api, [("day_type", other)], DEVICE_A)
    higher = push(api, [("day_type", renamed(other, name="Da B"))], DEVICE_B)[0]
    assert higher["status"] == "applied"
    assert stored(session, "day_type", id=other["id"])["name"] == "Da B"


def test_tombstone_wins_when_newer(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    water = consented["water_entry"]
    push(api, [("water_entry", water)])
    tombstone = renamed(water, deleted_at=T2, updated_at=T2)
    assert push(api, [("water_entry", tombstone)], DEVICE_B)[0]["status"] == "applied"
    assert stored(session, "water_entry", id=water["id"])["deleted_at"] == instant(T2)

    late_edit = renamed(water, ml=750.0, updated_at=T1)
    result = push(api, [("water_entry", late_edit)])[0]
    assert result["status"] == "stale"
    assert result["row"]["deleted_at"] == T2


def test_future_updated_at_is_rejected_clock_ahead(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    water = consented["water_entry"]
    ahead = push(api, [("water_entry", renamed(water, updated_at=wire_now(timedelta(minutes=6))))])
    assert (ahead[0]["status"], ahead[0]["reason"]) == ("rejected", "clock_ahead")
    assert count(session, "water_entry", id=water["id"]) == 0

    slightly = push(
        api, [("water_entry", renamed(water, updated_at=wire_now(timedelta(minutes=4))))]
    )
    assert slightly[0]["status"] == "applied"


def test_row_of_other_user_is_rejected_wrong_user(
    api: TestClient, session: Session, generic: uuid.UUID, consented: dict[str, dict[str, Any]]
) -> None:
    water = renamed(consented["water_entry"], user_id=str(OTHER_ID))
    result = push(api, [("water_entry", water)])[0]
    assert (result["status"], result["reason"]) == ("rejected", "wrong_user")
    assert count(session, "water_entry", id=water["id"]) == 0

    # A personal food cannot take over a shared generic's id.
    hijack = consented["food"] | {"id": str(generic), "nutrients": []}
    result = push(api, [("food", hijack)])[0]
    assert (result["status"], result["reason"]) == ("rejected", "wrong_user")
    assert stored(session, "food", id=generic)["user_id"] is None


def test_ingredient_of_other_user_is_rejected_food_not_allowed(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    session.add(AppUser(id=OTHER_ID))
    session.flush()
    others = example_rows(OTHER_ID, uuid.uuid4())
    insert_row(session, "food", others["food"])
    foreign = others["food"]["id"]

    own_food = consented["food"] | {"nutrients": []}
    recipe_food = consented["recipe_food"]
    item = consented["recipe_item"]
    changes: Changes = [
        ("food", own_food),
        ("food", recipe_food),
        ("recipe", consented["recipe"]),
        ("recipe_item", item | {"ingredient_food_id": foreign}),
        ("recipe_item", item | {"id": str(uuid.uuid4()), "ingredient_food_id": own_food["id"]}),
        ("favorite_food", consented["favorite_food"] | {"food_id": foreign}),
        ("saved_meal", consented["saved_meal"]),
        ("saved_meal_item", consented["saved_meal_item"] | {"food_id": foreign}),
        ("water_entry", consented["water_entry"]),
    ]
    results = push(api, changes)

    assert [(r["status"], r["reason"]) for r in results] == [
        ("applied", None),
        ("applied", None),
        ("applied", None),
        ("rejected", "food_not_allowed"),
        ("applied", None),
        ("rejected", "food_not_allowed"),
        ("applied", None),
        ("rejected", "food_not_allowed"),
        ("applied", None),
    ]
    assert count(session, "recipe_item", user_id=USER_ID) == 1
    seqs = session.scalars(
        text(
            "SELECT server_seq FROM (SELECT server_seq, user_id FROM food UNION ALL "
            "SELECT server_seq, user_id FROM recipe UNION ALL "
            "SELECT server_seq, user_id FROM recipe_item UNION ALL "
            "SELECT server_seq, user_id FROM saved_meal UNION ALL "
            "SELECT server_seq, user_id FROM water_entry UNION ALL "
            "SELECT server_seq, user_id FROM consent_record) s WHERE user_id = :u "
            "ORDER BY server_seq"
        ),
        {"u": USER_ID},
    ).all()
    assert seqs == list(range(1, 8))  # rejected rows leave no holes


def test_natural_key_newer_row_tombstones_the_older(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    first = consented["weight_entry"]
    push(api, [("weight_entry", first)], DEVICE_A)
    first_seq = stored(session, "weight_entry", id=first["id"])["server_seq"]

    second = renamed(first, id=str(uuid.uuid4()), kg=81.0, updated_at=T2)
    assert push(api, [("weight_entry", second)], DEVICE_B)[0]["status"] == "applied"

    loser = stored(session, "weight_entry", id=first["id"])
    assert loser["deleted_at"] is not None
    assert (loser["updated_at"], loser["origin_device"]) == (instant(T2), DEVICE_B)
    assert loser["server_seq"] > first_seq
    assert stored(session, "weight_entry", id=second["id"])["deleted_at"] is None

    # The newcomer loses: it is stored and returned as a tombstone with the winner's version.
    third = renamed(first, id=str(uuid.uuid4()), kg=90.0, updated_at=T1)
    result = push(api, [("weight_entry", third)], DEVICE_A)[0]
    assert result["status"] == "stale"
    assert result["row"]["id"] == third["id"]
    assert result["row"]["deleted_at"] is not None
    assert (result["row"]["updated_at"], result["row"]["kg"]) == (T2, 90.0)
    assert stored(session, "weight_entry", id=third["id"])["origin_device"] == DEVICE_B
    live = count(session, "weight_entry", user_id=USER_ID, date=instant(T1).date())
    assert live == 3
    assert (
        session.scalar(
            text("SELECT count(*) FROM weight_entry WHERE user_id = :u AND deleted_at IS NULL"),
            {"u": USER_ID},
        )
        == 1
    )


def test_a_dose_marked_on_two_phones_keeps_the_latest_mark(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    """La stessa dose dello stesso giorno segnata su due telefoni è una riga sola."""
    first = consented["supplement_intake"]
    push(api, [("supplement_intake", first)], DEVICE_A)
    second = renamed(first, id=str(uuid.uuid4()), status="skipped", updated_at=T2)
    assert push(api, [("supplement_intake", second)], DEVICE_B)[0]["status"] == "applied"

    assert stored(session, "supplement_intake", id=first["id"])["deleted_at"] is not None
    kept = stored(session, "supplement_intake", id=second["id"])
    assert (kept["status"], kept["deleted_at"]) == ("skipped", None)

    other_dose = renamed(second, id=str(uuid.uuid4()), dose_id=str(uuid.uuid4()))
    assert push(api, [("supplement_intake", other_dose)], DEVICE_B)[0]["status"] == "applied"
    assert stored(session, "supplement_intake", id=second["id"])["deleted_at"] is None


def test_a_supplement_without_label_values_is_accepted(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    row = renamed(consented["supplement"], label_values=None, brand=None, kind=None, note=None)
    assert push(api, [("supplement", row)])[0]["status"] == "applied"
    assert stored(session, "supplement", id=row["id"])["label_values"] is None


def test_unique_violation_names_the_constraint(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    slot = consented["meal_slot"]
    twin = renamed(slot, id=str(uuid.uuid4()))
    water = consented["water_entry"]
    results = push(api, [("meal_slot", slot), ("meal_slot", twin), ("water_entry", water)])
    assert [(r["status"], r["reason"]) for r in results] == [
        ("applied", None),
        ("rejected", "unique:meal_slot_name_once"),
        ("applied", None),
    ]
    # The rejected insert had taken number 3: its savepoint gave it back.
    assert stored(session, "water_entry", id=water["id"])["server_seq"] == 3
    assert stored(session, "app_user", id=USER_ID)["sync_seq"] == 3


@pytest.mark.parametrize(
    ("table", "change"),
    [
        ("meal_slot", {"extra": 1}),
        ("meal_slot", {"position": "0"}),
        ("meal_slot", {"updated_at": "2026-12-05 10:42"}),
        ("meal_slot", {"name": ""}),
        ("meal_slot", {"position": 2**40}),
        ("water_entry", {"ml": True}),
        ("water_entry", {"date": "05/12/2026"}),
        ("diary_entry", {"nutrients_snapshot": "{}"}),
        ("diary_entry", {"pieces": 0}),
        ("diary_entry", {"pieces": "2"}),
        ("diary_entry", {"pieces": None, "piece_name": "uovo"}),
        ("recipe", {"portions": None}),
        ("recipe", {"cooked_weight_g": 500.0}),
        ("food", {"source": None}),
        ("food", {"user_id": None}),
        ("food", {"barcode": "8001234567890"}),
        ("food", {"nutrients": [{"code": "protein_g", "amount_per_100": 1.0}]}),
        (
            "food",
            {
                "nutrients": [
                    {
                        "code": "nope",
                        "amount_per_100": 1.0,
                        "provenance": "label",
                        "confidence": 1.0,
                    }
                ]
            },
        ),
        ("day_plan", {"day_type_id": "0190a3c4-0000-7000-8000-0000000000ff"}),
        ("nutrient_value", {}),
    ],
)
def test_invalid_rows_are_rejected(
    api: TestClient, consented: dict[str, dict[str, Any]], table: str, change: dict[str, Any]
) -> None:
    parents: Changes = [
        ("day_type", consented["day_type"]),
        ("meal_slot", consented["meal_slot"]),
        ("food", consented["recipe_food"]),
    ]
    row = consented.get(table, {}) | change
    if "id" in row:
        row["id"] = str(uuid.uuid4())
    if table == "food" and "nutrients" not in change:
        row["nutrients"] = []
    results = push(api, [*parents, (table, row)])
    assert [r["status"] for r in results[:3]] == ["applied"] * 3
    assert (results[3]["status"], results[3]["reason"]) == ("rejected", "invalid")


def test_results_follow_the_request_order(
    api: TestClient, consented: dict[str, dict[str, Any]]
) -> None:
    setting = consented["user_setting"]
    results = push(
        api,
        [
            ("user_setting", setting),
            ("recipe", consented["recipe"]),
            ("food", consented["recipe_food"]),
            ("meal_slot", consented["meal_slot"]),
        ],
    )
    assert [r["table"] for r in results] == ["user_setting", "recipe", "food", "meal_slot"]
    assert results[0]["key"] == {"key": setting["key"]}
    assert results[1]["key"] == {"food_id": consented["recipe"]["food_id"]}
    assert all(r["status"] == "applied" for r in results)

    stale = push(api, [("user_setting", setting | {"value": "[]", "updated_at": T0})])[0]
    assert stale["row"] == setting


# --- Alimenti -----------------------------------------------------------------------------


def test_food_carries_its_nutrients(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    food = consented["food"]
    first = [
        {"code": "protein_g", "amount_per_100": 10.0, "provenance": "label", "confidence": 1.0}
    ]
    push(api, [("food", food | {"nutrients": first})])

    second = [
        {"code": "energy_kcal", "amount_per_100": 97.0, "provenance": "label", "confidence": 1.0},
        {"code": "fat_g", "amount_per_100": 5.0, "provenance": "manual", "confidence": 0.5},
    ]
    newer = food | {"name": "Yogurt greco 5%", "updated_at": T2, "nutrients": second}
    assert push(api, [("food", newer)])[0]["status"] == "applied"
    codes = session.scalars(
        text("SELECT nutrient_code FROM nutrient_value WHERE food_id = :id ORDER BY 1"),
        {"id": food["id"]},
    ).all()
    assert codes == ["energy_kcal", "fat_g"]
    row = stored(session, "food", id=food["id"])
    assert row["updated_at"] == instant(T2)  # not the ORM's onupdate now()
    assert row["received_at"] is not None

    stale = push(api, [("food", food | {"nutrients": first})])[0]
    assert stale["status"] == "stale"
    assert stale["row"] == newer

    recipe = consented["recipe_food"] | {"nutrients": first}
    result = push(api, [("food", recipe)])[0]
    assert (result["status"], result["reason"]) == ("rejected", "invalid")
    assert push(api, [("food", consented["recipe_food"])])[0]["status"] == "applied"
    old_recipe = consented["recipe_food"] | {"updated_at": T0}
    stale_recipe = push(api, [("food", old_recipe)])[0]["row"]
    assert stale_recipe == consented["recipe_food"]  # recipes carry no nutrients


def test_serving_g_maps_to_serving_size(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    food = consented["food"] | {"nutrients": []}
    push(api, [("food", food)])
    row = stored(session, "food", id=food["id"])
    assert row["serving_size"] == 170
    assert row["parent_food_id"] is None and row["barcode"] is None

    stale = push(api, [("food", food | {"updated_at": T0})])[0]
    assert stale["row"]["serving_g"] == 170.0
    assert "serving_size" not in stale["row"]


# --- Connessioni vere ---------------------------------------------------------------------


def cleanup(engine: Engine, users: list[uuid.UUID]) -> None:
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM account_deletion WHERE user_id = ANY(:ids)"), {"ids": users})
        conn.execute(text("DELETE FROM app_user WHERE id = ANY(:ids)"), {"ids": users})


@pytest.fixture
def committed_user(engine: Engine) -> Iterator[uuid.UUID]:
    user_id = uuid.uuid4()
    yield user_id
    cleanup(engine, [user_id])


def test_seq_has_no_gaps_under_concurrent_pushes(engine: Engine, committed_user: uuid.UUID) -> None:
    rows = example_rows(committed_user, uuid.uuid4())

    def run(changes: Changes, device: uuid.UUID) -> None:
        request = PushRequest.model_validate(body(changes, device=device))
        with Session(engine) as db, db.begin():
            results = push_changes(db, committed_user, request)
            assert {r.status for r in results} == {"applied"}

    run([("consent_record", rows["consent_record"])], DEVICE_A)
    batches = [
        [("water_entry", rows["water_entry"] | {"id": str(uuid.uuid4())}) for _ in range(50)]
        for _ in range(2)
    ]
    errors: list[BaseException] = []

    def worker(changes: Changes, device: uuid.UUID) -> None:
        try:
            run(changes, device)
        except BaseException as exc:  # surfaced in the main thread
            errors.append(exc)

    threads = [
        threading.Thread(target=worker, args=(batch, device))
        for batch, device in zip(batches, (DEVICE_A, DEVICE_B), strict=True)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []

    with engine.connect() as conn:
        seqs = conn.scalars(
            text(
                "SELECT server_seq FROM water_entry WHERE user_id = :u UNION ALL "
                "SELECT server_seq FROM consent_record WHERE user_id = :u ORDER BY 1"
            ),
            {"u": committed_user},
        ).all()
        assert seqs == list(range(1, 102))
        sync_seq = conn.scalar(
            text("SELECT sync_seq FROM app_user WHERE id = :u"), {"u": committed_user}
        )
        assert sync_seq == 101


def test_push_works_as_tara_api(
    api_engine: Engine, committed_user: uuid.UUID, engine: Engine
) -> None:
    """R13: il giro completo con il ruolo dell'API, sotto le policy."""
    generic = uuid.uuid4()
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO food (id, name, state, base_unit, source, source_code) "
                "VALUES (:id, :name, 'raw', 'g', 'ciqual', :code)"
            ),
            {"id": generic, "name": f"Generico {generic}", "code": generic.hex[:12]},
        )
    rows = example_rows(committed_user, generic)

    def api_session() -> Iterator[Session]:
        with Session(api_engine) as db:
            yield db

    app.dependency_overrides[get_session] = api_session
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(
        id=committed_user, email=None
    )
    try:
        api = TestClient(app)
        assert push(api, [("consent_record", rows["consent_record"])])[0]["status"] == "applied"
        changes: Changes = [
            (table, rows[table] | ({"nutrients": []} if table == "food" else {}))
            for table in TABLES
            if table != "consent_record"
        ]
        changes.insert(TABLES.index("food"), ("food", rows["recipe_food"]))
        results = push(api, changes)
        assert [(r["table"], r["status"]) for r in results] == [(t, "applied") for t, _ in changes]

        older = rows["meal_slot"] | {"name": "Vecchio", "updated_at": T0}
        stale = push(api, [("meal_slot", older)], DEVICE_B)[0]
        assert stale["status"] == "stale"
        assert stale["row"] == rows["meal_slot"]

        # Generics are visible to tara_api but not lockable: still `wrong_user`.
        hijack = rows["food"] | {"id": str(generic), "nutrients": [], "updated_at": T2}
        result = push(api, [("food", hijack)])[0]
        assert (result["status"], result["reason"]) == ("rejected", "wrong_user")
    finally:
        app.dependency_overrides.clear()
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM app_user WHERE id = :u"), {"u": committed_user})
            conn.execute(text("DELETE FROM food WHERE id = :id"), {"id": generic})


def test_consent_missing_error_is_raised_by_the_store(
    session: Session, rows: dict[str, dict[str, Any]]
) -> None:
    request = PushRequest(
        device_id=DEVICE_A,
        schema_version=MIN_SCHEMA_VERSION,
        changes=[Change(table="meal_slot", row=rows["meal_slot"])],
    )
    with pytest.raises(ConsentMissingError):
        push_changes(session, USER_ID, request)


@pytest.mark.parametrize(
    ("table", "change"),
    [
        ("water_entry", {"ml": float("nan")}),
        ("food", {}),  # no nutrients
        (
            "food",
            {
                "nutrients": [
                    {"code": "fat_g", "amount_per_100": 1.0, "provenance": "label", "confidence": 1}
                ]
                * 2
            },
        ),
        ("recipe", {"yield_mode": "weight", "cooked_weight_g": 800.0}),
    ],
)
def test_wire_rejects_rows_the_phone_never_sends(
    rows: dict[str, dict[str, Any]], table: str, change: dict[str, Any]
) -> None:
    with pytest.raises(ValidationError):
        parse_row(table, rows[table] | change)


def test_wire_accepts_a_recipe_by_weight(rows: dict[str, dict[str, Any]]) -> None:
    recipe = rows["recipe"] | {"yield_mode": "weight", "portions": None, "cooked_weight_g": 800.0}
    parsed = parse_row("recipe", recipe)
    assert isinstance(parsed, RecipeRow)
    assert parsed.cooked_weight_g == 800


def test_lock_user_refuses_a_deleted_account(session: Session) -> None:
    session.add(AccountDeletion(user_id=USER_ID, deleted_at=datetime.now(UTC)))
    session.flush()
    with pytest.raises(AccountGoneError):
        lock_user(session, USER_ID)
    assert count(session, "app_user", id=USER_ID) == 0


def test_account_deleted_during_the_push_is_gone(
    api: TestClient, monkeypatch: pytest.MonkeyPatch, rows: dict[str, dict[str, Any]]
) -> None:
    """`DELETE /v1/me` committed while the push waited for the user's lock (R15)."""

    def gone(*_args: Any) -> list[Any]:
        raise AccountGoneError

    monkeypatch.setattr(sync, "push_changes", gone)
    response = api.post(URL, json=body([("consent_record", rows["consent_record"])]))
    assert response.status_code == 410


def test_trigger_rejection_maps_to_food_not_allowed(
    session: Session, rows: dict[str, dict[str, Any]]
) -> None:
    """Il trigger `food_ref_allowed` resta la rete sotto il controllo dell'API."""
    session.add(AppUser(id=USER_ID))
    session.flush()
    with pytest.raises(IntegrityError) as caught, session.begin_nested():
        insert_row(session, "favorite_food", rows["favorite_food"] | {"food_id": str(uuid.uuid4())})
        session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
    assert constraint_reason(caught.value) == "food_not_allowed"


def test_food_reference_is_checked_only_when_it_changes(
    api: TestClient, session: Session, generic: uuid.UUID, consented: dict[str, dict[str, Any]]
) -> None:
    favorite = consented["favorite_food"]
    push(api, [("favorite_food", favorite)])
    session.execute(text("DELETE FROM food WHERE id = :id"), {"id": generic})

    tombstone = favorite | {"deleted_at": T2, "updated_at": T2}
    assert push(api, [("favorite_food", tombstone)])[0]["status"] == "applied"


@pytest.mark.parametrize("table", ["favorite_food", "recipe_item", "saved_meal_item"])
def test_revived_food_reference_is_checked_again(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]], table: str
) -> None:
    """Una riga tolta e poi riportata in vita punta a un alimento che intanto può essere
    sparito (purgato): il riferimento si ricontrolla anche se non cambia."""
    own_food = consented["food"] | {"nutrients": []}
    column = "ingredient_food_id" if table == "recipe_item" else "food_id"
    row = consented[table] | {column: own_food["id"]}
    parents = {
        "favorite_food": [],
        "recipe_item": [
            ("food", consented["recipe_food"] | {"nutrients": []}),
            ("recipe", consented["recipe"]),
        ],
        "saved_meal_item": [("saved_meal", consented["saved_meal"])],
    }[table]
    changes = [("food", own_food), *parents, (table, row)]
    assert {r["status"] for r in push(api, changes)} == {"applied"}
    tombstone = row | {"deleted_at": T2, "updated_at": T2}
    assert push(api, [(table, tombstone)])[0]["status"] == "applied"
    session.execute(text("DELETE FROM nutrient_value WHERE food_id = :id"), {"id": own_food["id"]})
    session.execute(text("DELETE FROM food WHERE id = :id"), {"id": own_food["id"]})

    result = push(api, [(table, row | {"updated_at": wire_now(-timedelta(seconds=1))})])[0]
    assert (result["status"], result["reason"]) == ("rejected", "food_not_allowed")


def test_diary_entries_outside_the_plan_have_no_natural_key(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    entry = consented["diary_entry"] | {"plan_item_id": None}
    twin = entry | {"id": str(uuid.uuid4()), "updated_at": T2}
    results = push(
        api, [("meal_slot", consented["meal_slot"]), ("diary_entry", entry), ("diary_entry", twin)]
    )
    assert [r["status"] for r in results] == ["applied"] * 3
    live = "SELECT count(*) FROM diary_entry WHERE user_id = :u AND deleted_at IS NULL"
    assert session.scalar(text(live), {"u": USER_ID}) == 2


@pytest.mark.parametrize(
    "value",
    [
        "2026-12-05T10:42:00Z",
        "2026-12-05T10:42:00.1Z",
        "2026-12-05T10:42:00.123456Z",
        "2026-12-05T10:42:00.123+00:00",
        "2026-12-05T10:42:00.123",
    ],
)
def test_instants_must_match_to_iso_string(rows: dict[str, dict[str, Any]], value: str) -> None:
    with pytest.raises(ValidationError):
        parse_row("water_entry", rows["water_entry"] | {"updated_at": value})


def test_consent_revocation_never_moves_the_version_back(
    api: TestClient, session: Session, consented: dict[str, dict[str, Any]]
) -> None:
    consent = consented["consent_record"]
    late = consent | {"revoked_at": T0, "updated_at": T0}  # an older clock on device B
    assert push(api, [("consent_record", late)], DEVICE_B)[0]["status"] == "applied"
    row = stored(session, "consent_record", id=consent["id"])
    assert row["revoked_at"] == instant(T0)
    assert (row["updated_at"], row["origin_device"]) == (instant(T1), DEVICE_A)
    assert row["server_seq"] == 2


CONTRACT_TYPES: dict[str, type] = {
    "uuid": uuid.UUID,
    "text": str,
    "integer": int,
    "number": Decimal,
    "date": date,
    "timestamp": datetime,
    "json": dict,
    "bool": bool,
}


def base_type(annotation: Any) -> type:
    """Il tipo Python di un campo, senza `None`, `Annotated` e parametri generici."""
    args = [a for a in get_args(annotation) if a is not type(None)]
    if get_origin(annotation) in (Union, UnionType):
        return base_type(args[0])
    if get_origin(annotation) is Annotated:
        return base_type(args[0])
    if get_origin(annotation) is Literal:
        return type(args[0])
    origin = get_origin(annotation)
    return cast(type, origin or annotation)


def test_wire_field_types_match_the_contract() -> None:
    for table in TABLES:
        columns: dict[str, str] = CONTRACT["tables"][table]["columns"]
        for column, type_ in columns.items():
            field = WIRE_MODELS[table].model_fields[column]
            actual = base_type(field.annotation)
            expected = CONTRACT_TYPES[type_.removesuffix("?")]
            # bool is an int: compare exactly, except text enums (StrEnum is a str).
            assert actual is expected or (expected is str and issubclass(actual, str)), (
                table,
                column,
                actual,
            )


def test_server_columns_match_the_contract() -> None:
    expected = {
        t: s["server_columns"] for t, s in CONTRACT["tables"].items() if s["server_columns"]
    }
    assert expected == SERVER_COLUMNS


@pytest.mark.parametrize(
    "change",
    [{"schema_version": "17"}, {"schema_version": 17.0}, {"extra": True}],
)
def test_push_request_is_strict(api: TestClient, change: dict[str, Any]) -> None:
    assert api.post(URL, json=body([]) | change).status_code == 422


def test_change_rejects_extra_keys(api: TestClient, rows: dict[str, dict[str, Any]]) -> None:
    payload = body([("consent_record", rows["consent_record"])])
    payload["changes"][0]["note"] = "x"
    assert api.post(URL, json=payload).status_code == 422
