import pytest

from tara_api.config import Settings, to_sqlalchemy_url


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("postgresql://u:p@db:5432/tara", "postgresql+psycopg://u:p@db:5432/tara"),
        ("postgres://u:p@db:5432/tara", "postgresql+psycopg://u:p@db:5432/tara"),
        ("postgresql+psycopg://u:p@db/tara", "postgresql+psycopg://u:p@db/tara"),
    ],
)
def test_database_urls_from_providers_use_the_psycopg_driver(url: str, expected: str) -> None:
    assert to_sqlalchemy_url(url) == expected


def test_settings_expose_the_sqlalchemy_url() -> None:
    settings = Settings(database_url="postgres://u:p@db:5432/tara")

    assert settings.sqlalchemy_database_url == "postgresql+psycopg://u:p@db:5432/tara"


VERIFY_FULL_URL = "postgresql://tara.ref:s3cr3t-pw@pooler:5432/postgres?sslmode=verify-full"
REQUIRE_URL = "postgresql://tara.ref:s3cr3t-pw@pooler:5432/postgres?sslmode=require"


def config_warnings(caplog: pytest.LogCaptureFixture) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name == "tara_api.config"]


def test_production_warns_without_verify_full(caplog: pytest.LogCaptureFixture) -> None:
    Settings(environment="production", database_url=REQUIRE_URL)

    (message,) = config_warnings(caplog)
    assert "sslmode=verify-full" in message
    assert "docs/processo.md" in message


def test_production_with_verify_full_does_not_warn(caplog: pytest.LogCaptureFixture) -> None:
    Settings(environment="production", database_url=VERIFY_FULL_URL)

    assert config_warnings(caplog) == []


def test_development_does_not_warn(caplog: pytest.LogCaptureFixture) -> None:
    Settings(environment="development", database_url=REQUIRE_URL)

    assert config_warnings(caplog) == []


def test_warning_does_not_contain_database_url(caplog: pytest.LogCaptureFixture) -> None:
    Settings(environment="production", database_url=REQUIRE_URL)

    text = caplog.text
    assert "s3cr3t-pw" not in text
    assert "pooler" not in text
