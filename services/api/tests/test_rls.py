"""Sicurezza per riga per il ruolo dell'API, `tara_api` (RNF-03, spec 6.5).

L'API si collega come `tara_api`, che non possiede le tabelle: le policy decidono quali
righe vede e scrive, in base a `app.user_id` della transazione. I test si collegano davvero
come `tara_api` (`api_engine`); i dati di partenza li committa `tara` e li cancella alla
fine.

PostgreSQL nomina la policy nell'errore solo per quelle RESTRICTIVE: per le permissive il
messaggio cita la tabella. Ogni test che si aspetta un rifiuto controlla quindi SQLSTATE e
tabella nell'errore, e in `pg_policies` che la policy attesa sia l'unica a poter ammettere
la riga.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import httpx2
import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from tara_api.auth import AuthenticatedUser, current_user
from tara_api.config import Settings, get_settings
from tara_api.db.models import AppUser, Food, FoodName, Nutrient, NutrientValue
from tara_api.db.session import get_session
from tara_api.enums import FoodSource, FoodState, Language, NameOrigin, Provenance
from tara_api.main import app
from tara_api.supabase_admin import get_admin_client
from tests.conftest import as_user
from tests.database import alembic_config, temporary_database
from tests.sync_rows import SYNCED, TABLES, insert_generic_food, insert_row, insert_user_rows

INSUFFICIENT_PRIVILEGE = "42501"
INSERT_PERSONAL_FOOD = (
    "INSERT INTO food (id, name, source, user_id, server_seq, origin_device, received_at) "
    "VALUES (gen_random_uuid(), 'Personale', 'manual', :uid, 1, gen_random_uuid(), now())"
)


@dataclass(frozen=True)
class Seed:
    user_a: uuid.UUID
    user_b: uuid.UUID
    food_a: uuid.UUID
    food_b: uuid.UUID
    generic: uuid.UUID
    generic_name: str
    nutrient: str
    other_nutrient: str


def cleanup(engine: Engine, users: list[uuid.UUID], foods: list[uuid.UUID]) -> None:
    """Cancella come `tara` ciò che un test ha committato: le righe personali cadono in
    cascata da `app_user`, i generici si cancellano per id."""
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM account_deletion WHERE user_id = ANY(:ids)"), {"ids": users})
        conn.execute(text("DELETE FROM app_user WHERE id = ANY(:ids)"), {"ids": users})
        conn.execute(text("DELETE FROM food WHERE id = ANY(:ids)"), {"ids": foods})


@pytest.fixture
def seed(engine: Engine) -> Iterator[Seed]:
    """Due utenti con un alimento ciascuno e un generico, con nomi e valori, committati."""
    tag = uuid.uuid4().hex[:10]
    with Session(engine) as db:
        nutrient, other = db.scalars(select(Nutrient.code).order_by(Nutrient.code).limit(2))
        user_a, user_b = AppUser(), AppUser()
        db.add_all([user_a, user_b])
        db.flush()
        food_a = Food(user_id=user_a.id, name=f"Mio rls{tag}", source=FoodSource.MANUAL, **SYNCED)
        food_b = Food(
            user_id=user_b.id, name=f"Altrui rls{tag}", source=FoodSource.MANUAL, **SYNCED
        )
        generic = Food(
            name=f"Generico rls{tag}",
            state=FoodState.NOT_APPLICABLE,
            source=FoodSource.CIQUAL,
            source_code=f"rls{tag}",
        )
        foods = [food_a, food_b, generic]
        db.add_all(foods)
        db.flush()
        for food in foods:
            db.add(
                FoodName(food_id=food.id, lang=Language.IT, name=food.name, origin=NameOrigin.USER)
            )
            db.add(
                NutrientValue(
                    food_id=food.id,
                    nutrient_code=nutrient,
                    amount_per_100=1,
                    provenance=Provenance.LABEL,
                    confidence=1.0,
                )
            )
        db.commit()
        data = Seed(
            user_a.id,
            user_b.id,
            food_a.id,
            food_b.id,
            generic.id,
            generic.name,
            nutrient,
            other,
        )
    try:
        yield data
    finally:
        cleanup(engine, [data.user_a, data.user_b], [data.generic])


@pytest.fixture
def api_conn(api_engine: Engine, seed: Seed) -> Iterator[Connection]:
    """Connessione come `tara_api` in una transazione annullata alla fine, prima che `seed`
    cancelli i suoi dati: le righe scritte dal test li terrebbero bloccati."""
    with api_engine.connect() as conn:
        outer = conn.begin()
        try:
            yield conn
        finally:
            outer.rollback()


def ids(conn: Connection, query: str, **params: Any) -> set[uuid.UUID]:
    return set(conn.scalars(text(query), params).all())


def foods_seen(conn: Connection, seed: Seed) -> set[uuid.UUID]:
    return ids(
        conn,
        "SELECT id FROM food WHERE id = ANY(:ids)",
        ids=[seed.food_a, seed.food_b, seed.generic],
    )


def rejected(conn: Connection, statement: str, **params: Any) -> str:
    """Esegue in un savepoint un'istruzione che le policy o i permessi devono rifiutare;
    restituisce il messaggio dell'errore."""
    with pytest.raises(DBAPIError) as caught, conn.begin_nested():
        conn.execute(text(statement), params)
    assert getattr(caught.value.orig, "sqlstate", None) == INSUFFICIENT_PRIVILEGE
    return str(caught.value.orig)


