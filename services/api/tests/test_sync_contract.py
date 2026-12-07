"""Il contratto sul filo (`fixtures/sync/contract.json`), condiviso con il telefono.

Qui si verifica che sia ben formato; il confronto con lo schema del telefono sta in
`apps/mobile/src/data/syncContract.test.ts`, quello con le tabelle del server arriva con B3.
"""

import json
import re
from pathlib import Path
from typing import Any

import pytest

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
    assert tables["food"]["embedded"] == {"nutrients": "nutrient_value"}
    assert tables["food"]["local_only"] == ["search_text"]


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
