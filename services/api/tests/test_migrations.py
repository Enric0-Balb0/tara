"""Le migrazioni sono reversibili e descrivono esattamente i modelli ORM."""

from __future__ import annotations

import uuid

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from tara_api.db.base import Base
from tests.database import alembic_config, temporary_database
from tests.sync_rows import PIECE_COLUMNS, SUPPLEMENT_TABLES, insert_generic_food, insert_user_rows

CATALOG_TABLES = {"app_user", "category", "nutrient", "food", "food_name", "nutrient_value"}


def test_upgrade_downgrade_roundtrip() -> None:
    with temporary_database() as url:
        cfg = alembic_config(url)
        engine = create_engine(url)
        try:
            command.upgrade(cfg, "head")
            assert CATALOG_TABLES.issubset(inspect(engine).get_table_names())

            command.downgrade(cfg, "base")
            assert set(inspect(engine).get_table_names()) == {"alembic_version"}

            command.upgrade(cfg, "head")
            assert CATALOG_TABLES.issubset(inspect(engine).get_table_names())
        finally:
            engine.dispose()


def test_every_table_has_row_level_security(engine: Engine) -> None:
    """Su Supabase la chiave pubblica dell'app arriva alle tabelle di `public` tramite la
    Data API: con la sicurezza per riga attiva e nessuna policy non vede né scrive nulla.
    L'API resta proprietaria delle tabelle e non ne è limitata."""
    with engine.connect() as conn:
        unprotected = conn.scalars(
            text(
                "SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace "
                "AND relkind = 'r' AND NOT relrowsecurity ORDER BY relname"
            )
        ).all()

    assert unprotected == []


def test_models_match_migrations(engine: Engine) -> None:
    with engine.connect() as conn:
        context = MigrationContext.configure(conn, opts={"compare_type": True})
        differences = compare_metadata(context, Base.metadata)

    assert differences == []


BEFORE_COOKING = "9618bb40d12b"
BEFORE_BLS = "7e4b19c3a6d2"
BLS = "2f6d0a9b7c14"
FOOD_COOKING = "6794f1e91aaf"


def test_distinct_names_migration_explains_how_to_fix_duplicates() -> None:
    """Un database con il catalogo di prima (nomi uguali) non riceve un errore di vincolo
    grezzo: la migrazione dice come rimediare, e il primo passo del rimedio funziona anche
    se l'upgrade fallito ha annullato pure la colonna della cottura."""
    with temporary_database() as url:
        cfg = alembic_config(url)
        command.upgrade(cfg, BEFORE_COOKING)
        engine = create_engine(url)
        try:
            with engine.begin() as conn:
                for code in ("7099", "7100"):
                    conn.execute(
                        text(
                            "INSERT INTO food (id, name, state, base_unit, source, source_code) "
                            "VALUES (gen_random_uuid(), 'Pane', 'not_applicable', 'g', 'ciqual', "
                            ":code)"
                        ),
                        {"code": code},
                    )

            with pytest.raises(
                RuntimeError,
                match=rf"uguali: 1\..*upgrade {FOOD_COOKING}.*catalog_load.*upgrade head",
            ):
                command.upgrade(cfg, "head")

            command.upgrade(cfg, FOOD_COOKING)
            assert "cooking" in {column["name"] for column in inspect(engine).get_columns("food")}
        finally:
            engine.dispose()


