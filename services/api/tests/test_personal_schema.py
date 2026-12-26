"""Tabelle personali sul server per la sincronizzazione (RNF-03, spec 6.5 e 6.6).

Le stesse regole del telefono, con gli stessi nomi di vincolo, più quelle che sul telefono
non servono: proprietario uguale fra figlio e genitore, alimenti generici o dell'utente.
Ogni test nomina il vincolo atteso.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tara_api.db.models import AppUser
from tests.sync_rows import TABLES, insert_generic_food, insert_row, insert_user_rows

PHONE_SCHEMA = Path(__file__).resolve().parents[3] / "apps/mobile/src/data/database/schema.ts"


@dataclass(frozen=True)
class Rows:
    user_a: uuid.UUID
    user_b: uuid.UUID
    generic: uuid.UUID
    a: dict[str, dict[str, Any]]
    b: dict[str, dict[str, Any]]


@pytest.fixture
def rows(session: Session) -> Rows:
    """Una riga per tabella per due utenti, che puntano allo stesso generico."""
    user_a, user_b = AppUser(), AppUser()
    session.add_all([user_a, user_b])
    session.flush()
    generic = insert_generic_food(session)
    return Rows(
        user_a.id,
        user_b.id,
        generic,
        insert_user_rows(session, user_a.id, generic),
        insert_user_rows(session, user_b.id, generic),
    )


@pytest.fixture
def immediate(session: Session) -> Iterator[None]:
    """Le FK composte e `food_ref_allowed` si controllano al commit: qui subito."""
    session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
    yield


def violates(constraint: str) -> pytest.RaisesExc[IntegrityError]:
    return pytest.raises(IntegrityError, match=rf"\b{constraint}\b")


def copy_of(row: dict[str, Any], **changes: Any) -> dict[str, Any]:
    """La stessa riga con un id nuovo; eliminata se può esserlo, così gli unici parziali non
    scattano prima del vincolo che il test vuole vedere."""
    copy = row | {"id": str(uuid.uuid4())}
    if "deleted_at" in row:
        copy["deleted_at"] = "2026-12-05T10:42:00.123Z"
    return copy | changes


def insert_violating(session: Session, constraint: str, table: str, row: dict[str, Any]) -> None:
    with violates(constraint), session.begin_nested():
        insert_row(session, table, row)
        session.flush()


# --- Proprietario --------------------------------------------------------------------------


def test_every_user_table_cascades_from_app_user(engine: Engine) -> None:
    """Spec 6.10: `DELETE /v1/me` porta via ogni tabella con `user_id`. `account_deletion`
    no: è la traccia che sopravvive alla cancellazione, senza chiave esterna."""
    with engine.connect() as conn:
        missing = conn.scalars(
            text(
                "SELECT c.table_name FROM information_schema.columns c "
                "JOIN information_schema.tables t USING (table_schema, table_name) "
                "WHERE c.table_schema = 'public' AND c.column_name = 'user_id' "
                "AND t.table_type = 'BASE TABLE' AND c.table_name <> 'account_deletion' "
                "AND NOT EXISTS ("
                "  SELECT FROM pg_constraint k WHERE k.contype = 'f' "
                "  AND k.conrelid = c.table_name::text::regclass "
                "  AND k.confrelid = 'app_user'::regclass AND k.confdeltype = 'c' "
                "  AND k.conkey = ARRAY[(SELECT attnum FROM pg_attribute "
                "    WHERE attrelid = c.table_name::text::regclass AND attname = 'user_id')]"
                ") ORDER BY 1"
            )
        ).all()

    assert missing == []


def test_deleting_a_user_removes_every_synced_row(session: Session, rows: Rows) -> None:
    session.execute(text("DELETE FROM app_user WHERE id = :id"), {"id": rows.user_a})
    session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))

    for table in TABLES:
        left = session.scalar(
            text(f"SELECT count(*) FROM {table} WHERE user_id = ANY(:ids)"),
            {"ids": [rows.user_a, rows.user_b]},
        )
        assert left == (2 if table == "food" else 1), table


# --- Figlio e genitore dello stesso utente ---------------------------------------------------

CHILD_PARENT = [
    (
        "saved_meal_item",
        "saved_meal_id",
        "saved_meal",
        "fk_saved_meal_item_saved_meal_id_saved_meal",
    ),
    ("diary_entry", "meal_slot_id", "meal_slot", "fk_diary_entry_meal_slot_id_meal_slot"),
    ("plan_item", "day_type_id", "day_type", "fk_plan_item_day_type_id_day_type"),
    ("plan_item", "meal_slot_id", "meal_slot", "fk_plan_item_meal_slot_id_meal_slot"),
    ("recipe_item", "recipe_id", "recipe", "fk_recipe_item_recipe_id_recipe"),
    ("day_type_target", "day_type_id", "day_type", "fk_day_type_target_day_type_id_day_type"),
    ("day_plan", "day_type_id", "day_type", "fk_day_plan_day_type_id_day_type"),
    ("day_type_water", "day_type_id", "day_type", "fk_day_type_water_day_type_id_day_type"),
]


@pytest.mark.usefixtures("immediate")
@pytest.mark.parametrize(("child", "column", "parent", "constraint"), CHILD_PARENT)
def test_child_and_parent_belong_to_the_same_user(
    session: Session, rows: Rows, child: str, column: str, parent: str, constraint: str
) -> None:
    key = "food_id" if parent == "recipe" else "id"
    other_parent = rows.a[parent][key]

    insert_violating(session, constraint, child, copy_of(rows.b[child], **{column: other_parent}))


@pytest.mark.usefixtures("immediate")
def test_saved_meal_item_user_matches_meal(session: Session, rows: Rows) -> None:
    item = copy_of(rows.b["saved_meal_item"], saved_meal_id=rows.a["saved_meal"]["id"])

    insert_violating(
        session, "fk_saved_meal_item_saved_meal_id_saved_meal", "saved_meal_item", item
    )


@pytest.mark.usefixtures("immediate")
def test_diary_entry_slot_belongs_to_user(session: Session, rows: Rows) -> None:
    entry = copy_of(rows.b["diary_entry"], meal_slot_id=rows.a["meal_slot"]["id"])

    insert_violating(session, "fk_diary_entry_meal_slot_id_meal_slot", "diary_entry", entry)


@pytest.mark.usefixtures("immediate")
def test_plan_item_day_type_belongs_to_user(session: Session, rows: Rows) -> None:
    item = copy_of(rows.b["plan_item"], day_type_id=rows.a["day_type"]["id"])

    insert_violating(session, "fk_plan_item_day_type_id_day_type", "plan_item", item)


@pytest.mark.usefixtures("immediate")
def test_recipe_item_recipe_belongs_to_user(session: Session, rows: Rows) -> None:
    item = copy_of(rows.b["recipe_item"], recipe_id=rows.a["recipe"]["food_id"])

    insert_violating(session, "fk_recipe_item_recipe_id_recipe", "recipe_item", item)


@pytest.mark.usefixtures("immediate")
def test_recipe_is_a_food_of_the_same_user(session: Session, rows: Rows) -> None:
    """Una ricetta di B sull'alimento personale di A."""
    recipe = rows.b["recipe"] | {"food_id": rows.a["food"]["id"]}

    insert_violating(session, "fk_recipe_food_id_food", "recipe", recipe)