def policies_admitting(conn: Connection, table: str, command_: str) -> list[str]:
    """Le policy permissive di `tara_api` che possono ammettere una riga scritta con
    `command_` (INSERT, UPDATE o DELETE)."""
    return list(
        conn.scalars(
            text(
                "SELECT policyname FROM pg_policies WHERE schemaname = 'public' "
                "AND tablename = :table AND permissive = 'PERMISSIVE' "
                "AND 'tara_api' = ANY(roles) AND cmd IN (:cmd, 'ALL') ORDER BY policyname"
            ),
            {"table": table, "cmd": command_},
        )
    )


def test_food_owner_policy_hides_other_users_foods(api_conn: Connection, seed: Seed) -> None:
    as_user(api_conn, seed.user_a)

    assert foods_seen(api_conn, seed) == {seed.food_a, seed.generic}
    assert policies_admitting(api_conn, "food", "SELECT") == ["food_owner", "food_shared_read"]


def test_food_owner_policy_rejects_insert_for_other_user(api_conn: Connection, seed: Seed) -> None:
    as_user(api_conn, seed.user_a)

    message = rejected(
        api_conn,
        INSERT_PERSONAL_FOOD,
        uid=seed.user_b,
    )

    assert 'row-level security policy for table "food"' in message
    assert policies_admitting(api_conn, "food", "INSERT") == ["food_owner"]
    api_conn.execute(
        text(INSERT_PERSONAL_FOOD),
        {"uid": seed.user_a},
    )


def test_food_owner_policy_rejects_generic_foods(api_conn: Connection, seed: Seed) -> None:
    """L'API non crea, modifica né cancella mai il catalogo condiviso."""
    as_user(api_conn, seed.user_a)

    message = rejected(
        api_conn,
        "INSERT INTO food (id, name, source, source_code) "
        "VALUES (gen_random_uuid(), 'Finto', 'ciqual', 'x')",
    )
    updated = api_conn.execute(
        text("UPDATE food SET name = 'Rinominato' WHERE id = :id"), {"id": seed.generic}
    )
    deleted = api_conn.execute(text("DELETE FROM food WHERE id = :id"), {"id": seed.generic})

    assert 'table "food"' in message
    assert (updated.rowcount, deleted.rowcount) == (0, 0)
    assert policies_admitting(api_conn, "food", "UPDATE") == ["food_owner"]
    assert policies_admitting(api_conn, "food", "DELETE") == ["food_owner"]


def test_food_owner_policy_rejects_moving_a_food_to_another_user(
    api_conn: Connection, seed: Seed
) -> None:
    as_user(api_conn, seed.user_a)

    message = rejected(
        api_conn,
        "UPDATE food SET user_id = :other WHERE id = :id",
        other=seed.user_b,
        id=seed.food_a,
    )

    assert 'table "food"' in message


