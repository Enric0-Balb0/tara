"""`GET /v1/sync/pull` (RNF-03, spec 6.4, 6.7, 6.11): le righe dell'utente dopo un cursore.

Quasi tutti i test scrivono con il push e leggono con il pull, dal client HTTP con la
sessione del test (ruolo `tara`, tutto annullato alla fine). Uno gira come `tara_api` su
dati committati (R13) e pulisce come `tara`.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from tara_api import sync_purge, sync_store
from tara_api.auth import AuthenticatedUser, current_user
from tara_api.db.models import AccountDeletion
from tara_api.db.session import get_session
from tara_api.main import app
from tara_api.sync_wire import MIN_SCHEMA_VERSION
from tests.conftest import LogCollector
from tests.sync_rows import example_rows, insert_generic_food

USER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000b1")
DEVICE_A = uuid.UUID("0190a3c4-0000-7000-8000-00000000000a")
DEVICE_B = uuid.UUID("0190a3c4-0000-7000-8000-00000000000b")
T0 = "2026-12-05T10:41:00.000Z"
T2 = "2026-12-05T10:43:00.456Z"
PUSH = "/v1/sync/push"
PULL = "/v1/sync/pull"

Changes = list[tuple[str, dict[str, Any]]]
Rows = dict[str, dict[str, Any]]
Query = dict[str, str | int]


def push(api: TestClient, changes: Changes, device: uuid.UUID = DEVICE_A) -> list[dict[str, Any]]:
    response = api.post(
        PUSH,
        json={
            "device_id": str(device),
            "schema_version": MIN_SCHEMA_VERSION,
            "changes": [{"table": table, "row": row} for table, row in changes],
        },
    )
    assert response.status_code == 200, response.text
    results: list[dict[str, Any]] = response.json()["results"]
    assert all(r["status"] == "applied" for r in results), results
    return results


def pull_response(
    api: TestClient, since: int = 0, device: uuid.UUID = DEVICE_B, **params: str | int
) -> Any:
    query: Query = {"since": since, "device_id": str(device), **params}
    return api.get(PULL, params=query)


def pull(
    api: TestClient, since: int = 0, device: uuid.UUID = DEVICE_B, **params: str | int
) -> dict[str, Any]:
    response = pull_response(api, since, device, **params)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def seq_of(session: Session, table: str, row_id: str) -> int:
    key = "food_id" if table == "recipe" else "id"
    return int(
        session.scalar(text(f"SELECT server_seq FROM {table} WHERE {key} = :id"), {"id": row_id})
        or 0
    )


def server_epoch(session: Session) -> str:
    return str(session.scalar(text("SELECT epoch FROM sync_meta")))


@pytest.fixture
def api(client: TestClient) -> TestClient:
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(id=USER_ID, email=None)
    return client


@pytest.fixture
def rows(session: Session) -> Rows:
    return example_rows(USER_ID, insert_generic_food(session))


@pytest.fixture
def consented(api: TestClient, rows: Rows) -> Rows:
    """Il consenso arriva con un push, che crea `app_user`: è la riga con `server_seq` 1."""
    push(api, [("consent_record", rows["consent_record"])])
    return rows


@pytest.fixture
def three(api: TestClient, consented: Rows) -> Changes:
    """Tre righe dopo il consenso, con `server_seq` 2, 3 e 4."""
    changes: Changes = [
        ("meal_slot", consented["meal_slot"]),
        ("day_type", consented["day_type"]),
        ("water_entry", consented["water_entry"]),
    ]
    push(api, changes)
    return changes


# --- Lettura ------------------------------------------------------------------------------


def test_pull_returns_rows_after_since_in_seq_order(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    body = pull(api)
    assert body == {
        "epoch": server_epoch(session),
        "changes": [
            {"table": "consent_record", "row": consented["consent_record"]},
            *({"table": table, "row": row} for table, row in three),
        ],
        "next": 4,
        "has_more": False,
        "reset": False,
    }
    assert [seq_of(session, t, r["id"]) for t, r in three] == [2, 3, 4]

    later = pull(api, since=2)
    assert [c["table"] for c in later["changes"]] == ["day_type", "water_entry"]
    assert (later["next"], later["has_more"]) == (4, False)

    done = pull(api, since=4)
    assert (done["changes"], done["next"], done["has_more"]) == ([], 4, False)


def test_pull_orders_by_seq_across_tables(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    """Una riga rinominata dopo prende un `server_seq` nuovo e passa in fondo."""
    renamed = consented["meal_slot"] | {"name": "Spuntino", "updated_at": T2}
    push(api, [("meal_slot", renamed)])
    body = pull(api, since=1)
    assert [c["table"] for c in body["changes"]] == ["day_type", "water_entry", "meal_slot"]
    assert body["changes"][-1]["row"] == renamed
    assert body["next"] == 5


def test_pull_pages_with_has_more_and_next(
    api: TestClient, consented: Rows, three: Changes
) -> None:
    first = pull(api, limit=2)
    assert [c["table"] for c in first["changes"]] == ["consent_record", "meal_slot"]
    assert (first["next"], first["has_more"]) == (2, True)

    second = pull(api, since=first["next"], limit=2)
    assert [c["table"] for c in second["changes"]] == ["day_type", "water_entry"]
    assert (second["next"], second["has_more"]) == (4, False)


def test_pull_with_exactly_limit_rows_left_has_no_more(
    api: TestClient, consented: Rows, three: Changes
) -> None:
    body = pull(api, limit=4)
    assert (len(body["changes"]), body["next"], body["has_more"]) == (4, 4, False)


def test_pull_skips_own_echo_but_advances_cursor(
    api: TestClient, consented: Rows, three: Changes
) -> None:
    """Tutte le righe vengono da DEVICE_A: il suo pull non ha cambi ma avanza il cursore."""
    body = pull(api, device=DEVICE_A)
    assert (body["changes"], body["next"], body["has_more"]) == ([], 4, False)

    page = pull(api, device=DEVICE_A, limit=2)
    assert (page["changes"], page["next"], page["has_more"]) == ([], 2, True)


def test_pull_drops_echoes_after_the_cut(api: TestClient, consented: Rows, three: Changes) -> None:
    """La pagina si taglia sulle righe lette, eco comprese: poi le eco escono."""
    push(api, [("weight_entry", consented["weight_entry"])], DEVICE_B)  # seq 5
    body = pull(api, since=2, device=DEVICE_B, limit=2)
    assert [c["table"] for c in body["changes"]] == ["day_type", "water_entry"]
    assert (body["next"], body["has_more"]) == (4, True)
    last = pull(api, since=4, device=DEVICE_B, limit=2)
    assert (last["changes"], last["next"], last["has_more"]) == ([], 5, False)


def test_pull_returns_only_the_users_rows(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    other = uuid.uuid4()
    session.execute(text("INSERT INTO app_user (id, sync_seq) VALUES (:id, 9)"), {"id": other})
    session.execute(
        text(
            "INSERT INTO meal_slot (id, user_id, name, position, updated_at, server_seq, "
            "origin_device) VALUES (:id, :user, 'Altro', 0, now(), 9, :device)"
        ),
        {"id": uuid.uuid4(), "user": other, "device": DEVICE_A},
    )
    body = pull(api)
    assert len(body["changes"]) == 4
    assert {c["row"]["user_id"] for c in body["changes"]} == {str(USER_ID)}


def test_pull_stops_at_the_last_committed_seq(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    """Il pull legge fino a `app_user.sync_seq`: una riga con un numero oltre è di un push
    non ancora committato quando il pull è cominciato, e arriva al giro dopo."""
    session.execute(
        text("UPDATE water_entry SET server_seq = 9 WHERE id = :id"),
        {"id": consented["water_entry"]["id"]},
    )
    body = pull(api)
    assert [c["table"] for c in body["changes"]] == ["consent_record", "meal_slot", "day_type"]
    assert (body["next"], body["has_more"]) == (3, False)


def test_pull_food_includes_nutrients_and_serving_g(api: TestClient, consented: Rows) -> None:
    food = consented["food"] | {
        "nutrients": [
            {"code": "protein_g", "amount_per_100": 23.5, "provenance": "label", "confidence": 1.0},
            {"code": "fat_g", "amount_per_100": 1.5, "provenance": "label", "confidence": 0.9},
        ]
    }
    recipe_food = consented["recipe_food"]
    push(api, [("food", food), ("food", recipe_food), ("recipe", consented["recipe"])])
    changes = pull(api, since=1)["changes"]
    assert [c["table"] for c in changes] == ["food", "food", "recipe"]
    pulled_food, pulled_recipe_food = changes[0]["row"], changes[1]["row"]
    assert pulled_food == food | {"nutrients": sorted(food["nutrients"], key=lambda n: n["code"])}
    assert pulled_food["serving_g"] == 170.0
    assert "serving_size" not in pulled_food
    assert pulled_recipe_food == recipe_food
    assert "nutrients" not in pulled_recipe_food
    assert changes[2]["row"] == consented["recipe"]


def test_pull_returns_tombstones(api: TestClient, consented: Rows, three: Changes) -> None:
    gone = consented["meal_slot"] | {"deleted_at": T2, "updated_at": T2}
    push(api, [("meal_slot", gone)])
    assert pull(api, since=4)["changes"] == [{"table": "meal_slot", "row": gone}]


def test_pull_user_setting_and_recipe_rows(api: TestClient, consented: Rows) -> None:
    push(api, [("user_setting", consented["user_setting"])])
    assert pull(api, since=1)["changes"] == [
        {"table": "user_setting", "row": consented["user_setting"]}
    ]


# --- Accesso e parametri ------------------------------------------------------------------


def test_pull_without_token_is_401(client: TestClient) -> None:
    response = client.get(PULL, params={"since": 0, "device_id": str(DEVICE_A)})
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_pull_without_active_consent_is_403(api: TestClient, session: Session, rows: Rows) -> None:
    response = pull_response(api)
    assert response.status_code == 403
    assert response.json() == {"detail": "Consenso mancante", "changes": []}

    revoked = rows["consent_record"] | {"revoked_at": T2, "updated_at": T2}
    push(api, [("consent_record", revoked)])
    assert pull_response(api).status_code == 403


def test_pull_without_active_consent_sends_only_the_users_consent_rows(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    """La revoca fatta su un telefono deve arrivare agli altri, ma senza consenso non esce
    nient'altro: né righe di dati, né il cursore o l'epoch, né consensi di altri utenti."""
    food = consented["food"] | {
        "nutrients": [
            {"code": "fat_g", "amount_per_100": 1.5, "provenance": "label", "confidence": 1.0}
        ]
    }
    push(api, [("food", food), ("user_setting", consented["user_setting"])])
    other = uuid.uuid4()
    session.execute(text("INSERT INTO app_user (id, sync_seq) VALUES (:id, 9)"), {"id": other})
    session.execute(
        text(
            "INSERT INTO consent_record (id, user_id, purpose, policy_version, age_confirmed, "
            "granted_at, revoked_at, created_at, updated_at, server_seq, origin_device) VALUES "
            "(:id, :user, 'health_data', 'x', true, now(), now(), now(), now(), 9, :device)"
        ),
        {"id": uuid.uuid4(), "user": other, "device": DEVICE_A},
    )
    second = consented["consent_record"] | {"id": str(uuid.uuid4())}
    push(api, [("consent_record", second)], DEVICE_B)
    revoked = [
        row | {"revoked_at": T2, "updated_at": T2} for row in (consented["consent_record"], second)
    ]
    push(api, [("consent_record", row) for row in revoked])

    response = pull_response(api)
    assert response.status_code == 403
    assert response.json() == {
        "detail": "Consenso mancante",
        "changes": [{"table": "consent_record", "row": row} for row in revoked],
    }


@pytest.mark.parametrize("params", [{"since": 99}, {"limit": 1}, {"epoch": str(uuid.uuid4())}])
def test_consent_rows_of_a_refused_pull_ignore_cursor_and_echo(
    api: TestClient, consented: Rows, params: Query
) -> None:
    """Le righe di consenso arrivano tutte: il cursore del telefono può essere già oltre (il
    server è stato ripristinato), e una revoca con l'orologio indietro tiene come origine il
    dispositivo che aveva dato il consenso, cioè proprio quello che deve riceverla."""
    late = consented["consent_record"] | {"revoked_at": T0, "updated_at": T0}
    second = consented["consent_record"] | {"id": str(uuid.uuid4()), "revoked_at": T2}
    push(api, [("consent_record", late), ("consent_record", second)], DEVICE_B)
    response = pull_response(api, **({"device": DEVICE_A} | params))  # type: ignore[arg-type]
    assert response.status_code == 403
    changes = response.json()["changes"]
    assert [(c["row"]["id"], c["row"]["revoked_at"]) for c in changes] == [
        (late["id"], T0),
        (second["id"], T2),
    ]


def test_pull_after_account_deletion_is_410(
    api: TestClient, session: Session, consented: Rows
) -> None:
    session.add(AccountDeletion(user_id=USER_ID, deleted_at=datetime.now(UTC)))
    session.flush()
    response = pull_response(api)
    assert (response.status_code, response.json()["detail"]) == (410, "Account eliminato")


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 501},
        {"since": -1},
        {"since": "abc"},
        {"device_id": "not-a-uuid"},
        {"epoch": "not-a-uuid"},
        {"epoch": "0190a3c4-0000-7000-8000"},
    ],
)
def test_pull_rejects_invalid_parameters(api: TestClient, consented: Rows, params: Query) -> None:
    query: Query = {"since": 0, "device_id": str(DEVICE_B), **params}
    assert api.get(PULL, params=query).status_code == 422


@pytest.mark.parametrize("missing", ["since", "device_id"])
def test_pull_requires_since_and_device(api: TestClient, consented: Rows, missing: str) -> None:
    query: Query = {"since": 0, "device_id": str(DEVICE_B)}
    del query[missing]
    assert api.get(PULL, params=query).status_code == 422


def test_pull_limit_defaults_to_500(api: TestClient, session: Session, consented: Rows) -> None:
    session.execute(
        text("UPDATE app_user SET sync_seq = 601 WHERE id = :id"),
        {"id": USER_ID},
    )
    session.execute(
        text(
            "INSERT INTO water_entry (id, user_id, date, ml, created_at, updated_at, server_seq, "
            "origin_device) SELECT gen_random_uuid(), :user, DATE '2026-12-05', 250, now(), "
            "now(), s, :device FROM generate_series(2, 601) AS s"
        ),
        {"user": USER_ID, "device": DEVICE_A},
    )
    body = pull(api)
    assert (len(body["changes"]), body["next"], body["has_more"]) == (500, 500, True)
    assert len(pull(api, limit=500)["changes"]) == 500


# --- Ripartenza ---------------------------------------------------------------------------


def set_purged_seq(session: Session, seq: int) -> None:
    # purged_at now: the pull does not purge again within the hour.
    session.execute(
        text("UPDATE app_user SET purged_seq = :seq, purged_at = now() WHERE id = :id"),
        {"seq": seq, "id": USER_ID},
    )


def test_pull_reset_when_since_is_below_purged_seq(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    set_purged_seq(session, 3)
    body = pull(api, since=2)
    assert body == {
        "epoch": server_epoch(session),
        "changes": [],
        "next": 0,
        "has_more": False,
        "reset": True,
    }
    assert pull(api, since=1)["reset"] is True
    # since 0 is already a full download; since == purged_seq saw the purged tombstone.
    assert pull(api, since=0)["reset"] is False
    assert len(pull(api, since=0)["changes"]) == 4
    assert pull(api, since=3)["reset"] is False


def test_pull_reset_when_epoch_differs(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    body = pull(api, since=4, epoch=str(uuid.uuid4()))
    assert body == {
        "epoch": server_epoch(session),
        "changes": [],
        "next": 0,
        "has_more": False,
        "reset": True,
    }
    # An empty epoch is the first pull; the server's own epoch is a normal pull.
    assert pull(api, since=0, epoch="")["reset"] is False
    assert pull(api, since=2, epoch=server_epoch(session))["reset"] is False
    assert pull(api, since=2, epoch=server_epoch(session).upper())["reset"] is False
    assert pull(api, since=0, epoch=str(uuid.uuid4()))["reset"] is True


# --- Pulizia dei tombstone ----------------------------------------------------------------


def make_old_tombstone(session: Session, table: str, row_id: str) -> None:
    session.execute(
        text(
            f"UPDATE {table} SET deleted_at = now() - interval '40 days', "
            "updated_at = now() - interval '40 days', "
            "received_at = now() - interval '31 days' WHERE id = :id"
        ),
        {"id": row_id},
    )


def purge_due(session: Session) -> None:
    """La transazione del test ha un solo `now()`: il push del consenso ha appena pulito."""
    session.execute(text("UPDATE app_user SET purged_at = NULL WHERE id = :id"), {"id": USER_ID})


def exists(session: Session, table: str, row_id: str) -> bool:
    return bool(
        session.scalar(
            text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE id = :id)"), {"id": row_id}
        )
    )


def test_pull_purges_old_tombstones_at_most_once_an_hour(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    slot = consented["meal_slot"]["id"]
    make_old_tombstone(session, "meal_slot", slot)
    purge_due(session)
    body = pull(api, since=1)
    assert not exists(session, "meal_slot", slot)
    assert (
        session.scalar(text("SELECT purged_seq FROM app_user WHERE id = :id"), {"id": USER_ID}) == 2
    )
    # The purge runs before the reset check: since 1 is now below purged_seq.
    assert body["reset"] is True

    water = consented["water_entry"]["id"]
    make_old_tombstone(session, "water_entry", water)
    pull(api, since=4)
    assert exists(session, "water_entry", water)

    session.execute(
        text("UPDATE app_user SET purged_at = now() - interval '61 minutes' WHERE id = :id"),
        {"id": USER_ID},
    )
    pull(api, since=4)
    assert not exists(session, "water_entry", water)


def test_push_purges_old_tombstones(
    api: TestClient, session: Session, consented: Rows, three: Changes
) -> None:
    slot = consented["meal_slot"]["id"]
    make_old_tombstone(session, "meal_slot", slot)
    purge_due(session)
    push(api, [("weight_entry", consented["weight_entry"])])
    assert not exists(session, "meal_slot", slot)
    assert (
        session.scalar(text("SELECT purged_seq FROM app_user WHERE id = :id"), {"id": USER_ID}) == 2
    )


SECRET = "pane-integrale-segreto"


def test_a_failing_purge_never_blocks_sync(
    api: TestClient,
    session: Session,
    consented: Rows,
    monkeypatch: pytest.MonkeyPatch,
    logs: LogCollector,
) -> None:
    """Un errore della pulizia annulla solo la pulizia: push e pull vanno avanti, e il log
    dice solo il tipo dell'errore, senza id né valori."""

    def broken(db: Session, user_id: uuid.UUID, *_args: Any) -> int:
        db.execute(text("SELECT 1 / 0 WHERE CAST(:food AS text) IS NOT NULL"), {"food": SECRET})
        return 0

    monkeypatch.setattr(sync_purge, "_purge_claimed", broken)

    purge_due(session)
    push(api, [("meal_slot", consented["meal_slot"])])
    assert exists(session, "meal_slot", consented["meal_slot"]["id"])
    # The failed purge left `purged_at` as it was: every request tries again.
    assert [c["row"]["id"] for c in pull(api, since=1, device=DEVICE_A)["changes"]] == []
    assert pull(api, since=0)["changes"][-1]["row"]["id"] == consented["meal_slot"]["id"]

    failures = [m for m in logs.messages("tara_api.sync") if "Pulizia" in m]
    assert failures == ["Pulizia dei tombstone non riuscita: DataError"] * 3
    text_logged = logs.text()
    for secret in (SECRET, str(USER_ID), consented["meal_slot"]["id"], "division"):
        assert secret not in text_logged