def test_composite_keys_are_checked_at_commit(session: Session, rows: Rows) -> None:
    """Deferrable: il telefono può mandare un figlio nello stesso lotto prima del genitore."""
    entry = copy_of(rows.b["diary_entry"], meal_slot_id=str(uuid.uuid4()))
    with violates("fk_diary_entry_meal_slot_id_meal_slot"), session.begin_nested():
        insert_row(session, "diary_entry", entry)
        session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))


# --- Alimenti generici o dell'utente (food_ref_allowed) --------------------------------------

FOOD_REFS = [
    ("recipe_item", "ingredient_food_id"),
    ("saved_meal_item", "food_id"),
    ("favorite_food", "food_id"),
]


@pytest.mark.usefixtures("immediate")
@pytest.mark.parametrize(("table", "column"), FOOD_REFS)
def test_recipe_ingredient_must_be_shared_or_own(
    session: Session, rows: Rows, table: str, column: str
) -> None:
    """Spec 6.6, regola del Task H: lo stesso per ingredienti, voci dei pasti e preferiti."""
    others = copy_of(rows.b[table], **{column: rows.a["food"]["id"]})
    missing = copy_of(rows.b[table], **{column: str(uuid.uuid4())})
    own = copy_of(rows.b[table], **{column: rows.b["food"]["id"]})
    shared = copy_of(rows.b[table], **{column: str(rows.generic)})

    insert_violating(session, "food_ref_allowed", table, others)
    insert_violating(session, "food_ref_allowed", table, missing)
    insert_row(session, table, own)
    insert_row(session, table, shared)
    with violates("food_ref_allowed"), session.begin_nested():
        session.execute(
            text(f"UPDATE {table} SET {column} = :food WHERE id = :id"),
            {"food": rows.a["food"]["id"], "id": own["id"]},
        )


