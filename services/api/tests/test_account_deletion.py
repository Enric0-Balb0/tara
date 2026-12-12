"""Cancellazione dell'account (RNF-09b): dati personali, traccia per i backup, utente Auth.

Nessuna rete: l'Admin API di Supabase è un `MockTransport`.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable, Iterator
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from tara_api.auth import AuthenticatedUser, current_user
from tara_api.config import Settings, get_settings
from tara_api.db.models import AccountDeletion, AppUser, Food, FoodName, Nutrient, NutrientValue
from tara_api.enums import FoodSource, Language, NameOrigin, Provenance
from tara_api.main import app
from tara_api.supabase_admin import get_admin_client
from tests.conftest import LogCollector
from tests.sync_rows import SYNCED

USER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000d1")
OTHER_ID = uuid.UUID("0190a6e2-7c1e-7b3a-9f00-0000000000d2")
SECRET = "sb_secret_test-key-123"
BASE_URL = "https://ref.supabase.co"
NOT_CONFIGURED = "Cancellazione non configurata"

Responder = Callable[[httpx2.Request], httpx2.Response]


class AdminStub:
    def __init__(self) -> None:
        self.requests: list[httpx2.Request] = []
        self.respond: Responder = lambda _r: httpx2.Response(200, json={})

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        return self.respond(request)


@pytest.fixture
def admin() -> AdminStub:
    return AdminStub()


@pytest.fixture
def api(client: TestClient, admin: AdminStub) -> Iterator[TestClient]:
    """`client` ha già l'override della sessione: qui si aggiungono utente, Admin API e
    configurazione completa."""
    http = httpx2.Client(transport=httpx2.MockTransport(admin.handle))
    settings = Settings(supabase_url=BASE_URL, supabase_secret_key=SECRET)
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(id=USER_ID, email=None)
    app.dependency_overrides[get_admin_client] = lambda: http
    app.dependency_overrides[get_settings] = lambda: settings
    yield client
    http.close()


def seed(session: Session) -> None:
    session.add_all([AppUser(id=USER_ID), AppUser(id=OTHER_ID)])
    session.flush()
    foods = [
        Food(user_id=USER_ID, name="Mio", source=FoodSource.MANUAL, **SYNCED),
        Food(user_id=OTHER_ID, name="Altrui", source=FoodSource.MANUAL, **SYNCED),
        Food(user_id=None, name="Generico", source=FoodSource.CIQUAL, source_code="1"),
    ]
    session.add_all(foods)
    session.flush()
    nutrient = session.scalars(select(Nutrient).limit(1)).one()
    for food in foods:
        session.add(
            FoodName(food_id=food.id, lang=Language.IT, name="nome", origin=NameOrigin.USER)
        )
        session.add(
            NutrientValue(
                food_id=food.id,
                nutrient_code=nutrient.code,
                amount_per_100=1,
                provenance=Provenance.LABEL,
                confidence=1.0,
            )
        )
    session.flush()


def count(session: Session, model: Any, *criteria: Any) -> int:
    return session.scalar(select(func.count()).select_from(model).where(*criteria)) or 0


def test_delete_me_removes_every_personal_row(api: TestClient, session: Session) -> None:
    seed(session)

    assert api.delete("/v1/me").status_code == 204

    assert count(session, AppUser, AppUser.id == USER_ID) == 0
    assert count(session, Food, Food.user_id == USER_ID) == 0
    assert count(session, AppUser, AppUser.id == OTHER_ID) == 1
    assert count(session, Food, Food.user_id == OTHER_ID) == 1
    assert count(session, Food, Food.user_id.is_(None)) == 1
    personal = select(Food.id).where(Food.user_id == USER_ID)
    assert count(session, FoodName, FoodName.food_id.in_(personal)) == 0
    assert count(session, NutrientValue, NutrientValue.food_id.in_(personal)) == 0
    assert count(session, FoodName) == 2
    assert count(session, NutrientValue) == 2


def test_delete_me_calls_admin_api_once(
    api: TestClient, session: Session, admin: AdminStub
) -> None:
    seed(session)

    api.delete("/v1/me")

    (request,) = admin.requests
    assert request.method == "DELETE"
    assert str(request.url) == f"{BASE_URL}/auth/v1/admin/users/{USER_ID}"
    assert request.headers["apikey"] == SECRET
    assert request.headers["authorization"] == f"Bearer {SECRET}"


def test_delete_me_is_idempotent(api: TestClient, session: Session, admin: AdminStub) -> None:
    seed(session)
    api.delete("/v1/me")
    admin.respond = lambda _r: httpx2.Response(404, json={})

    assert api.delete("/v1/me").status_code == 204


def test_delete_me_without_key_returns_503_and_deletes_nothing(
    api: TestClient, session: Session, admin: AdminStub
) -> None:
    seed(session)
    for settings in (
        Settings(supabase_url=BASE_URL),
        Settings(supabase_secret_key=SECRET),
    ):
        app.dependency_overrides[get_settings] = lambda s=settings: s

        response = api.delete("/v1/me")

        assert response.status_code == 503
        assert response.json() == {"detail": NOT_CONFIGURED}
    assert count(session, AppUser, AppUser.id == USER_ID) == 1
    assert count(session, Food, Food.user_id == USER_ID) == 1
    assert count(session, AccountDeletion) == 0
    assert admin.requests == []


def test_delete_me_requires_auth() -> None:
    app.dependency_overrides.clear()

    assert TestClient(app).delete("/v1/me").status_code == 401


def test_account_deletion_is_recorded(api: TestClient, session: Session) -> None:
    seed(session)

    api.delete("/v1/me")
    api.delete("/v1/me")

    (row,) = session.scalars(select(AccountDeletion)).all()
    assert row.user_id == USER_ID
    assert row.deleted_at is not None


def test_admin_api_failure_returns_503_after_data_removed(
    api: TestClient, session: Session, admin: AdminStub
) -> None:
    seed(session)
    admin.respond = lambda _r: httpx2.Response(500, text="boom")

    response = api.delete("/v1/me")

    assert response.status_code == 503
    assert response.json() == {"detail": "Account non eliminato del tutto, riprova"}
    assert count(session, AppUser, AppUser.id == USER_ID) == 0
    assert count(session, AccountDeletion, AccountDeletion.user_id == USER_ID) == 1

    admin.respond = lambda _r: httpx2.Response(200, json={})
    assert api.delete("/v1/me").status_code == 204
    assert len(admin.requests) == 2


def test_admin_api_network_error_returns_503(api: TestClient, admin: AdminStub) -> None:
    def fail(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectTimeout("timeout", request=request)

    admin.respond = fail

    assert api.delete("/v1/me").status_code == 503


def test_logs_hold_no_personal_data(
    api: TestClient, session: Session, admin: AdminStub, logs: LogCollector
) -> None:
    seed(session)
    admin.respond = lambda _r: httpx2.Response(500, text=f"secret body {USER_ID}")

    api.delete("/v1/me")

    text_logs = logs.text()
    assert str(USER_ID) not in text_logs
    assert SECRET not in text_logs
    assert "secret body" not in text_logs


def test_account_deletion_table_has_row_level_security(session: Session) -> None:
    enabled = session.scalar(
        text("SELECT relrowsecurity FROM pg_class WHERE oid = 'account_deletion'::regclass")
    )

    assert enabled is True


def test_delete_me_without_app_user_row_returns_204_and_records(
    api: TestClient, session: Session, admin: AdminStub
) -> None:
    assert api.delete("/v1/me").status_code == 204

    assert count(session, AccountDeletion, AccountDeletion.user_id == USER_ID) == 1
    assert len(admin.requests) == 1


def test_deleted_account_cannot_recreate_its_row(api: TestClient, session: Session) -> None:
    seed(session)
    api.delete("/v1/me")

    response = api.get("/v1/me")

    assert response.status_code == 410
    assert response.json() == {"detail": "Account eliminato"}
    assert count(session, AppUser, AppUser.id == USER_ID) == 0


def test_delete_me_still_completes_for_a_deleted_account(
    api: TestClient, session: Session, admin: AdminStub
) -> None:
    seed(session)
    admin.respond = lambda _r: httpx2.Response(500)
    api.delete("/v1/me")
    admin.respond = lambda _r: httpx2.Response(200, json={})

    assert api.delete("/v1/me").status_code == 204
    assert len(admin.requests) == 2


def test_invalid_admin_url_returns_503_without_logging_it(
    api: TestClient, logs: LogCollector
) -> None:
    app.dependency_overrides[get_settings] = lambda: Settings(
        supabase_url="https://ref.supabase.co:abc", supabase_secret_key=SECRET
    )

    assert api.delete("/v1/me").status_code == 503
    assert "ref.supabase.co" not in logs.text()
