"""L'utente autenticato (RNF-04): primo endpoint che richiede un token."""

from __future__ import annotations

import uuid
from typing import Annotated

import httpx2
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel
from sqlalchemy import delete, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from tara_api.auth import AuthenticatedUser, CurrentUser
from tara_api.config import Settings, get_settings
from tara_api.db.models import AccountDeletion, AppUser
from tara_api.db.session import get_session
from tara_api.supabase_admin import AuthUserDeletionError, delete_auth_user, get_admin_client

router = APIRouter(prefix="/v1", tags=["utente"])


class Me(BaseModel):
    id: uuid.UUID
    email: str | None


GONE_DETAIL = "Account eliminato"


def active_user(
    user: CurrentUser, session: Annotated[Session, Depends(get_session)]
) -> AuthenticatedUser:
    """L'utente del token, se il suo account non è stato cancellato: il token resta valido
    fino alla scadenza, ma non può ricreare i dati personali (RNF-09b). Va usata da ogni
    endpoint che legge o crea dati personali; `DELETE /v1/me` usa `CurrentUser`, per
    restare ripetibile."""
    deleted = session.get(AccountDeletion, user.id)
    if deleted is not None:
        raise HTTPException(status.HTTP_410_GONE, GONE_DETAIL)
    return user


ActiveUser = Annotated[AuthenticatedUser, Depends(active_user)]


@router.get(
    "/me",
    responses={
        401: {"description": "Token mancante o non valido"},
        410: {"description": "Account cancellato"},
        503: {"description": "Verifica del token non disponibile"},
    },
)
def me(user: ActiveUser, session: Annotated[Session, Depends(get_session)]) -> Me:
    """L'utente del token. Al primo accesso crea la sua riga in `app_user`, proprietaria
    dei dati personali; le chiamate successive non cambiano niente."""
    session.execute(insert(AppUser).values(id=user.id).on_conflict_do_nothing())
    session.commit()
    return Me(id=user.id, email=user.email)


NOT_CONFIGURED_DETAIL = "Cancellazione non configurata"
PARTIAL_DETAIL = "Account non eliminato del tutto, riprova"


@router.delete(
    "/me",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        401: {"description": "Token mancante o non valido"},
        503: {"description": "Cancellazione non configurata o non completata: si può ripetere"},
    },
)
def delete_me(
    user: CurrentUser,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    admin: Annotated[httpx2.Client, Depends(get_admin_client)],
) -> Response:
    """Cancella l'account (RNF-09b): prima i dati personali, con la traccia per i backup,
    in una transazione; poi l'utente in Supabase Auth. Se l'ultimo passo fallisce i dati
    restano cancellati e la stessa chiamata, ripetuta, arriva in fondo."""
    if settings.supabase_url is None or settings.supabase_secret_key is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, NOT_CONFIGURED_DETAIL)
    # I `food` personali e il resto cadono in cascata dalla riga di `app_user`.
    session.execute(delete(AppUser).where(AppUser.id == user.id))
    session.execute(
        insert(AccountDeletion)
        .values(user_id=user.id, deleted_at=func.now())
        .on_conflict_do_nothing()
    )
    session.commit()
    try:
        delete_auth_user(
            admin, settings.supabase_url, settings.supabase_secret_key.get_secret_value(), user.id
        )
    except AuthUserDeletionError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, PARTIAL_DETAIL) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)