@pytest.mark.usefixtures("immediate")
def test_food_reference_is_checked_only_when_it_changes(session: Session, rows: Rows) -> None:
    """Un preferito il cui alimento personale non c'è più si può ancora eliminare (o
    riscrivere uguale, come fa un upsert); cambiare il riferimento invece si controlla."""
    favorite = rows.b["favorite_food"] | {"id": str(uuid.uuid4()), "food_id": rows.b["food"]["id"]}
    favorite["deleted_at"] = None
    insert_row(session, "favorite_food", favorite)
    session.execute(text("DELETE FROM food WHERE id = :id"), {"id": rows.b["food"]["id"]})

    session.execute(
        text(
            "UPDATE favorite_food SET deleted_at = now(), food_id = food_id, user_id = user_id "
            "WHERE id = :id"
        ),
        {"id": favorite["id"]},
    )
    with violates("food_ref_allowed"), session.begin_nested():
        session.execute(
            text("UPDATE favorite_food SET food_id = :food WHERE id = :id"),
            {"food": rows.a["food"]["id"], "id": favorite["id"]},
        )


# --- Unici parziali del telefono -----------------------------------------------------------

PARTIAL_UNIQUES = [
    ("meal_slot_name_once", "meal_slot"),
    ("day_plan_one_per_day", "day_plan"),
    ("weight_entry_one_per_day", "weight_entry"),
    ("favorite_food_once", "favorite_food"),
    ("day_type_target_one_per_day", "day_type_target"),
    ("day_type_water_once", "day_type_water"),
    ("diary_entry_plan_item_once", "diary_entry"),
    ("supplement_intake_once", "supplement_intake"),
]


@pytest.mark.parametrize(("index", "table"), PARTIAL_UNIQUES)
def test_partial_uniques_match_the_phone(
    session: Session, rows: Rows, index: str, table: str
) -> None:
    """Una seconda riga viva con la stessa chiave naturale viola l'unico; eliminata no."""
    live = rows.a[table] | {"id": str(uuid.uuid4())}
    if table == "meal_slot":
        live["name"] = f"  {live['name'].upper()} "

    insert_violating(session, index, table, live)
    insert_row(session, table, copy_of(rows.a[table]))


# --- Controlli del telefono ----------------------------------------------------------------

