import logging
from functools import lru_cache
from urllib.parse import parse_qs, urlsplit

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)


def to_sqlalchemy_url(url: str) -> str:
    """Adatta l'URL di un provider Postgres al driver psycopg 3 usato da SQLAlchemy.

    Gli hosting forniscono `postgresql://` o `postgres://`; SQLAlchemy li assocerebbe
    a psycopg2, che non è installato.
    """
    for scheme in ("postgresql://", "postgres://"):
        if url.startswith(scheme):
            return "postgresql+psycopg://" + url.removeprefix(scheme)
    return url


class Settings(BaseSettings):
    """Configurazione letta da variabili d'ambiente con prefisso TARA_ o da .env."""

    model_config = SettingsConfigDict(env_prefix="TARA_", env_file=".env", extra="ignore")

    environment: str = "development"
    release: str = "dev"
    """Commit dell'immagine in esecuzione: il CD lo passa come build arg."""
    database_url: str = "postgresql://tara:tara@localhost:55432/tara"
    off_user_agent: str = "Tara/0.1 (+https://github.com/Enric0-Balb0/tara)"
    off_base_url: str = "https://world.openfoodfacts.org"
    """Host di Open Food Facts: cambia per lo staging (`.net`) o un mirror."""
    supabase_url: str | None = None
    """Indirizzo del progetto Supabase (`https://<ref>.supabase.co`), non un segreto: da qui
    l'API ricava la JWKS pubblica e l'emittente dei token. Senza, gli endpoint autenticati
    rispondono 503."""
    supabase_secret_key: SecretStr | None = None
    """Chiave segreta di Supabase (`sb_secret_...`) per l'Admin API, che cancella l'utente
    insieme ai suoi dati (RNF-09b). Solo nelle variabili del servizio: senza, `DELETE /v1/me`
    risponde 503 e non cancella niente."""

    @model_validator(mode="after")
    def _warn_without_certificate_check(self) -> "Settings":
        """Avviso, non errore, finché il segreto di produzione non passa a `verify-full`.

        Il testo non cita l'URL: contiene la password.
        """
        if self.environment == "production":
            modes = parse_qs(urlsplit(self.database_url).query).get("sslmode", [])
            if "verify-full" not in modes:
                logger.warning(
                    "Connessione al database senza verifica del certificato "
                    "(sslmode=verify-full): vedi docs/processo.md"
                )
        return self

    @property
    def sqlalchemy_database_url(self) -> str:
        return to_sqlalchemy_url(self.database_url)


@lru_cache
def get_settings() -> Settings:
    return Settings()
