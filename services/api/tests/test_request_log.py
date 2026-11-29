import logging
import re
from collections.abc import Iterator
from pathlib import Path

import pytest
import uvicorn.config
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from tara_api.config import get_settings
from tara_api.db.session import get_engine
from tara_api.main import app
from tests.conftest import LogCollector

client = TestClient(app)
DOCKERFILE = Path(__file__).parents[1] / "Dockerfile"


def request_lines(logs: LogCollector) -> list[str]:
    return [
        r.getMessage()
        for r in logs.records
        if r.name == "tara_api.request" and r.levelno == logging.INFO
    ]


def test_log_uses_route_template_without_barcode_or_query(logs: LogCollector) -> None:
    client.get("/v1/products/8001234567890?x=1")

    (line,) = request_lines(logs)
    assert "route=/v1/products/{barcode}" in line
    assert "method=GET" in line
    assert "status=401" in line
    assert re.search(r"duration_ms=\d+", line)
    assert "8001234567890" not in logs.text()
    assert "x=1" not in logs.text()


def test_log_has_no_authorization_or_ip(logs: LogCollector) -> None:
    client.get("/v1/products/8001234567890", headers={"Authorization": "Bearer secret-token-123"})

    text = logs.text()
    assert "secret-token-123" not in text
    assert "testclient" not in text
    assert "127.0.0.1" not in text
    assert "8001234567890" not in text


def test_unknown_route_logs_without_raw_path(logs: LogCollector) -> None:
    client.get("/segreto/mario.rossi?q=pollo")

    (line,) = request_lines(logs)
    assert "route=<non trovato>" in line
    assert "status=404" in line
    assert "mario.rossi" not in logs.text()
    assert "pollo" not in logs.text()


def test_response_has_request_id_and_ignores_incoming_one(logs: LogCollector) -> None:
    response = client.get("/health", headers={"X-Request-ID": "mario.rossi@example.com"})

    request_id = response.headers["X-Request-ID"]
    assert re.fullmatch(r"[0-9a-f]{32}", request_id)
    (line,) = request_lines(logs)
    assert f"request_id={request_id}" in line
    assert "mario.rossi" not in logs.text()


def boom() -> None:
    raise OperationalError(
        "SELECT * FROM food WHERE name = %(q)s", {"q": "petto di pollo"}, OSError("down")
    )


@pytest.fixture
def failing_route() -> Iterator[None]:
    app.add_api_route("/__boom/{item}", boom)
    try:
        yield
    finally:
        app.router.routes.pop()


@pytest.mark.usefixtures("failing_route")
def test_unhandled_error_is_a_500_with_request_id_and_no_details(logs: LogCollector) -> None:
    failing = TestClient(app, raise_server_exceptions=False)

    response = failing.get("/__boom/petto di pollo")

    assert response.status_code == 500
    assert response.json() == {"detail": "Errore interno"}
    request_id = response.headers["X-Request-ID"]
    text = logs.text()
    assert "petto di pollo" not in text
    assert "Traceback" not in text
    (line,) = request_lines(logs)
    assert "status=500" in line and "route=/__boom/{item}" in line
    assert f"request_id={request_id}" in line
    errors = [r for r in logs.records if r.levelno == logging.ERROR]
    assert len(errors) == 1
    message = errors[0].getMessage()
    assert "OperationalError" in message and request_id in message


def test_engine_hides_sql_parameters() -> None:
    assert get_engine().hide_parameters is True


@pytest.fixture
def restore_uvicorn_logging() -> Iterator[None]:
    names = ("uvicorn", "uvicorn.error", "uvicorn.access")
    saved = [
        (lg, lg.handlers[:], lg.level, lg.propagate, lg.disabled)
        for lg in map(logging.getLogger, names)
    ]
    try:
        yield
    finally:
        for lg, handlers, level, propagate, disabled in saved:
            lg.handlers[:] = handlers
            lg.setLevel(level)
            lg.propagate = propagate
            lg.disabled = disabled


@pytest.mark.usefixtures("restore_uvicorn_logging")
def test_production_logging_reaches_stderr_without_third_party_noise() -> None:
    """Dopo la configurazione di uvicorn, senza altri aiuti, le righe di richiesta escono."""
    uvicorn.config.Config(app=app, access_log=False).configure_logging()
    captured = LogCollector()
    app_logger = logging.getLogger("tara_api")
    app_logger.addHandler(captured)
    try:
        client.get("/health")
    finally:
        app_logger.removeHandler(captured)
    assert any("route=/health" in m for m in captured.messages("tara_api.request"))

    assert logging.getLogger("tara_api.request").isEnabledFor(logging.INFO)
    for noisy in ("httpx", "httpx2", "httpcore"):
        assert not logging.getLogger(noisy).isEnabledFor(logging.INFO)
    assert logging.getLogger().level == logging.WARNING
    assert logging.getLogger("tara_api").propagate is False


def test_startup_warns_once_without_verify_full(
    monkeypatch: pytest.MonkeyPatch, logs: LogCollector
) -> None:
    monkeypatch.setenv("TARA_ENVIRONMENT", "production")
    monkeypatch.setenv("TARA_DATABASE_URL", "postgresql://u:pw@h:5432/d?sslmode=require")
    get_settings.cache_clear()
    try:
        with TestClient(app):
            pass
        assert len([m for m in logs.messages("tara_api.config") if "verify-full" in m]) == 1
        assert "pw@" not in logs.text()
    finally:
        get_settings.cache_clear()


def test_dockerfile_disables_access_log_and_keeps_proxy_headers() -> None:
    lines = DOCKERFILE.read_text(encoding="utf-8").splitlines()
    cmd = next(line for line in lines if line.startswith("CMD"))
    assert "--no-access-log" in cmd
    assert "--proxy-headers" in cmd
