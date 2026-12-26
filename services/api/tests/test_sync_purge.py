"""Pulizia dei tombstone sul server (RNF-03, spec 6.7, R14).

Un tombstone se ne va quando il server l'ha ricevuto più di 30 giorni fa (`received_at`),
figli prima dei genitori; un genitore con figli rimasti resta. `purged_seq` ricorda il
`server_seq` più alto tolto.
"""

from __future__ import annotations

import re
import runpy
import sys
import uuid
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import pytest
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from tara_api.config import get_settings
from tara_api.sync_purge import purge_all, purge_if_due, purge_user
from tests.conftest import LogCollector
from tests.sync_rows import insert_generic_food, insert_user_rows

USER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000c1")
OTHER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000c2")

Rows = dict[str, dict[str, Any]]

DESCENDANTS: dict[str, tuple[str, ...]] = {
    "meal_slot": ("plan_item", "diary_entry"),
    "day_type": ("day_type_target", "day_plan", "day_type_water", "plan_item"),
    "saved_meal": ("saved_meal_item",),
}
"""Figli delle righe d'esempio: chi deve sparire prima che il genitore possa andare."""

TOMBSTONE_TABLES = [
    "meal_slot",
    "day_type",
    "day_type_target",
    "day_plan",
    "day_type_water",
    "plan_item",
    "diary_entry",
    "food",
    "favorite_food",
    "recipe_item",
    "saved_meal",
    "saved_meal_item",
    "water_entry",
    "weight_entry",
    "supplement",
    "supplement_intake",
    "consent_record",
]
"""Le tabelle del contratto con `deleted_at`: tutte tranne `recipe` e `user_setting`."""


def add_user(db: Session, user_id: uuid.UUID) -> Rows:
    db.execute(text("INSERT INTO app_user (id) VALUES (:id)"), {"id": user_id})
    return insert_user_rows(db, user_id, insert_generic_food(db))


@pytest.fixture
def rows(session: Session) -> Rows:
    return add_user(session, USER_ID)


def tombstone(db: Session, table: str, row_id: str, received_days_ago: int) -> None:
    db.execute(
        text(
            f"UPDATE {table} SET deleted_at = now() - interval '40 days', "
            "updated_at = now() - interval '40 days', "
            "received_at = now() - make_interval(days => :days) WHERE id = :id"
        ),
        {"id": row_id, "days": received_days_ago},
    )


def remove(db: Session, table: str, row_id: str) -> None:
    db.execute(text(f"DELETE FROM {table} WHERE id = :id"), {"id": row_id})


def exists(db: Session, table: str, row_id: str, key: str = "id") -> bool:
    query = text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE {key} = :id)")
    return bool(db.scalar(query, {"id": row_id}))


def seq(db: Session, table: str, row_id: str, key: str = "id") -> int:
    query = text(f"SELECT server_seq FROM {table} WHERE {key} = :id")
    return int(db.scalar(query, {"id": row_id}) or 0)


def purged_seq(db: Session, user_id: uuid.UUID = USER_ID) -> int:
    query = text("SELECT purged_seq FROM app_user WHERE id = :id")
    return int(db.scalar(query, {"id": user_id}) or 0)


@pytest.mark.parametrize("table", TOMBSTONE_TABLES)
def test_purge_user_removes_tombstones_older_than_30_days(
    session: Session, rows: Rows, table: str
) -> None:
    for child in DESCENDANTS.get(table, ()):
        remove(session, child, rows[child]["id"])
    row_id = rows[table]["id"]
    expected_seq = seq(session, table, row_id)
    tombstone(session, table, row_id, received_days_ago=31)

    assert purge_user(session, USER_ID) == 1
    assert not exists(session, table, row_id)
    assert purged_seq(session) == expected_seq
    assert session.scalar(
        text("SELECT purged_at = now() FROM app_user WHERE id = :id"), {"id": USER_ID}
    )


@pytest.mark.parametrize("table", TOMBSTONE_TABLES)
def test_purge_user_keeps_tombstones_younger_than_30_days(
    session: Session, rows: Rows, table: str
) -> None:
    for child in DESCENDANTS.get(table, ()):
        remove(session, child, rows[child]["id"])
    row_id = rows[table]["id"]
    tombstone(session, table, row_id, received_days_ago=29)

    assert purge_user(session, USER_ID) == 0
    assert exists(session, table, row_id)
    assert purged_seq(session) == 0


