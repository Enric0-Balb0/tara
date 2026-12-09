"""`GET /v1/me/export` (RNF-09c, spec 6.9): i dati dell'utente dal server, nel formato del telefono.

Quasi tutti i test girano dal client HTTP con la sessione del test (ruolo `tara`, tutto
annullato alla fine). Uno gira come `tara_api` su dati committati (R13).
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from tara_api import export
from tara_api.auth import AuthenticatedUser, current_user
from tara_api.db.models import AccountDeletion
from tara_api.db.session import get_session
from tara_api.main import app
from tests.sync_rows import (
    CONTRACT,
    SERVER_ONLY,
    TABLES,
    insert_generic_food,
    insert_row,
    insert_user_rows,
)

USER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000c1")
OTHER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000c2")
EXPORT = "/v1/me/export"
T2 = "2026-12-05T10:43:00.456Z"

Rows = dict[str, dict[str, Any]]


def add_user(db: Session | Any, user_id: uuid.UUID) -> None:
    db.execute(text("INSERT INTO app_user (id) VALUES (:id)"), {"id": user_id})


@pytest.fixture
def api(client: TestClient) -> TestClient:
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(id=USER_ID, email=None)
    return client


@pytest.fixture
def generic(session: Session) -> uuid.UUID:
    return insert_generic_food(session)


@pytest.fixture
def rows(session: Session, generic: uuid.UUID) -> Rows:
    add_user(session, USER_ID)
    return insert_user_rows(session, USER_ID, generic)


def get_export(api: TestClient) -> dict[str, Any]:
    response = api.get(EXPORT)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def test_export_has_every_contract_table(api: TestClient, rows: Rows) -> None:
    response = api.get(EXPORT)
    body = response.json()

    assert response.headers["content-type"] == "application/json"
    assert response.headers["content-disposition"] == 'attachment; filename="tara-export.json"'
    assert (body["format"], body["version"], body["user_id"]) == (
        "tara-export",
        1,
        str(USER_ID),
    )
    assert body["exported_at"].endswith("Z") and len(body["exported_at"]) == 24
    for table in TABLES:
        assert len(body["tables"][table]) >= 1, table


def test_export_keys_match_phone_format(api: TestClient, session: Session) -> None:
    add_user(session, USER_ID)

    body = get_export(api)

    assert list(body["tables"]) == CONTRACT["order"]
    assert all(rows == [] for rows in body["tables"].values())
    assert "nutrient_value" not in body["tables"]


def test_export_rows_are_in_wire_format(api: TestClient, session: Session, rows: Rows) -> None:
    nutrient = {"code": "fat_g", "amount_per_100": 1.5, "provenance": "label", "confidence": 1.0}
    session.execute(
        text(
            "INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, "
            "confidence) VALUES (:f, 'fat_g', 1.5, 'label', 1)"
        ),
        {"f": rows["food"]["id"]},
    )

    tables = get_export(api)["tables"]

    food = next(r for r in tables["food"] if r["id"] == rows["food"]["id"])
    assert food == rows["food"] | {"nutrients": [nutrient]}
    recipe_food = next(r for r in tables["food"] if r["source"] == "recipe")
    assert "nutrients" not in recipe_food
    for table in TABLES:
        if table != "food":
            assert tables[table] == [rows[table]], table


def test_export_has_no_server_columns(api: TestClient, rows: Rows) -> None:
    for table, table_rows in get_export(api)["tables"].items():
        for row in table_rows:
            assert not set(SERVER_ONLY) & set(row), table


def test_export_excludes_tombstones_and_other_users(
    api: TestClient, session: Session, rows: Rows, generic: uuid.UUID
) -> None:
    add_user(session, OTHER_ID)
    other = insert_user_rows(session, OTHER_ID, generic)
    session.execute(
        text("UPDATE meal_slot SET deleted_at = now() WHERE id = :id"),
        {"id": rows["meal_slot"]["id"]},
    )
    session.execute(
        text("UPDATE food SET deleted_at = now() WHERE id = :id"), {"id": rows["recipe"]["food_id"]}
    )

    tables = get_export(api)["tables"]

    assert tables["meal_slot"] == []
    assert tables["recipe"] == []
    assert all(r["id"] != rows["recipe"]["food_id"] for r in tables["food"])
    assert [r["id"] for r in tables["day_type"]] == [rows["day_type"]["id"]]
    assert other["day_type"]["id"] not in json.dumps(tables)
    assert [r["id"] for r in tables["food"]] == [rows["food"]["id"]]


@pytest.mark.parametrize(
    ("parent", "orphans"),
    [
        ("recipe_food", ["recipe", "recipe_item"]),
        ("saved_meal", ["saved_meal", "saved_meal_item"]),
        ("day_type", ["day_type", "day_type_target", "day_plan", "day_type_water", "plan_item"]),
        ("meal_slot", ["meal_slot", "plan_item", "diary_entry"]),
    ],
)
def test_export_excludes_children_of_tombstoned_parents(
    api: TestClient, session: Session, rows: Rows, parent: str, orphans: list[str]
) -> None:
    """R24: come `aliveCondition` del telefono, una riga è viva se lo sono tutti i genitori."""
    if parent == "recipe_food":
        table, row_id = "food", rows["recipe"]["food_id"]
    else:
        table, row_id = parent, rows[parent]["id"]
    session.execute(text(f"UPDATE {table} SET deleted_at = now() WHERE id = :id"), {"id": row_id})

    tables = get_export(api)["tables"]

    for name in orphans:
        assert tables[name] == [], name
    for name in set(TABLES) - set(orphans) - {"food"}:
        assert len(tables[name]) == 1, name


def test_export_allowed_without_consent(api: TestClient, session: Session, rows: Rows) -> None:
    session.execute(text("DELETE FROM consent_record WHERE user_id = :id"), {"id": USER_ID})

    body = get_export(api)

    assert body["tables"]["consent_record"] == []
    assert len(body["tables"]["diary_entry"]) == 1


def test_export_requires_a_token(client: TestClient) -> None:
    response = client.get(EXPORT)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_export_gone_after_deletion(api: TestClient, session: Session) -> None:
    session.add(AccountDeletion(user_id=USER_ID, deleted_at=datetime.now(UTC)))
    session.flush()

    assert api.get(EXPORT).status_code == 410


def test_export_streams_in_batches(
    api: TestClient, session: Session, rows: Rows, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(export, "BATCH", 2)
    for i in range(5):
        insert_row(
            session,
            "water_entry",
            rows["water_entry"] | {"id": str(uuid.uuid4()), "ml": 100 + i},
        )

    body = get_export(api)

    water = body["tables"]["water_entry"]
    assert len(water) == 6
    assert [r["id"] for r in water] == sorted(r["id"] for r in water)
    assert len({r["id"] for r in water}) == 6


@pytest.fixture
def committed_user(engine: Engine) -> Iterator[uuid.UUID]:
    user_id = uuid.uuid4()
    yield user_id
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM account_deletion WHERE user_id = :id"), {"id": user_id})
        conn.execute(text("DELETE FROM app_user WHERE id = :id"), {"id": user_id})


def test_export_works_as_tara_api(
    api_engine: Engine, committed_user: uuid.UUID, engine: Engine
) -> None:
    """R13: il flusso gira come `tara_api`, sotto le policy, fuori dalla sessione del test."""
    with engine.begin() as conn:
        generic = insert_generic_food(conn)
        add_user(conn, committed_user)
        mine = insert_user_rows(conn, committed_user, generic)
        other_user = uuid.uuid4()
        add_user(conn, other_user)
        insert_user_rows(conn, other_user, generic)

    def api_session() -> Iterator[Session]:
        with Session(api_engine) as db:
            yield db

    app.dependency_overrides[get_session] = api_session
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(
        id=committed_user, email=None
    )
    try:
        response = TestClient(app).get(EXPORT)
        assert response.status_code == 200, response.text
        body = response.json()
        assert [r["id"] for r in body["tables"]["diary_entry"]] == [mine["diary_entry"]["id"]]
        for table in TABLES:
            assert len(body["tables"][table]) >= 1, table
        assert all(
            r["user_id"] == str(committed_user) for rows_ in body["tables"].values() for r in rows_
        )
    finally:
        app.dependency_overrides.clear()
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM app_user WHERE id = :u"), {"u": other_user})
            conn.execute(text("DELETE FROM app_user WHERE id = :u"), {"u": committed_user})
            conn.execute(text("DELETE FROM food WHERE id = :id"), {"id": generic})
