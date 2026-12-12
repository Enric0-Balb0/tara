"""Endpoint della sincronizzazione (RNF-03, spec 6.4)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status

from tara_api.db.session import GONE_DETAIL, UserSession
from tara_api.sync_store import AccountGoneError, ConsentMissingError, push_changes
from tara_api.sync_wire import MAX_BYTES, MAX_ROWS, MIN_SCHEMA_VERSION, PushRequest, PushResponse
from tara_api.users import ActiveUser

router = APIRouter(prefix="/v1/sync", tags=["sync"])

TOO_LARGE_DETAIL = f"Lotto troppo grande: al massimo {MAX_ROWS} righe e 1 MB"
UPGRADE_DETAIL = "Aggiorna l'app"
CONSENT_DETAIL = "Consenso mancante"


async def limit_body(request: Request) -> None:
    """Rifiuta un corpo oltre 1 MB prima di validarlo.

    È il limite del contratto (spec 6.4), che il telefono rispetta dividendo la coda in
    lotti, non una difesa della memoria: il corpo è già stato letto per intero.
    """
    if len(await request.body()) > MAX_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, TOO_LARGE_DETAIL)


@router.post(
    "/push",
    responses={
        401: {"description": "Token mancante o non valido"},
        403: {"description": "Consenso ai dati di salute mancante"},
        410: {"description": "Account cancellato"},
        413: {"description": "Più di 500 righe o di 1 MB"},
        426: {"description": "Versione dell'app troppo vecchia"},
    },
)
def push(
    user: ActiveUser,
    session: UserSession,
    _limit: Annotated[None, Depends(limit_body)],
    body: PushRequest,
) -> PushResponse:
    """Riceve le righe cambiate sul telefono. Per ognuna vince la versione più recente
    (`updated_at`, poi l'id del dispositivo): `applied` se vince quella del telefono,
    `stale` con la riga del server se vince quella del server, `rejected` con il motivo se
    la riga non si può accettare. Le altre righe del lotto non ne risentono."""
    if body.schema_version < MIN_SCHEMA_VERSION:
        raise HTTPException(status.HTTP_426_UPGRADE_REQUIRED, UPGRADE_DETAIL)
    if len(body.changes) > MAX_ROWS:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, TOO_LARGE_DETAIL)
    try:
        results = push_changes(session, user.id, body)
    except AccountGoneError:
        session.rollback()
        raise HTTPException(status.HTTP_410_GONE, GONE_DETAIL) from None
    except ConsentMissingError:
        session.rollback()
        raise HTTPException(status.HTTP_403_FORBIDDEN, CONSENT_DETAIL) from None
    session.commit()
    return PushResponse(results=results)
