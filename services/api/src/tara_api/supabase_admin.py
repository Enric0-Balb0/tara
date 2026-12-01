"""Admin API di Supabase Auth: l'unica cosa che l'API le chiede è cancellare un utente
(RNF-09b). La chiave segreta vive solo nelle variabili del servizio e non viene mai
registrata nei log, come l'id dell'utente e il corpo delle risposte (RNF-16).
"""

from __future__ import annotations

import logging
import uuid
from functools import lru_cache
from typing import Final

import httpx2

logger = logging.getLogger(__name__)

ADMIN_TIMEOUT = httpx2.Timeout(5.0)
NOT_FOUND: Final = 404


class AuthUserDeletionError(Exception):
    """L'Admin API non ha cancellato l'utente: timeout, rete o risposta d'errore."""


@lru_cache
def _client() -> httpx2.Client:
    return httpx2.Client(timeout=ADMIN_TIMEOUT, follow_redirects=False)


def get_admin_client() -> httpx2.Client:
    """Dipendenza FastAPI: il client verso Supabase. I test la sostituiscono con un
    `MockTransport`."""
    return _client()


def delete_auth_user(
    client: httpx2.Client, base_url: str, secret_key: str, user_id: uuid.UUID
) -> None:
    """Cancella l'utente da Supabase Auth. Un 404 vale come già cancellato: così il
    secondo tentativo dopo un errore a metà arriva in fondo."""
    url = f"{base_url.rstrip('/')}/auth/v1/admin/users/{user_id}"
    headers = {"apikey": secret_key, "Authorization": f"Bearer {secret_key}"}
    try:
        response = client.delete(url, headers=headers)
    except (httpx2.HTTPError, httpx2.InvalidURL) as exc:
        logger.warning("Admin API di Supabase non raggiungibile: %s", type(exc).__name__)
        raise AuthUserDeletionError from None
    if response.status_code == NOT_FOUND or response.is_success:
        return
    logger.warning("Admin API di Supabase ha risposto %s", response.status_code)
    raise AuthUserDeletionError