def test_nutrient_value_owner_policy_follows_food(api_conn: Connection, seed: Seed) -> None:
    as_user(api_conn, seed.user_a)

    seen = ids(
        api_conn,
        "SELECT food_id FROM nutrient_value WHERE food_id = ANY(:ids)",
        ids=[seed.food_a, seed.food_b, seed.generic],
    )
    insert = (
        "INSERT INTO nutrient_value "
        "(food_id, nutrient_code, amount_per_100, provenance, confidence) "
        "VALUES (:food, :code, 2, 'label', 1)"
    )
    message = rejected(api_conn, insert, food=seed.food_b, code=seed.other_nutrient)
    on_generic = rejected(api_conn, insert, food=seed.generic, code=seed.other_nutrient)
    api_conn.execute(text(insert), {"food": seed.food_a, "code": seed.other_nutrient})
    updated = api_conn.execute(
        text("UPDATE nutrient_value SET amount_per_100 = 9 WHERE food_id = ANY(:ids)"),
        {"ids": [seed.food_b, seed.generic]},
    )

    assert seen == {seed.food_a, seed.generic}
    assert 'table "nutrient_value"' in message
    assert 'table "nutrient_value"' in on_generic
    assert updated.rowcount == 0
    assert policies_admitting(api_conn, "nutrient_value", "INSERT") == ["nutrient_value_owner"]
    assert policies_admitting(api_conn, "nutrient_value", "UPDATE") == ["nutrient_value_owner"]


def test_food_name_read_policy_follows_food(api_conn: Connection, seed: Seed) -> None:
    as_user(api_conn, seed.user_a)

    seen = ids(
        api_conn,
        "SELECT food_id FROM food_name WHERE food_id = ANY(:ids)",
        ids=[seed.food_a, seed.food_b, seed.generic],
    )

    assert seen == {seed.food_a, seed.generic}
    assert policies_admitting(api_conn, "food_name", "SELECT") == ["food_name_read"]


def test_app_user_owner_policy(api_conn: Connection, seed: Seed) -> None:
    as_user(api_conn, seed.user_a)

    seen = ids(
        api_conn, "SELECT id FROM app_user WHERE id = ANY(:ids)", ids=[seed.user_a, seed.user_b]
    )
    message = rejected(api_conn, "INSERT INTO app_user (id) VALUES (:id)", id=uuid.uuid4())
    deleted = api_conn.execute(text("DELETE FROM app_user WHERE id = :id"), {"id": seed.user_b})

    assert seen == {seed.user_a}
    assert 'table "app_user"' in message
    assert deleted.rowcount == 0
    assert policies_admitting(api_conn, "app_user", "INSERT") == ["app_user_owner"]


def test_account_deletion_owner_policy(api_conn: Connection, seed: Seed) -> None:
    as_user(api_conn, seed.user_a)
    insert = "INSERT INTO account_deletion (user_id, deleted_at) VALUES (:id, now())"

    message = rejected(api_conn, insert, id=seed.user_b)
    api_conn.execute(text(insert), {"id": seed.user_a})
    seen = ids(api_conn, "SELECT user_id FROM account_deletion")
    no_delete = rejected(api_conn, "DELETE FROM account_deletion")

    assert 'table "account_deletion"' in message
    assert seen == {seed.user_a}
    assert "permission denied" in no_delete
    assert policies_admitting(api_conn, "account_deletion", "INSERT") == ["account_deletion_insert"]
    assert policies_admitting(api_conn, "account_deletion", "SELECT") == ["account_deletion_owner"]
    assert policies_admitting(api_conn, "account_deletion", "UPDATE") == []
    assert policies_admitting(api_conn, "account_deletion", "DELETE") == []


