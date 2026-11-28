"""Log delle richieste senza dati personali (RNF-16).

Una riga per richiesta con metodo, template della rotta, stato, durata e un id casuale.
Mai IP, query string, header o corpo, e nemmeno il percorso grezzo: barcode e id
identificano cosa mangia l'utente.
"""

import logging
import time
import uuid
from collections.abc import Awaitable, Callable

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

logger = logging.getLogger("tara_api.request")

UNKNOWN_ROUTE = "<non trovato>"


class RequestLogMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        # L'id lo genera sempre il server: uno in ingresso potrebbe contenere dati.
        request_id = uuid.uuid4().hex
        started = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000)
        route = request.scope.get("route")
        template = getattr(route, "path", None) or UNKNOWN_ROUTE
        logger.info(
            "method=%s route=%s status=%d duration_ms=%d request_id=%s",
            request.method,
            template,
            response.status_code,
            duration_ms,
            request_id,
        )
        response.headers["X-Request-ID"] = request_id
        return response