def test_purge_user_keeps_live_rows_received_long_ago(session: Session, rows: Rows) -> None:
    session.execute(
        text("UPDATE meal_slot SET received_at = now() - interval '90 days' WHERE id = :id"),
        {"id": rows["meal_slot"]["id"]},
    )
    assert purge_user(session, USER_ID) == 0
    assert exists(session, "meal_slot", rows["meal_slot"]["id"])


@pytest.mark.parametrize("parent", ["meal_slot", "day_type", "saved_meal"])
def test_purge_user_keeps_a_parent_with_live_children(
    session: Session, rows: Rows, parent: str
) -> None:
    tombstone(session, parent, rows[parent]["id"], received_days_ago=31)
    assert purge_user(session, USER_ID) == 0
    assert exists(session, parent, rows[parent]["id"])
    assert purged_seq(session) == 0


def test_purge_user_keeps_a_parent_with_a_recent_child_tombstone(
    session: Session, rows: Rows
) -> None:
    tombstone(session, "saved_meal", rows["saved_meal"]["id"], received_days_ago=31)
    tombstone(session, "saved_meal_item", rows["saved_meal_item"]["id"], received_days_ago=29)
    assert purge_user(session, USER_ID) == 0
    assert exists(session, "saved_meal", rows["saved_meal"]["id"])


def test_purge_user_removes_children_and_parent_together(session: Session, rows: Rows) -> None:
    family = ["day_type", *DESCENDANTS["day_type"]]
    for table in family:
        tombstone(session, table, rows[table]["id"], received_days_ago=31)
    highest = max(seq(session, t, rows[t]["id"]) for t in family)

    assert purge_user(session, USER_ID) == len(family)
    assert not any(exists(session, t, rows[t]["id"]) for t in family)
    assert purged_seq(session) == highest


def test_purge_user_removes_a_recipe_with_its_food(session: Session, rows: Rows) -> None:
    """`recipe` non ha `deleted_at`: se ne va con il tombstone del suo alimento."""
    recipe = rows["recipe"]["food_id"]
    tombstone(session, "food", recipe, received_days_ago=31)
    assert purge_user(session, USER_ID) == 0  # its ingredient is still there

    remove(session, "recipe_item", rows["recipe_item"]["id"])
    highest = max(seq(session, "food", recipe), seq(session, "recipe", recipe, key="food_id"))
    assert purge_user(session, USER_ID) == 2
    assert not exists(session, "food", recipe)
    assert not exists(session, "recipe", recipe, key="food_id")
    assert purged_seq(session) == highest


def test_purge_user_removes_food_nutrients(session: Session, rows: Rows) -> None:
    food = rows["food"]["id"]
    session.execute(
        text(
            "INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, "
            "confidence) VALUES (:id, 'fat_g', 1.5, 'label', 1)"
        ),
        {"id": food},
    )
    tombstone(session, "food", food, received_days_ago=31)
    assert purge_user(session, USER_ID) == 1
    assert not exists(session, "nutrient_value", food, key="food_id")


def test_purge_user_never_touches_user_settings(session: Session, rows: Rows) -> None:
    session.execute(
        text("UPDATE user_setting SET received_at = now() - interval '90 days' WHERE user_id = :u"),
        {"u": USER_ID},
    )
    assert purge_user(session, USER_ID) == 0
    assert (
        session.scalar(text("SELECT count(*) FROM user_setting WHERE user_id = :u"), {"u": USER_ID})
        == 1
    )


def test_purge_user_only_touches_that_user(session: Session, rows: Rows) -> None:
    other = add_user(session, OTHER_ID)
    tombstone(session, "water_entry", other["water_entry"]["id"], received_days_ago=31)
    assert purge_user(session, USER_ID) == 0
    assert exists(session, "water_entry", other["water_entry"]["id"])


def test_purge_user_never_lowers_purged_seq(session: Session, rows: Rows) -> None:
    session.execute(
        text("UPDATE app_user SET purged_seq = 1000000 WHERE id = :id"), {"id": USER_ID}
    )
    tombstone(session, "water_entry", rows["water_entry"]["id"], received_days_ago=31)
    assert purge_user(session, USER_ID) == 1
    assert purged_seq(session) == 1000000