def test_no_user_setting_sees_nothing(api_engine: Engine, seed: Seed) -> None:
    """Senza `app.user_id` solo i generici. Anche sulla connessione del pool che prima ha
    servito un utente: lì il parametro resta definito ma vuoto, e non deve dare errore."""
    with api_engine.connect() as conn:
        for previous_user in (None, seed.user_a):
            if previous_user is not None:
                with conn.begin():
                    as_user(conn, previous_user)
            with conn.begin():
                users = ids(
                    conn,
                    "SELECT id FROM app_user WHERE id = ANY(:ids)",
                    ids=[seed.user_a, seed.user_b],
                )
                values = ids(
                    conn,
                    "SELECT food_id FROM nutrient_value WHERE food_id = ANY(:ids)",
                    ids=[seed.food_a, seed.food_b, seed.generic],
                )
                assert foods_seen(conn, seed) == {seed.generic}
                assert users == set()
                assert values == {seed.generic}
                assert ids(conn, "SELECT user_id FROM account_deletion") == set()


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE nutrient SET name_it = name_it",
        "UPDATE category SET name_it = name_it",
        "DELETE FROM food_name",
        "INSERT INTO food_name (food_id, lang, name, origin) "
        "SELECT id, 'it', 'x', 'user' FROM food LIMIT 1",
    ],
)
def test_catalog_read_policies_allow_select_only(
    api_conn: Connection, seed: Seed, statement: str
) -> None:
    as_user(api_conn, seed.user_a)

    assert api_conn.scalar(text("SELECT count(*) FROM nutrient")) > 0
    assert "permission denied" in rejected(api_conn, statement)
    assert policies_admitting(api_conn, "nutrient", "SELECT") == ["nutrient_read"]
    assert policies_admitting(api_conn, "category", "SELECT") == ["category_read"]


def test_every_table_has_a_policy_for_tara_api(engine: Engine) -> None:
    with engine.connect() as conn:
        uncovered = conn.scalars(
            text(
                "SELECT relname FROM pg_class c WHERE relnamespace = 'public'::regnamespace "
                "AND relkind = 'r' AND relname <> 'alembic_version' AND NOT EXISTS ("
                "  SELECT FROM pg_policies p WHERE p.schemaname = 'public' "
                "  AND p.tablename = c.relname AND 'tara_api' = ANY(p.roles)"
                ") ORDER BY relname"
            )
        ).all()

    assert uncovered == []


@pytest.fixture
def personal_rows(engine: Engine) -> Iterator[tuple[uuid.UUID, uuid.UUID, dict[str, Any]]]:
    """Una riga per tabella sincronizzata per due utenti, committata come `tara`."""
    user_a, user_b = uuid.uuid4(), uuid.uuid4()
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO app_user (id) VALUES (:a), (:b)"), {"a": user_a, "b": user_b}
        )
        generic = insert_generic_food(conn)
        rows_a = insert_user_rows(conn, user_a, generic)
        insert_user_rows(conn, user_b, generic)
    try:
        yield user_a, user_b, rows_a
    finally:
        cleanup(engine, [user_a, user_b], [generic])


def test_owner_policies_isolate_personal_tables(
    api_engine: Engine, personal_rows: tuple[uuid.UUID, uuid.UUID, dict[str, Any]]
) -> None:
    user_a, user_b, rows_a = personal_rows
    with api_engine.connect() as conn:  # never committed
        as_user(conn, user_a)
        for table in TABLES:
            seen = ids(
                conn,
                f"SELECT DISTINCT user_id FROM {table} WHERE user_id = ANY(:ids)",
                ids=[user_a, user_b],
            )
            updated = conn.execute(text(f"UPDATE {table} SET updated_at = updated_at"))
            expected_rows = 2 if table == "food" else 1  # food: also the recipe's food

            assert seen == {user_a}, table
            assert updated.rowcount == expected_rows, table
            assert policies_admitting(conn, table, "INSERT") == [f"{table}_owner"], table

            key = {"recipe": "food_id", "user_setting": "key"}.get(table, "id")
            foreign = rows_a[table] | {"user_id": str(user_b), key: str(uuid.uuid4())}
            with pytest.raises(DBAPIError) as caught, conn.begin_nested():
                insert_row(conn, table, foreign)
            assert getattr(caught.value.orig, "sqlstate", None) == INSUFFICIENT_PRIVILEGE
            assert f'table "{table}"' in str(caught.value.orig), table
        deleted = conn.execute(text("DELETE FROM diary_entry"))
        assert deleted.rowcount == 1


