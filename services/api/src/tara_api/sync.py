"""Endpoint della sincronizzazione (RNF-03, spec 6.4)."""

from __future__ import annotations

import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from tara_api.db.session import GONE_DETAIL, UserSession
from tara_api.sync_purge import purge_if_due
from tara_api.sync_store import (
    AccountGoneError,
    ConsentMissingError,
    consent_changes,
    has_active_consent,
    pull_changes,
    push_changes,
)
from tara_api.sync_wire import (
    MAX_BYTES,
    MAX_ROWS,
    MIN_SCHEMA_VERSION,
    ConsentMissingResponse,
    PullResponse,
    PushRequest,
    PushResponse,
)
from tara_api.users import ActiveUser

router = APIRouter(prefix="/v1/sync", tags=["sync"])
logger = logging.getLogger(__name__)

TOO_LARGE_DETAIL = f"Lotto troppo grande: al massimo {MAX_ROWS} righe e 1 MB"
UPGRADE_DETAIL = "Aggiorna l'app"
CONSENT_DETAIL = "Consenso mancante"
UUID_OR_EMPTY = r"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})?$"


def purge_safely(session: Session, user_id: uuid.UUID) -> None:
    """`purge_if_due` in un savepoint: se la pulizia fallisce si annulla solo lei, e la sync
    va avanti. Il log dice solo il tipo dell'errore: il messaggio può nominare righe o id."""
    try:
        with session.begin_nested():
            purge_if_due(session, user_id)
    except Exception as exc:
        logger.error("Pulizia dei tombstone non riuscita: %s", type(exc).__name__)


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
    la riga non si può accettare. Le altre righe del lotto non ne risentono. Con il 403
    `Consenso mancante` le righe di consenso del lotto restano salvate, quelle di dati no."""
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
        # R23: the batch's consent rows (a revocation, above all) are kept; no data row.
        session.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN, CONSENT_DETAIL) from None
    purge_safely(session, user.id)
    session.commit()
    return PushResponse(results=results)


@router.get(
    "/pull",
    response_model=PullResponse,
    responses={
        401: {"description": "Token mancante o non valido"},
        403: {
            "description": "Consenso ai dati di salute mancante, con le sole righe di consenso",
            "model": ConsentMissingResponse,
        },
        410: {"description": "Account cancellato"},
    },
)
def pull(
    user: ActiveUser,
    session: UserSession,
    since: Annotated[int, Query(ge=0, description="Ultimo `next` ricevuto; 0 al primo giro")],
    device_id: Annotated[uuid.UUID, Query(description="Il dispositivo che chiede")],
    limit: Annotated[int, Query(ge=1, le=MAX_ROWS)] = MAX_ROWS,
    epoch: Annotated[
        str, Query(pattern=UUID_OR_EMPTY, description="L'epoch salvato; vuoto al primo giro")
    ] = "",
) -> PullResponse | JSONResponse:
    """Le righe cambiate sul server dopo `since`, in ordine di `server_seq`, senza quelle
    scritte da questo dispositivo. Con `has_more` il telefono chiede ancora da `next`; con
    `reset` riparte da zero (ripristino da backup o tombstone già purgati). Il 403
    `Consenso mancante` porta in `changes` le sole righe di consenso dell'utente: così ogni
    telefono viene a sapere di una revoca fatta altrove."""
    if not has_active_consent(session, user.id):
        # Still a 403, not a page with fewer rows: a phone takes a page as the whole truth
        # after a reset, and would delete every local row the page does not have.
        refused = ConsentMissingResponse(
            detail=CONSENT_DETAIL, changes=consent_changes(session, user.id)
        )
        return JSONResponse(refused.model_dump(mode="json"), status.HTTP_403_FORBIDDEN)
    # Before the reset check: a purge here can move purged_seq past `since`. A due purge
    # (at most hourly per user) holds the app_user lock until this pull commits, so a
    # push of the same user waits for the pull.
    purge_safely(session, user.id)
    response = pull_changes(
        session, user.id, device_id, since, limit, uuid.UUID(epoch) if epoch else None
    )
    session.commit()
    return response