# --- Ruolo dell'API -----------------------------------------------------------------------


@pytest.fixture
def committed_user(engine: Engine) -> Iterator[uuid.UUID]:
    user_id = uuid.uuid4()
    yield user_id
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM account_deletion WHERE user_id = :id"), {"id": user_id})
        conn.execute(text("DELETE FROM app_user WHERE id = :id"), {"id": user_id})


def test_pull_works_as_tara_api(
    api_engine: Engine, committed_user: uuid.UUID, engine: Engine
) -> None:
    """R13: push, pulizia e pull con il ruolo dell'API, sotto le policy."""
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
    nutrients = [{"code": "fat_g", "amount_per_100": 1.5, "provenance": "label", "confidence": 1.0}]
    food = rows["food"] | {"nutrients": nutrients}

    def api_session() -> Iterator[Session]:
        with Session(api_engine) as db:
            yield db

    app.dependency_overrides[get_session] = api_session
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(
        id=committed_user, email=None
    )
    try:
        api = TestClient(app)
        push(api, [("consent_record", rows["consent_record"])])  # seq 1
        push(api, [("meal_slot", rows["meal_slot"]), ("food", food)])  # seq 2, 3
        body = pull(api)
        assert [c["table"] for c in body["changes"]] == ["consent_record", "meal_slot", "food"]
        assert body["changes"][2]["row"] == food
        assert (body["next"], body["has_more"], body["reset"]) == (3, False, False)

        gone = food | {"deleted_at": T2, "updated_at": T2}
        push(api, [("food", gone)])  # seq 4
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE food SET received_at = now() - interval '31 days' WHERE id = :id"),
                {"id": food["id"]},
            )
            conn.execute(
                text("UPDATE app_user SET purged_at = NULL WHERE id = :id"),
                {"id": committed_user},
            )
        body = pull(api, since=3)
        assert body["reset"] is True
        assert pull(api, since=4)["reset"] is False
        revoked = rows["consent_record"] | {"revoked_at": T2, "updated_at": T2}
        push(api, [("consent_record", revoked)])  # seq 5
        refused = pull_response(api, since=4)
        assert refused.status_code == 403
        assert refused.json()["changes"] == [{"table": "consent_record", "row": revoked}]
        with engine.connect() as conn:
            assert (
                conn.scalar(text("SELECT count(*) FROM food WHERE id = :id"), {"id": food["id"]})
                == 0
            )
            assert (
                conn.scalar(
                    text("SELECT count(*) FROM nutrient_value WHERE food_id = :id"),
                    {"id": food["id"]},
                )
                == 0
            )
            assert (
                conn.scalar(
                    text("SELECT purged_seq FROM app_user WHERE id = :id"), {"id": committed_user}
                )
                == 4
            )
    finally:
        app.dependency_overrides.clear()
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM app_user WHERE id = :u"), {"u": committed_user})
            conn.execute(text("DELETE FROM food WHERE id = :id"), {"id": generic})


def test_pull_resets_when_a_purge_lands_during_its_reads(
    api: TestClient,
    session: Session,
    consented: Rows,
    three: Changes,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Una pulizia committata da un'altra transazione fra la lettura di `purged_seq` e le
    righe toglie un tombstone che il pull salterebbe: la risposta è `reset`."""
    gone = consented["day_type"] | {"deleted_at": T2, "updated_at": T2}
    push(api, [("day_type", gone)])  # seq 5
    real_read = sync_store._read_table

    def read_then_purge(db: Session, name: str, *args: Any) -> Any:
        if name == "meal_slot":
            # What a concurrent purge commits; under READ COMMITTED later reads see it.
            db.execute(text("DELETE FROM day_type WHERE id = :id"), {"id": gone["id"]})
            db.execute(text("UPDATE app_user SET purged_seq = 5 WHERE id = :id"), {"id": USER_ID})
        return real_read(db, name, *args)

    monkeypatch.setattr(sync_store, "_read_table", read_then_purge)
    body = pull(api, since=4)
    assert (body["changes"], body["next"], body["has_more"], body["reset"]) == ([], 0, False, True)