def test_purge_user_honours_older_than(session: Session, rows: Rows) -> None:
    tombstone(session, "water_entry", rows["water_entry"]["id"], received_days_ago=3)
    assert purge_user(session, USER_ID, older_than=timedelta(days=5)) == 0
    assert purge_user(session, USER_ID, older_than=timedelta(days=2)) == 1


def test_purge_user_without_app_user_does_nothing(session: Session) -> None:
    assert purge_user(session, uuid.uuid4()) == 0


def test_purge_if_due_runs_at_most_once_an_hour(session: Session, rows: Rows) -> None:
    water = rows["water_entry"]["id"]
    weight = rows["weight_entry"]["id"]
    tombstone(session, "water_entry", water, received_days_ago=31)
    assert purge_if_due(session, USER_ID) == 1  # purged_at was empty

    tombstone(session, "weight_entry", weight, received_days_ago=31)
    assert purge_if_due(session, USER_ID) == 0
    assert exists(session, "weight_entry", weight)

    session.execute(
        text("UPDATE app_user SET purged_at = now() - interval '59 minutes' WHERE id = :id"),
        {"id": USER_ID},
    )
    assert purge_if_due(session, USER_ID) == 0
    session.execute(
        text("UPDATE app_user SET purged_at = now() - interval '1 hour' WHERE id = :id"),
        {"id": USER_ID},
    )
    assert purge_if_due(session, USER_ID) == 1
    assert not exists(session, "weight_entry", weight)


def test_purge_if_due_without_app_user_does_nothing(session: Session) -> None:
    assert purge_if_due(session, uuid.uuid4()) == 0


# --- Tutti gli utenti, come `tara` ----------------------------------------------------------


@pytest.fixture
def committed_users(engine: Engine) -> Iterator[dict[uuid.UUID, Rows]]:
    users: dict[uuid.UUID, Rows] = {}
    with Session(engine) as db, db.begin():
        for _ in range(2):
            user_id = uuid.uuid4()
            users[user_id] = add_user(db, user_id)
            tombstone(db, "water_entry", users[user_id]["water_entry"]["id"], 31)
    yield users
    generics = [rows["diary_entry"]["food_id"] for rows in users.values()]
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM app_user WHERE id = ANY(:ids)"), {"ids": list(users)})
        conn.execute(
            text("DELETE FROM food WHERE id = ANY(CAST(:ids AS uuid[]))"), {"ids": generics}
        )


def test_purge_all_covers_every_user(
    engine: Engine, committed_users: dict[uuid.UUID, Rows]
) -> None:
    with Session(engine) as db:
        expected = {
            u: seq(db, "water_entry", r["water_entry"]["id"]) for u, r in committed_users.items()
        }
    assert purge_all(engine) >= 2
    with Session(engine) as db:
        for user_id, rows in committed_users.items():
            assert not exists(db, "water_entry", rows["water_entry"]["id"])
            assert purged_seq(db, user_id) == expected[user_id]


def test_purge_cli_prints_only_a_count(
    engine: Engine,
    committed_users: dict[uuid.UUID, Rows],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    logs: LogCollector,
) -> None:
    url = engine.url.render_as_string(hide_password=False)
    monkeypatch.setenv("TARA_DATABASE_URL", url)
    get_settings.cache_clear()
    monkeypatch.setattr(sys, "argv", ["python -m tara_api.sync_purge"])
    # As with `python -m`: the module runs fresh, not over the copy the tests imported.
    monkeypatch.delitem(sys.modules, "tara_api.sync_purge")
    try:
        runpy.run_module("tara_api.sync_purge", run_name="__main__")
    finally:
        get_settings.cache_clear()
    out = capsys.readouterr()
    assert re.fullmatch(r"\d+\n", out.out), out.out
    assert int(out.out) >= 2
    assert out.err == ""
    everything = out.out + logs.text()
    for user_id, rows in committed_users.items():
        assert str(user_id) not in everything
        assert rows["water_entry"]["id"] not in everything