def test_personal_tables_are_invisible_without_user(
    api_engine: Engine, personal_rows: tuple[uuid.UUID, uuid.UUID, dict[str, Any]]
) -> None:
    user_a, user_b, _ = personal_rows
    with api_engine.connect() as conn:  # never committed
        for table in TABLES:
            seen = ids(
                conn,
                f"SELECT user_id FROM {table} WHERE user_id = ANY(:ids)",
                ids=[user_a, user_b],
            )
            assert seen == set(), table


def test_sync_meta_is_read_only_for_tara_api(api_conn: Connection) -> None:
    assert api_conn.scalar(text("SELECT count(*) FROM sync_meta")) == 1
    assert "permission denied" in rejected(
        api_conn, "UPDATE sync_meta SET epoch = gen_random_uuid()"
    )
    assert policies_admitting(api_conn, "sync_meta", "SELECT") == ["sync_meta_read"]


def test_tara_api_cannot_touch_alembic_version(api_conn: Connection) -> None:
    assert "permission denied" in rejected(api_conn, "SELECT * FROM alembic_version")


def test_api_role_offline_sql_has_the_bootstrap_guard(capsys: pytest.CaptureFixture[str]) -> None:
    """L'SQL offline della migrazione contiene il controllo che, senza il ruolo, la ferma
    rimandando a `bootstrap.sql`. Solo l'SQL generato: il ruolo è di tutto il cluster e
    toglierlo durante i test romperebbe le altre sessioni."""
    with temporary_database() as url:
        command.upgrade(alembic_config(url), "a41c7d93e2b5:head", sql=True)

    out = capsys.readouterr().out
    assert "infra/supabase/bootstrap.sql" in out
    assert "CREATE POLICY food_owner" in out


# --- Endpoint serviti come tara_api ------------------------------------------------------


@pytest.fixture
def api_as_tara_api(api_engine: Engine) -> Iterator[TestClient]:
    """Client con sessioni vere di `tara_api`, una per richiesta, come in produzione."""

    def api_session() -> Iterator[Session]:
        with Session(api_engine) as db:
            yield db

    app.dependency_overrides[get_session] = api_session
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_catalog_endpoints_work_as_tara_api_without_user(
    api_as_tara_api: TestClient, seed: Seed
) -> None:
    search = api_as_tara_api.get("/v1/foods/search", params={"q": seed.generic_name})
    personal_search = api_as_tara_api.get("/v1/foods/search", params={"q": "Mio"})

    assert [item["id"] for item in search.json()["items"]] == [str(seed.generic)]
    assert all(item["id"] != str(seed.food_a) for item in personal_search.json()["items"])
    assert api_as_tara_api.get(f"/v1/foods/{seed.generic}").status_code == 200
    assert api_as_tara_api.get(f"/v1/foods/{seed.food_a}").status_code == 404
    assert api_as_tara_api.get("/v1/catalog").status_code == 200
    assert api_as_tara_api.get("/ready").status_code == 200


def test_me_and_delete_me_work_as_tara_api(api_as_tara_api: TestClient, engine: Engine) -> None:
    user_id = uuid.uuid4()
    http = httpx2.Client(transport=httpx2.MockTransport(lambda _r: httpx2.Response(200, json={})))
    settings = Settings(supabase_url="https://ref.supabase.co", supabase_secret_key="sb_secret_x")
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(id=user_id, email=None)
    app.dependency_overrides[get_admin_client] = lambda: http
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        assert api_as_tara_api.get("/v1/me").status_code == 200
        assert api_as_tara_api.get("/v1/me").status_code == 200
        with engine.connect() as conn:
            created = conn.scalar(
                text("SELECT count(*) FROM app_user WHERE id = :id"), {"id": user_id}
            )

        assert api_as_tara_api.delete("/v1/me").status_code == 204
        assert api_as_tara_api.get("/v1/me").status_code == 410
        assert api_as_tara_api.delete("/v1/me").status_code == 204
        with engine.connect() as conn:
            remaining = conn.scalar(
                text("SELECT count(*) FROM app_user WHERE id = :id"), {"id": user_id}
            )
            recorded = conn.scalar(
                text("SELECT count(*) FROM account_deletion WHERE user_id = :id"), {"id": user_id}
            )
    finally:
        http.close()
        cleanup(engine, [user_id], [])

    assert (created, remaining, recorded) == (1, 0, 1)
