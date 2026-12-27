"""Il contratto sul filo (`fixtures/sync/contract.json`), condiviso con il telefono.

Qui si verifica che sia ben formato e che le tabelle del server lo rispettino; il confronto
con lo schema del telefono sta in `apps/mobile/src/data/sync/syncContract.test.ts`.
"""

import json
import re
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, inspect
from sqlalchemy import types as sqltypes

from tests.sync_rows import SERVER_ONLY

CONTRACT_PATH = Path(__file__).parent / "fixtures" / "sync" / "contract.json"
BASE_TYPES = {"uuid", "text", "integer", "number", "date", "timestamp", "json", "bool"}
INSTANT = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
DAY = re.compile(r"^\d{4}-\d\d-\d\d$")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


@pytest.fixture(scope="module")
def contract() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))
    return data


def matches(type_: str, value: Any) -> bool:
    nullable = type_.endswith("?")
    base = type_.removesuffix("?")
    if value is None:
        return nullable
    match base:
        case "uuid":
            return isinstance(value, str) and bool(UUID.match(value))
        case "text":
            return isinstance(value, str)
        case "integer":
            return isinstance(value, int) and not isinstance(value, bool)
        case "number":
            return isinstance(value, int | float) and not isinstance(value, bool)
        case "date":
            return isinstance(value, str) and bool(DAY.match(value))
        case "timestamp":
            return isinstance(value, str) and bool(INSTANT.match(value))
        case "json":
            return isinstance(value, dict)
        case "bool":
            return isinstance(value, bool)
    return False


def test_contract_is_well_formed(contract: dict[str, Any]) -> None:
    assert contract["version"] == 1
    tables = contract["tables"]
    assert len(contract["order"]) == len(set(contract["order"]))
    assert set(contract["order"]) == set(tables)

    for name, table in tables.items():
        columns = table["columns"]
        for column, type_ in columns.items():
            assert type_.removesuffix("?") in BASE_TYPES, f"{name}.{column}: {type_}"
        assert table["key"], name
        assert set(table["key"]) <= set(columns), name
        assert set(table["server_columns"]) <= set(columns), name
        assert set(table["local_only"]).isdisjoint(columns), name
        optional = table.get("optional", [])
        assert set(optional).isdisjoint(table["key"]), name
        assert all(columns[column].endswith("?") for column in optional), name
        embedded = table.get("embedded", {})
        assert set(table["example"]) == set(columns) | set(embedded), name
        for column, type_ in columns.items():
            assert matches(type_, table["example"][column]), f"{name}.{column}"


def test_contract_special_cases(contract: dict[str, Any]) -> None:
    tables = contract["tables"]
    for name, table in tables.items():
        expected = {"recipe": ["food_id"], "user_setting": ["key"]}.get(name, ["id"])
        assert table["key"] == expected, name
    assert {n: t["server_columns"] for n, t in tables.items() if t["server_columns"]} == {
        "food": {"serving_g": "serving_size"}
    }
    # Quantities in pieces (RF-41): phones older than schema 19 send rows without them.
    pieces = ["pieces", "piece_name"]
    assert {n: t["optional"] for n, t in tables.items() if "optional" in t} == {
        "plan_item": pieces,
        "diary_entry": pieces,
        "recipe_item": pieces,
        "saved_meal_item": pieces,
    }
    assert tables["food"]["embedded"] == {"nutrients": "nutrient_value"}
    assert tables["food"]["local_only"] == [
        "search_text",
        "barcode",
        "search_visibility",
    ]


def test_contract_orders_parents_first(contract: dict[str, Any]) -> None:
    order = contract["order"]
    parents = {
        "diary_entry": ["meal_slot"],
        "plan_item": ["day_type", "meal_slot"],
        "day_type_target": ["day_type"],
        "day_plan": ["day_type"],
        "day_type_water": ["day_type"],
        "recipe": ["food"],
        "recipe_item": ["recipe", "food"],
        "saved_meal_item": ["saved_meal", "food"],
        # food_ref_allowed: a favorite of a personal food must not arrive before the food.
        "favorite_food": ["food"],
    }
    for child, ps in parents.items():
        for parent in ps:
            assert order.index(parent) < order.index(child), f"{parent} before {child}"


FOOD_CATALOG_ONLY = {
    "category_code",
    "barcode",
    "density_g_ml",
    "parent_food_id",
    "source_code",
    "search_visibility",
}
"""Colonne del catalogo condiviso che gli alimenti personali non usano sul filo."""

STRICTER_ON_SERVER = {("food", "source"), ("food", "created_at"), ("food", "updated_at")}
"""NOT NULL sul server, facoltative sul filo perché il telefono le lascia vuote per i generici.
Viaggiano solo gli alimenti personali, che le hanno sempre (`food_personal_dated`, e la
fonte la imposta sempre `foodsStore`); un alimento senza è rifiutato `invalid` (R9)."""

SERVER_TYPES: dict[str, tuple[type[sqltypes.TypeEngine[Any]], ...]] = {
    "uuid": (sqltypes.Uuid,),
    "text": (sqltypes.String,),
    "integer": (sqltypes.Integer,),
    "number": (sqltypes.Numeric,),
    "date": (sqltypes.Date,),
    "timestamp": (sqltypes.DateTime,),
    "json": (sqltypes.JSON,),
    "bool": (sqltypes.Boolean,),
}


def test_server_tables_match_contract(contract: dict[str, Any], engine: Engine) -> None:
    """Colonne, tipi e nullabilità del server uguali al filo, a parte le colonne solo del
    server e quelle elencate qui sopra."""
    with engine.connect() as conn:
        inspector = inspect(conn)
        for name, table in contract["tables"].items():
            wire_of = {server: wire for wire, server in table["server_columns"].items()}
            ignored = set(SERVER_ONLY) | (FOOD_CATALOG_ONLY if name == "food" else set())
            server = {
                wire_of.get(c["name"], c["name"]): c
                for c in inspector.get_columns(name)
                if c["name"] not in ignored
            }
            assert set(server) == set(table["columns"]), name
            for column, type_ in table["columns"].items():
                found = server[column]
                base = type_.removesuffix("?")
                expected = SERVER_TYPES[base]
                assert isinstance(found["type"], expected), (name, column, found["type"])
                assert not isinstance(found["type"], sqltypes.Float), (name, column)
                if base == "timestamp":
                    assert getattr(found["type"], "timezone", False), (name, column)
                nullable = type_.endswith("?") and (name, column) not in STRICTER_ON_SERVER
                assert found["nullable"] is nullable, (name, column)
