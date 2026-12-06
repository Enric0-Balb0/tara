"""Fixture comuni: database Postgres temporaneo, migrato con Alembic, isolato per test.

I test girano su un Postgres vero (lo stesso di `infra/docker-compose.yml`, o il service
container in CI): i vincoli dello schema sono il punto e un database finto non li verifica.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Iterator

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.orm import Session

from tara_api.db.session import get_session
from tara_api.main import app
from tests.database import API_PASSWORD, API_ROLE, alembic_config, temporary_database


@pytest.fixture(scope="session")
def engine() -> Iterator[Engine]:
    """Database della sessione di test, portato all'ultima migrazione."""
    with temporary_database() as url:
        command.upgrade(alembic_config(url), "head")
        db_engine = create_engine(url)
        yield db_engine
        db_engine.dispose()


@pytest.fixture(scope="session")
def api_engine(engine: Engine) -> Iterator[Engine]:
    """Lo stesso database visto dal ruolo dell'API, `tara_api`, soggetto alle policy.

    Il ruolo non vede i dati non committati di `engine`: chi lo usa committa i propri dati
    con `engine` e li cancella alla fine.
    """
    url = engine.url.set(username=API_ROLE, password=API_PASSWORD)
    db_engine = create_engine(url)
    yield db_engine
    db_engine.dispose()


def as_user(conn: Connection | Session, user_id: uuid.UUID) -> None:
    """Imposta `app.user_id` per la transazione in corso, come `get_user_session`."""
    conn.execute(text("SELECT set_config('app.user_id', :id, true)"), {"id": str(user_id)})


@pytest.fixture
def session(engine: Engine) -> Iterator[Session]:
    """Sessione dentro una transazione annullata alla fine del test.

    Gli errori di vincolo annullano solo il savepoint: il test può verificarli con
    `pytest.raises(IntegrityError)` senza sporcare gli altri test.
    """
    with engine.connect() as conn:
        outer = conn.begin()
        db_session = Session(bind=conn, join_transaction_mode="create_savepoint")
        try:
            yield db_session
        finally:
            db_session.close()
            outer.rollback()


@pytest.fixture
def client(session: Session) -> Iterator[TestClient]:
    """Client HTTP che usa la sessione del test: i dati scritti dal test sono visibili."""
    app.dependency_overrides[get_session] = lambda: session
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


class LogCollector(logging.Handler):
    def __init__(self) -> None:
        super().__init__(logging.DEBUG)
        self.records: list[logging.LogRecord] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)

    def messages(self, prefix: str = "") -> list[str]:
        return [r.getMessage() for r in self.records if r.name.startswith(prefix)]

    def text(self) -> str:
        """Tutto ciò che qualunque logger ha emesso, messaggio e traceback compresi."""
        formatter = logging.Formatter()
        return "\n".join(formatter.format(r) for r in self.records)


@pytest.fixture
def logs() -> Iterator[LogCollector]:
    """Cattura i record di TUTTI i logger: radice e `tara_api` (che non propaga)."""
    collector = LogCollector()
    targets = [logging.getLogger(), logging.getLogger("tara_api")]
    old_levels = [t.level for t in targets]
    for t in targets:
        t.addHandler(collector)
        t.setLevel(logging.DEBUG)
    try:
        yield collector
    finally:
        for t, level in zip(targets, old_levels, strict=True):
            t.removeHandler(collector)
            t.setLevel(level)
