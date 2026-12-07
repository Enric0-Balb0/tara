from __future__ import annotations

from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends, HTTPException, status
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session

from tara_api.auth import CurrentUser
from tara_api.config import get_settings
from tara_api.db.models import AccountDeletion

GONE_DETAIL = "Account eliminato"


@lru_cache
def get_engine() -> Engine:
    # pre_ping e recycle: i database gratuiti chiudono le connessioni inattive. Il pooler
    # di Supabase Free dà 15 connessioni per utente, divise con migrazioni e caricamenti.
    return create_engine(
        get_settings().sqlalchemy_database_url,
        # Mai i valori dei parametri negli errori: sono ciò che l'utente ha cercato o mangiato.
        hide_parameters=True,
        pool_pre_ping=True,
        pool_size=3,
        max_overflow=2,
        pool_timeout=10,
        pool_recycle=300,
        connect_args={"connect_timeout": 10},
    )


def get_session() -> Iterator[Session]:
    """Dipendenza FastAPI: una sessione per richiesta."""
    with Session(get_engine()) as session:
        yield session


def get_session_allowing_deleted_user(
    user: CurrentUser, session: Annotated[Session, Depends(get_session)]
) -> Iterator[Session]:
    """Dipendenza FastAPI: la sessione della richiesta con `app.user_id` impostato, cioè
    l'utente che le policy di `tara_api` usano per filtrare le righe personali.

    Il valore vale fino al commit (`set_config(..., true)` equivale a `SET LOCAL`): dopo
    un commit la sessione torna a vedere solo il catalogo condiviso. Ammette anche gli
    account cancellati: la usa solo `DELETE /v1/me`, che deve restare ripetibile.
    """
    session.execute(text("SELECT set_config('app.user_id', :id, true)"), {"id": str(user.id)})
    yield session


def get_user_session(
    user: CurrentUser, session: Annotated[Session, Depends(get_session_allowing_deleted_user)]
) -> Iterator[Session]:
    """Dipendenza FastAPI degli endpoint con dati personali: come
    `get_session_allowing_deleted_user`, ma 410 se l'account è stato cancellato. Il token
    resta valido fino alla scadenza, ma non può ricreare i dati personali (RNF-09b)."""
    if session.get(AccountDeletion, user.id) is not None:
        raise HTTPException(status.HTTP_410_GONE, GONE_DETAIL)
    yield session


UserSession = Annotated[Session, Depends(get_user_session)]