# Phone CHECK name -> where the server enforces it: a constraint on the table (same name for
# the new tables, R7), or the column type / NOT NULL where the CHECK only guards SQLite's
# loose typing. `food` keeps its catalog constraints (R8).
TYPE = "type"
NOT_NULL = "not null"
PHONE_CHECKS: dict[str, tuple[str, str]] = {
    "food_state_valid": ("food", "ck_food_state"),
    "food_base_unit_valid": ("food", "ck_food_base_unit"),
    "food_source_valid": ("food", "ck_food_source"),
    "food_cooking_valid": ("food", "ck_food_cooking_only_cooked"),
    "food_search_visibility_valid": ("food", "ck_food_search_visibility"),
    "food_personal_dated": ("food", NOT_NULL),
    "food_serving_positive": ("food", "ck_food_serving_size_positive"),
    "food_serving_name_needs_grams": ("food", "food_serving_name_needs_grams"),
    "meal_slot_name_not_blank": ("meal_slot", "meal_slot_name_not_blank"),
    "meal_slot_expected_time_valid": ("meal_slot", "meal_slot_expected_time_valid"),
    "diary_entry_date_valid": ("diary_entry", TYPE),
    "diary_entry_food_state_valid": ("diary_entry", "diary_entry_food_state_valid"),
    "diary_entry_quantity_positive": ("diary_entry", "diary_entry_quantity_positive"),
    "diary_entry_unit_valid": ("diary_entry", "diary_entry_unit_valid"),
    "diary_entry_snapshot_json": ("diary_entry", "diary_entry_snapshot_object"),
    "diary_entry_pieces_positive": ("diary_entry", "diary_entry_pieces_positive"),
    "diary_entry_piece_name_needs_pieces": (
        "diary_entry",
        "diary_entry_piece_name_needs_pieces",
    ),
    "day_type_name_not_blank": ("day_type", "day_type_name_not_blank"),
    "day_type_target_valid_from_valid": ("day_type_target", TYPE),
    "day_type_target_values_non_negative": (
        "day_type_target",
        "day_type_target_values_non_negative",
    ),
    "day_plan_date_valid": ("day_plan", TYPE),
    "plan_item_food_state_valid": ("plan_item", "plan_item_food_state_valid"),
    "plan_item_quantity_positive": ("plan_item", "plan_item_quantity_positive"),
    "plan_item_unit_valid": ("plan_item", "plan_item_unit_valid"),
    "plan_item_snapshot_json": ("plan_item", "plan_item_snapshot_object"),
    "plan_item_pieces_positive": ("plan_item", "plan_item_pieces_positive"),
    "plan_item_piece_name_needs_pieces": (
        "plan_item",
        "plan_item_piece_name_needs_pieces",
    ),
    "favorite_food_state_valid": ("favorite_food", "favorite_food_state_valid"),
    "recipe_yield_mode_valid": ("recipe", "recipe_yield_mode_valid"),
    "recipe_yield_complete": ("recipe", "recipe_yield_complete"),
    "recipe_item_grams_positive": ("recipe_item", "recipe_item_grams_positive"),
    "recipe_item_not_itself": ("recipe_item", "recipe_item_not_itself"),
    "recipe_item_pieces_positive": ("recipe_item", "recipe_item_pieces_positive"),
    "recipe_item_piece_name_needs_pieces": (
        "recipe_item",
        "recipe_item_piece_name_needs_pieces",
    ),
    "saved_meal_name_not_blank": ("saved_meal", "saved_meal_name_not_blank"),
    "saved_meal_item_state_valid": ("saved_meal_item", "saved_meal_item_state_valid"),
    "saved_meal_item_quantity_positive": ("saved_meal_item", "saved_meal_item_quantity_positive"),
    "saved_meal_item_unit_valid": ("saved_meal_item", "saved_meal_item_unit_valid"),
    "saved_meal_item_pieces_positive": ("saved_meal_item", "saved_meal_item_pieces_positive"),
    "saved_meal_item_piece_name_needs_pieces": (
        "saved_meal_item",
        "saved_meal_item_piece_name_needs_pieces",
    ),
    "water_entry_date_valid": ("water_entry", TYPE),
    "water_entry_ml_positive": ("water_entry", "water_entry_ml_positive"),
    "day_type_water_ml_positive": ("day_type_water", "day_type_water_ml_positive"),
    "weight_entry_date_valid": ("weight_entry", TYPE),
    "weight_entry_kg_range": ("weight_entry", "weight_entry_kg_range"),
    "weight_entry_source_valid": ("weight_entry", "weight_entry_source_valid"),
    "supplement_name_not_blank": ("supplement", "supplement_name_not_blank"),
    "supplement_schedule_json": ("supplement", "supplement_schedule_object"),
    "supplement_label_values_json": ("supplement", "supplement_label_values_object"),
    "supplement_intake_date_valid": ("supplement_intake", TYPE),
    "supplement_intake_status_valid": ("supplement_intake", "supplement_intake_status_valid"),
    "supplement_intake_dose_positive": ("supplement_intake", "supplement_intake_dose_positive"),
    "consent_purpose_valid": ("consent_record", "consent_purpose_valid"),
    "consent_age_confirmed_valid": ("consent_record", TYPE),
    "consent_health_needs_age": ("consent_record", "consent_health_needs_age"),
}
"""Con TYPE il controllo del telefono valida un tipo che sul server è vero: `date`, `jsonb`,
`boolean`. Con NOT NULL: `food_personal_dated`, perché sul server ogni alimento ha le date."""

