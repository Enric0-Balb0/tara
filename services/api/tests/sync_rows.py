"""Righe d'esempio delle tabelle sincronizzate, prese dal contratto sul filo.

`insert_user_rows` scrive per un utente una riga per tabella, nell'ordine del contratto, con
id nuovi ma riferimenti coerenti fra loro: genitori, ricetta sul suo alimento, voci che
puntano a un generico. Serve ai test dello schema, della sicurezza per riga e della sync.
"""

from __future__ import annotations

import itertools
import json
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import Connection, text
from sqlalchemy.orm import Session

CONTRACT_PATH = Path(__file__).parent / "fixtures" / "sync" / "contract.json"
CONTRACT: dict[str, Any] = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))
TABLES: list[str] = CONTRACT["order"]

SERVER_ONLY = ("server_seq", "origin_device", "received_at")
"""Colonne che esistono solo sul server, su ogni tabella sincronizzata."""

PIECE_COLUMNS = ("pieces", "piece_name")
"""Le quantità a pezzi (RF-41), che le app e le immagini di prima non conoscono."""

SUPPLEMENT_TABLES = ("supplement", "supplement_intake")
"""Le tabelle degli integratori (RF-80, RF-82), nate dopo le altre."""

EXAMPLE_USER = CONTRACT["tables"]["meal_slot"]["example"]["user_id"]
EXAMPLE_GENERIC = CONTRACT["tables"]["diary_entry"]["example"]["food_id"]
"""L'alimento a cui puntano voci, preferiti e ingredienti d'esempio: un generico."""
EXAMPLE_RECIPE = CONTRACT["tables"]["recipe"]["example"]["food_id"]

SQL_TYPES = {
    "uuid": "uuid",
    "text": "text",
    "integer": "integer",
    "number": "numeric",
    "date": "date",
    "timestamp": "timestamptz",
    "json": "jsonb",
    "bool": "boolean",
}

DEVICE = uuid.UUID("0190a3c4-0000-7000-8000-0000000000de")
_seq = itertools.count(1)

SYNCED: dict[str, Any] = {
    "server_seq": 1,
    "origin_device": DEVICE,
    "received_at": datetime(2026, 12, 5, 10, 42, tzinfo=UTC),
}
"""Colonne di sync di un alimento personale scritto dai test: sul server arriva solo dalla
sync (`personal_food_synced`)."""

Executor = Connection | Session


def server_name(table: str, column: str) -> str:
    """Nome della colonna sul server: uguale al filo tranne `server_columns`."""
    mapping: dict[str, str] = CONTRACT["tables"][table]["server_columns"]
    return mapping.get(column, column)


def insert_row(db: Executor, table: str, row: dict[str, Any]) -> None:
    """Inserisce una riga con i nomi del filo, più le colonne del server."""
    types: dict[str, str] = CONTRACT["tables"][table]["columns"]
    columns, values, params = [], [], {}
    for column, value in row.items():
        if column not in types:
            continue
        sql_type = SQL_TYPES[types[column].removesuffix("?")]
        columns.append(server_name(table, column))
        values.append(f"CAST(:{column} AS {sql_type})")
        params[column] = json.dumps(value) if sql_type == "jsonb" else value
    columns += ["server_seq", "origin_device"]
    values += [":server_seq", ":origin_device"]
    params |= {"server_seq": next(_seq), "origin_device": str(DEVICE)}
    if table == "food":  # no default there: generics keep it empty
        columns.append("received_at")
        values.append("now()")
    db.execute(
        text(f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join(values)})"), params
    )


def insert_generic_food(db: Executor) -> uuid.UUID:
    """Un generico del catalogo condiviso, con nome e codice unici."""
    food_id = uuid.uuid4()
    db.execute(
        text(
            "INSERT INTO food (id, name, state, base_unit, source, source_code) "
            "VALUES (:id, :name, 'raw', 'g', 'ciqual', :code)"
        ),
        {"id": food_id, "name": f"Generico {food_id}", "code": food_id.hex[:12]},
    )
    return food_id


def example_rows(user_id: uuid.UUID, generic_food: uuid.UUID) -> dict[str, dict[str, Any]]:
    """Una riga d'esempio per tabella, con i nomi del filo, id nuovi e riferimenti coerenti
    fra loro: genitori, voci che puntano a `generic_food`. In più, sotto `recipe_food`,
    l'alimento della ricetta. Gli alimenti non portano `nutrients`."""
    remap: dict[str, str] = {EXAMPLE_USER: str(user_id), EXAMPLE_GENERIC: str(generic_food)}

    def fresh(value: Any, type_: str) -> Any:
        if type_.removesuffix("?") != "uuid" or value is None:
            return value
        return remap.setdefault(value, str(uuid.uuid4()))

    rows: dict[str, dict[str, Any]] = {}
    for table in TABLES:
        spec = CONTRACT["tables"][table]
        rows[table] = {c: fresh(spec["example"][c], t) for c, t in spec["columns"].items()}
    rows["recipe_food"] = rows["food"] | {
        "id": fresh(EXAMPLE_RECIPE, "uuid"),
        "name": "Ragù",
        "source": "recipe",
        "brand": None,
        "serving_g": None,
        "serving_name": None,
    }
    return rows


def insert_user_rows(
    db: Executor, user_id: uuid.UUID, generic_food: uuid.UUID, without: Sequence[str] = ()
) -> dict[str, dict[str, Any]]:
    """Una riga d'esempio per tabella per `user_id` (che deve esistere in `app_user`), più
    l'alimento della ricetta. Restituisce le righe scritte, con i nomi del filo. `without`
    sono colonne da non scrivere, e tabelle da saltare, per uno schema che ancora non le ha."""
    rows = {
        table: {c: v for c, v in row.items() if c not in without}
        for table, row in example_rows(user_id, generic_food).items()
    }
    recipe_food = rows.pop("recipe_food")
    for table in TABLES:
        if table in without:
            continue
        if table == "food":
            insert_row(db, "food", recipe_food)
        insert_row(db, table, rows[table])
    return rows
