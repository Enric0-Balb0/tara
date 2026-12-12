"""Export dei dati personali dal server (RNF-09c, spec 6.9): `GET /v1/me/export`.

Serve a chi ha perso il telefono: stesso formato `tara-export` versione 1 dell'export del
telefono, costruito dalle tabelle del server. Le righe sono quelle del filo della sync
(stessi nomi di colonna, niente colonne solo del server). Differenza dal telefono: non c'è
una tabella `nutrient_value`, i valori stanno dentro ogni alimento che non è una ricetta.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from sqlalchemy import ColumnElement, FromClause, Table, exists, select
from sqlalchemy.orm import Session

from tara_api.db.session import UserSession
from tara_api.sync_store import nutrients_of
from tara_api.sync_wire import ORDER, TABLES, WIRE_KEYS, to_wire, to_wire_instant
from tara_api.users import ActiveUser

router = APIRouter(prefix="/v1", tags=["utente"])

BATCH = 500
"""Righe lette per volta: l'export non tiene mai in memoria una tabella intera."""

FILENAME = "tara-export.json"


def _parents(name: str) -> list[tuple[str, list[tuple[str, str]]]]:
    """I genitori sincronizzati di `name` con una chiave composta (con `user_id`), con le
    coppie (colonna del figlio, colonna del genitore) oltre a `user_id`. Non c'è
    `food.parent_food_id`: punta anche ai generici, e non lega la vita dell'alimento."""
    found = []
    for fk in TABLES[name].foreign_key_constraints:
        parent = fk.referred_table.name
        pairs = [(e.parent.name, e.column.name) for e in fk.elements if e.parent.name != "user_id"]
        if parent in TABLES and len(pairs) < len(fk.elements):
            found.append((parent, pairs))
    return found


PARENTS = {name: _parents(name) for name in ORDER}


def _alive(table: FromClause, name: str) -> list[ColumnElement[bool]]:
    """Le condizioni perché una riga di `table` sia viva, come `aliveCondition` del telefono
    (R24): niente `deleted_at` e ogni genitore vivo, ricorsivamente. Una ricetta, senza
    `deleted_at`, vive con il suo alimento."""
    conditions: list[ColumnElement[bool]] = []
    if "deleted_at" in table.c:
        conditions.append(table.c.deleted_at.is_(None))
    for parent_name, pairs in PARENTS[name]:
        parent = TABLES[parent_name].alias()
        conditions.append(
            exists().where(
                parent.c.user_id == table.c.user_id,
                *(parent.c[p] == table.c[c] for c, p in pairs),
                *_alive(parent, parent_name),
            )
        )
    return conditions


def _live_rows(session: Session, name: str, user_id: uuid.UUID) -> Iterator[list[dict[str, Any]]]:
    """Le righe vive dell'utente, a lotti in ordine di chiave (paginazione per chiave)."""
    table: Table = TABLES[name]
    key = table.c[WIRE_KEYS[name][0]]
    alive = _alive(table, name)
    after: Any = None
    while True:
        query = select(table).where(table.c.user_id == user_id, *alive)
        if after is not None:
            query = query.where(key > after)
        batch = [dict(r) for r in session.execute(query.order_by(key).limit(BATCH)).mappings()]
        if not batch:
            return
        yield batch
        if len(batch) < BATCH:
            return
        after = batch[-1][key.name]


def _wire_batch(session: Session, name: str, batch: list[dict[str, Any]]) -> list[str]:
    nutrients = nutrients_of([r["id"] for r in batch], session) if name == "food" else {}
    return [
        json.dumps(to_wire(name, row, nutrients.get(row["id"]) if name == "food" else None))
        for row in batch
    ]


def stream_export(session: Session, user_id: uuid.UUID, exported_at: datetime) -> Iterator[str]:
    """Il JSON dell'export, pezzo per pezzo: tabella per tabella, a lotti di `BATCH` righe.

    Gira dentro la transazione della richiesta, con `app.user_id` impostato (vale fino al
    commit): la sessione resta aperta finché la risposta non è stata inviata.
    """
    header = {
        "format": "tara-export",
        "version": 1,
        "exported_at": to_wire_instant(exported_at),
        "user_id": str(user_id),
    }
    yield json.dumps(header)[:-1] + ', "tables": {'
    for position, name in enumerate(ORDER):
        yield ("" if position == 0 else ", ") + json.dumps(name) + ": ["
        first = True
        for batch in _live_rows(session, name, user_id):
            lines = _wire_batch(session, name, batch)
            yield ("" if first else ", ") + ", ".join(lines)
            first = False
        yield "]"
    yield "}}"


@router.get(
    "/me/export",
    response_class=StreamingResponse,
    responses={
        200: {"description": "File JSON `tara-export` versione 1"},
        401: {"description": "Token mancante o non valido"},
        410: {"description": "Account cancellato"},
    },
)
def export_me(user: ActiveUser, session: UserSession) -> StreamingResponse:
    """I dati personali dell'utente dal server, nel formato dell'export del telefono
    (RNF-09c). Senza i tombstone né i figli di un genitore eliminato, e con i valori
    nutrizionali dentro ogni alimento. Si può scaricare anche senza un consenso attivo: i
    dati sono suoi."""
    return StreamingResponse(
        stream_export(session, user.id, datetime.now(UTC)),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{FILENAME}"'},
    )