def test_offline_sql_covers_the_distinct_names_migration(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Senza database i doppioni non si contano: l'SQL per le revisioni si genera lo stesso."""
    with temporary_database() as url:
        command.upgrade(alembic_config(url), f"{FOOD_COOKING}:head", sql=True)

    assert "ex_food_shared_name_state_cooking" in capsys.readouterr().out


BEFORE_PERSONAL_TABLES = "5d1c8e2f7a90"


def test_personal_tables_migration_numbers_existing_personal_foods() -> None:
    """Prima della sync il server non scrive alimenti personali; se ce n'è uno, riceve il suo
    numero (e il cursore dell'utente avanza), così `personal_food_synced` vale."""
    with temporary_database() as url:
        cfg = alembic_config(url)
        command.upgrade(cfg, BEFORE_PERSONAL_TABLES)
        engine = create_engine(url)
        try:
            with engine.begin() as conn:
                user = conn.scalar(
                    text("INSERT INTO app_user (id) VALUES (gen_random_uuid()) RETURNING id")
                )
                for name in ("Primo", "Secondo"):
                    conn.execute(
                        text(
                            "INSERT INTO food (id, user_id, name, source) "
                            "VALUES (gen_random_uuid(), :user, :name, 'manual')"
                        ),
                        {"user": user, "name": name},
                    )

            command.upgrade(cfg, "head")

            with engine.connect() as conn:
                seqs = conn.scalars(
                    text("SELECT server_seq FROM food WHERE user_id = :u ORDER BY server_seq"),
                    {"u": user},
                ).all()
                cursor = conn.scalar(
                    text("SELECT sync_seq FROM app_user WHERE id = :u"), {"u": user}
                )
        finally:
            engine.dispose()

    assert seqs == [1, 2]
    assert cursor == 2


BEFORE_PIECES = "c5b08757a878"
BEFORE = (*PIECE_COLUMNS, *SUPPLEMENT_TABLES)
"""Colonne e tabelle che lo schema prima dei pezzi non ha."""
PIECE_TABLES = ("diary_entry", "plan_item", "recipe_item", "saved_meal_item")


def test_bls_migration_is_not_undone_while_its_foods_exist() -> None:
    """Diari e ricette possono citarli: il downgrade si ferma e lascia tutto com'era. Senza
    quegli alimenti rimette i vincoli di prima."""
    insert = text(
        "INSERT INTO food (id, name, state, base_unit, source, source_code) "
        "VALUES (:id, 'Skyr', 'not_applicable', 'g', 'bls', 'M710100')"
    )
    with temporary_database() as url:
        cfg = alembic_config(url)
        command.upgrade(cfg, BLS)
        engine = create_engine(url)
        try:
            with engine.begin() as conn:
                conn.execute(insert, {"id": uuid.uuid4()})
            with pytest.raises(IntegrityError, match="ck_food_source"):
                command.downgrade(cfg, BEFORE_BLS)
            with engine.begin() as conn:
                assert conn.scalar(text("SELECT version_num FROM alembic_version")) == BLS
                assert conn.scalar(text("SELECT count(*) FROM food")) == 1
                conn.execute(text("DELETE FROM food"))

            command.downgrade(cfg, BEFORE_BLS)
            with pytest.raises(IntegrityError, match="ck_food_"), engine.begin() as conn:
                conn.execute(insert, {"id": uuid.uuid4()})
        finally:
            engine.dispose()


def test_pieces_migration_keeps_rows_and_the_previous_image_working() -> None:
    """Parte prima del deploy: le righe di prima restano, senza pezzi, e l'immagine vecchia,
    che non conosce le colonne, continua a scrivere. `tara_api` le legge e le scrive."""
    with temporary_database() as url:
        cfg = alembic_config(url)
        command.upgrade(cfg, BEFORE_PIECES)
        engine = create_engine(url)
        try:
            with engine.begin() as conn:
                user = uuid.uuid4()
                conn.execute(text("INSERT INTO app_user (id) VALUES (:id)"), {"id": user})
                insert_user_rows(conn, user, insert_generic_food(conn), without=BEFORE)

            command.upgrade(cfg, "head")

            with engine.begin() as conn:
                other = uuid.uuid4()
                conn.execute(text("INSERT INTO app_user (id) VALUES (:id)"), {"id": other})
                insert_user_rows(conn, other, insert_generic_food(conn), without=BEFORE)
                for table in PIECE_TABLES:
                    rows = conn.execute(text(f"SELECT pieces, piece_name FROM {table}")).all()
                    assert rows == [(None, None), (None, None)], table
                    for column in PIECE_COLUMNS:
                        for privilege in ("SELECT", "INSERT", "UPDATE"):
                            assert conn.scalar(
                                text("SELECT has_column_privilege('tara_api', :t, :c, :p)"),
                                {"t": table, "c": column, "p": privilege},
                            ), (table, column, privilege)

            command.downgrade(cfg, BEFORE_PIECES)
            with engine.connect() as conn:
                for table in PIECE_TABLES:
                    columns = {c["name"] for c in inspect(conn).get_columns(table)}
                    assert columns.isdisjoint(PIECE_COLUMNS), table
                    assert conn.scalar(text(f"SELECT count(*) FROM {table}")) == 2, table
        finally:
            engine.dispose()