NOT_IN_CONTRACT = {
    "nutrient_value_amount_non_negative",
    "nutrient_value_provenance_valid",
    "nutrient_value_confidence_range",
    # Il barcode degli alimenti personali resta sul telefono (local_only nel contratto).
    "food_barcode_valid",
}


def test_phone_check_list_is_complete() -> None:
    """L'elenco qui sopra copre ogni CHECK di `schema.ts`: uno nuovo sul telefono lo
    aggiunge anche qui, e quindi sul server."""
    phone = set(re.findall(r"CONSTRAINT (\w+)\s+CHECK", PHONE_SCHEMA.read_text("utf-8")))

    assert phone - NOT_IN_CONTRACT == set(PHONE_CHECKS)


def test_phone_check_constraints_exist(engine: Engine) -> None:
    with engine.connect() as conn:
        server = {
            (table, name)
            for table, name in conn.execute(
                text(
                    "SELECT conrelid::regclass::text, conname FROM pg_constraint "
                    "WHERE contype = 'c' AND connamespace = 'public'::regnamespace"
                )
            )
        }
        columns = {
            table: {c["name"]: c for c in inspect(conn).get_columns(table)}
            for table in {t for t, _ in PHONE_CHECKS.values()}
        }

    missing = [
        (phone, table, where)
        for phone, (table, where) in PHONE_CHECKS.items()
        if where not in (TYPE, NOT_NULL) and (table, where) not in server
    ]
    assert missing == []
    assert not columns["food"]["created_at"]["nullable"]
    assert not columns["food"]["updated_at"]["nullable"]
    typed = {
        "diary_entry": ("date", "DATE"),
        "day_type_target": ("valid_from", "DATE"),
        "day_plan": ("date", "DATE"),
        "water_entry": ("date", "DATE"),
        "weight_entry": ("date", "DATE"),
        "supplement_intake": ("date", "DATE"),
        "consent_record": ("age_confirmed", "BOOLEAN"),
    }
    for table, (column, type_name) in typed.items():
        assert str(columns[table][column]["type"]) == type_name, table


@pytest.mark.parametrize(
    ("constraint", "table", "changes"),
    [
        ("meal_slot_name_not_blank", "meal_slot", {"name": "  "}),
        ("meal_slot_expected_time_valid", "meal_slot", {"expected_time": "7:30"}),
        ("diary_entry_quantity_positive", "diary_entry", {"quantity": 0}),
        ("diary_entry_food_state_valid", "diary_entry", {"food_state": "fried"}),
        ("day_type_target_values_non_negative", "day_type_target", {"kcal": -1}),
        ("recipe_yield_complete", "recipe", {"portions": 0}),
        ("recipe_item_not_itself", "recipe_item", {"ingredient_food_id": "SELF"}),
        ("weight_entry_kg_range", "weight_entry", {"kg": 19.9}),
        ("supplement_name_not_blank", "supplement", {"name": " "}),
        ("supplement_schedule_object", "supplement", {"schedule": "[]"}),
        ("supplement_label_values_object", "supplement", {"label_values": "[]"}),
        ("supplement_intake_status_valid", "supplement_intake", {"status": "forse"}),
        ("supplement_intake_dose_positive", "supplement_intake", {"dose": 0}),
        ("consent_health_needs_age", "consent_record", {"age_confirmed": False}),
        ("food_serving_name_needs_grams", "food", {"serving_g": None}),
        *(
            case
            for table in ("diary_entry", "plan_item", "recipe_item", "saved_meal_item")
            for case in (
                (f"{table}_pieces_positive", table, {"pieces": 0}),
                (
                    f"{table}_piece_name_needs_pieces",
                    table,
                    {"pieces": None, "piece_name": "uovo"},
                ),
            )
        ),
    ],
)
def test_phone_checks_reject_like_the_phone(
    session: Session, rows: Rows, constraint: str, table: str, changes: dict[str, Any]
) -> None:
    key = "food_id" if table == "recipe" else "id"
    row = rows.a[table]
    if changes.get("ingredient_food_id") == "SELF":
        changes = {"ingredient_food_id": row["recipe_id"]}
    assignments = ", ".join(f"{'serving_size' if c == 'serving_g' else c} = :{c}" for c in changes)

    with violates(constraint), session.begin_nested():
        session.execute(
            text(f"UPDATE {table} SET {assignments} WHERE {key} = :key"),
            changes | {"key": row[key]},
        )


