import logging
import re

import pytest
from fastapi.testclient import TestClient

from tara_api.main import app

client = TestClient(app)


@pytest.fixture
def log(caplog: pytest.LogCaptureFixture) -> pytest.LogCaptureFixture:
    caplog.set_level(logging.INFO, logger="tara_api.request")
    return caplog


def request_lines(log: pytest.LogCaptureFixture) -> list[str]:
    return [r.getMessage() for r in log.records if r.name == "tara_api.request"]


def test_log_uses_route_template_without_barcode_or_query(log: pytest.LogCaptureFixture) -> None:
    client.get("/v1/products/8001234567890?x=1")

    (line,) = request_lines(log)
    assert "route=/v1/products/{barcode}" in line
    assert "method=GET" in line
    assert "status=401" in line
    assert re.search(r"duration_ms=\d+", line)
    assert "8001234567890" not in line
    assert "x=1" not in line


def test_log_has_no_authorization_or_ip(log: pytest.LogCaptureFixture) -> None:
    client.get("/v1/products/8001234567890", headers={"Authorization": "Bearer secret-token-123"})

    text = "\n".join(request_lines(log)) + log.text
    assert "secret-token-123" not in text
    assert "testclient" not in text
    assert "127.0.0.1" not in text


def test_unknown_route_logs_without_raw_path(log: pytest.LogCaptureFixture) -> None:
    client.get("/segreto/mario.rossi?q=pollo")

    (line,) = request_lines(log)
    assert "route=<non trovato>" in line
    assert "status=404" in line
    assert "mario.rossi" not in line
    assert "pollo" not in line


def test_response_has_request_id_and_ignores_incoming_one(log: pytest.LogCaptureFixture) -> None:
    response = client.get("/health", headers={"X-Request-ID": "mario.rossi@example.com"})

    request_id = response.headers["X-Request-ID"]
    assert re.fullmatch(r"[0-9a-f]{32}", request_id)
    (line,) = request_lines(log)
    assert f"request_id={request_id}" in line
    assert "mario.rossi" not in line