@pytest.mark.parametrize(
    ("table", "column"),
    [
        ("favorite_food", "food_id"),
        ("recipe_item", "ingredient_food_id"),
        ("saved_meal_item", "food_id"),
    ],
)
def test_purge_user_keeps_a_food_tombstone_referenced_by_a_live_row(
    session: Session, rows: Rows, table: str, column: str
) -> None:
    """Spec 6.7: un riferimento logico vivo tiene il tombstone; uno cancellato no."""
    food = rows["food"]["id"]
    ref = rows[table]["id"]
    # The reference changes from the generic to the personal food: the trigger accepts it.
    session.execute(
        text(f"UPDATE {table} SET {column} = :food WHERE id = :id"), {"food": food, "id": ref}
    )
    tombstone(session, "food", food, received_days_ago=31)
    assert purge_user(session, USER_ID) == 0
    assert exists(session, "food", food)

    session.execute(
        text(f"UPDATE {table} SET deleted_at = now(), updated_at = now() WHERE id = :id"),
        {"id": ref},
    )
    assert purge_user(session, USER_ID) == 1
    assert not exists(session, "food", food)


def test_purge_user_ignores_snapshot_references_to_a_food(session: Session, rows: Rows) -> None:
    """Voci del diario e del piano portano la loro fotografia: non tengono l'alimento."""
    food = rows["food"]["id"]
    for table in ("diary_entry", "plan_item"):
        session.execute(
            text(f"UPDATE {table} SET food_id = :food WHERE id = :id"),
            {"food": food, "id": rows[table]["id"]},
        )
    tombstone(session, "food", food, received_days_ago=31)
    assert purge_user(session, USER_ID) == 1


def test_purge_if_due_claims_the_hour_with_a_conditional_update(
    session: Session, rows: Rows, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Due richieste che vedono entrambe la pulizia dovuta: solo la prima che aggiorna
    `purged_at` pulisce. Simulato: `purged_at` cambia fra il controllo e l'aggiornamento."""
    tombstone(session, "water_entry", rows["water_entry"]["id"], received_days_ago=31)
    real_scalar = session.scalar

    def scalar_then_race(*args: Any, **kwargs: Any) -> Any:
        due = real_scalar(*args, **kwargs)
        session.execute(
            text("UPDATE app_user SET purged_at = now() WHERE id = :id"), {"id": USER_ID}
        )
        return due

    monkeypatch.setattr(session, "scalar", scalar_then_race)
    assert purge_if_due(session, USER_ID) == 0
    assert exists(session, "water_entry", rows["water_entry"]["id"])


def test_purge_cli_reports_database_errors_without_details(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], logs: LogCollector
) -> None:
    url = "postgresql://secretrole:secretpass@127.0.0.1:1/secretdb?connect_timeout=2"
    monkeypatch.setenv("TARA_DATABASE_URL", url)
    monkeypatch.setattr(sys, "argv", ["python -m tara_api.sync_purge"])
    monkeypatch.delitem(sys.modules, "tara_api.sync_purge")
    get_settings.cache_clear()
    try:
        with pytest.raises(SystemExit) as exit_info:
            runpy.run_module("tara_api.sync_purge", run_name="__main__")
    finally:
        get_settings.cache_clear()
    assert exit_info.value.code == 1
    out = capsys.readouterr()
    assert out.out == ""
    assert out.err == "Pulizia dei tombstone non riuscita: errore del database\n"
    everything = out.err + logs.text()
    for secret in ("secretrole", "secretpass", "secretdb", "127.0.0.1"):
        assert secret not in everything


def test_purge_works_as_tara_api_on_every_table(engine: Engine, api_engine: Engine) -> None:
    """R13: il ruolo dell'API può cancellare in ogni tabella che si purga."""
    user_id = uuid.uuid4()
    with Session(engine) as db, db.begin():
        rows = add_user(db, user_id)
        recipe_food = rows["recipe"]["food_id"]
        for table in TOMBSTONE_TABLES:
            tombstone(db, table, rows[table]["id"], received_days_ago=31)
        tombstone(db, "food", recipe_food, received_days_ago=31)
    try:
        with Session(api_engine) as db, db.begin():
            db.execute(text("SELECT set_config('app.user_id', :id, true)"), {"id": str(user_id)})
            # Every tombstone table, plus the recipe food and its recipe.
            assert purge_user(db, user_id) == len(TOMBSTONE_TABLES) + 2
        with Session(engine) as db:
            for table in TOMBSTONE_TABLES:
                assert not exists(db, table, rows[table]["id"]), table
            assert not exists(db, "recipe", recipe_food, key="food_id")
            assert exists(db, "user_setting", str(user_id), key="user_id")
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM app_user WHERE id = :id"), {"id": user_id})
            conn.execute(
                text("DELETE FROM food WHERE id = :id"), {"id": rows["diary_entry"]["food_id"]}
            )