@pytest.mark.parametrize("table", ["diary_entry", "plan_item"])
def test_snapshot_must_be_an_object(session: Session, rows: Rows, table: str) -> None:
    with violates(f"{table}_snapshot_object"), session.begin_nested():
        session.execute(
            text(f"UPDATE {table} SET nutrients_snapshot = '[52]' WHERE id = :id"),
            {"id": rows.a[table]["id"]},
        )


# --- Colonne del server --------------------------------------------------------------------


@pytest.mark.parametrize("column", ["server_seq", "origin_device", "received_at"])
def test_personal_food_must_be_synced(session: Session, rows: Rows, column: str) -> None:
    """Un alimento personale arriva solo dalla sync, quindi ha le sue colonne; un generico no."""
    with violates("personal_food_synced"), session.begin_nested():
        session.execute(
            text(f"UPDATE food SET {column} = NULL WHERE id = :id"), {"id": rows.a["food"]["id"]}
        )

    seq = session.scalar(text("SELECT server_seq FROM food WHERE id = :id"), {"id": rows.generic})
    assert seq is None


def test_received_at_defaults_to_now(session: Session, rows: Rows) -> None:
    for table in TABLES:
        key = "food_id" if table == "recipe" else "key" if table == "user_setting" else "id"
        received = session.scalar(
            text(f"SELECT received_at = now() FROM {table} WHERE {key} = :key"),
            {"key": rows.a[table][key]},
        )
        assert received is True, table  # food: set explicitly, it has no default


def test_app_user_starts_with_empty_sync_cursor(session: Session) -> None:
    user = AppUser()
    session.add(user)
    session.flush()

    cursor = session.execute(
        text("SELECT sync_seq, purged_seq, purged_at FROM app_user WHERE id = :id"),
        {"id": user.id},
    ).one()

    assert tuple(cursor) == (0, 0, None)


def test_sync_meta_has_exactly_one_epoch(session: Session) -> None:
    epochs = session.scalars(text("SELECT epoch FROM sync_meta")).all()

    assert len(epochs) == 1
    assert isinstance(epochs[0], uuid.UUID)
    with violates("ck_sync_meta_single_row"), session.begin_nested():
        session.execute(text("INSERT INTO sync_meta (id, epoch) VALUES (2, gen_random_uuid())"))


def test_every_synced_table_has_the_server_columns(engine: Engine) -> None:
    with engine.connect() as conn:
        inspector = inspect(conn)
        for table in TABLES:
            columns = {c["name"]: c for c in inspector.get_columns(table)}
            nullable = table == "food"
            assert str(columns["server_seq"]["type"]) == "BIGINT", table
            assert str(columns["origin_device"]["type"]) == "UUID", table
            assert str(columns["received_at"]["type"]) == "TIMESTAMP", table
            for column in ("server_seq", "origin_device", "received_at"):
                assert columns[column]["nullable"] is nullable, (table, column)
            indexes = {i["name"]: i["column_names"] for i in inspector.get_indexes(table)}
            assert indexes[f"ix_{table}_user_id_server_seq"] == ["user_id", "server_seq"], table
