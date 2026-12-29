"""Proxy autenticato di Open Food Facts: un prodotto dal barcode (RF-10, RF-11, RNF-02).

L'app non parla mai con Open Food Facts: passa da qui, così lo user agent e la cache stanno
in un posto solo e un barcode già noto risponde subito (RNF-02). I valori nutrizionali
sono quelli della scheda, riportati senza calcoli: un campo assente non ha chiave e non
vale zero (RF-12), il sale non si ricava dal sodio e viceversa.
"""

from __future__ import annotations

import logging
import math
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any, Final, Literal, Protocol

import httpx2
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from tara_api.auth import CurrentUser
from tara_api.config import Settings, get_settings
from tara_api.food_groups import FoodGroup, food_group_of

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["prodotti"])

OFF_PATH: Final = "/api/v2/product/{barcode}.json"
OFF_FIELDS: Final = (
    "code,product_name,product_name_it,brands,quantity,product_quantity_unit,"
    "serving_quantity,serving_quantity_unit,nutriments,categories_tags"
)
OFF_TIMEOUT = httpx2.Timeout(4.0, connect=2.0)
"""Per fase (connessione, lettura, scrittura, pool), non per l'intera richiesta."""
MAX_ENTRIES: Final = 2000
FOUND_TTL_SECONDS: Final = 24 * 3600
NOT_FOUND_TTL_SECONDS: Final = 3600
"""Cache negativa: un prodotto appena aggiunto a Open Food Facts compare entro un'ora."""

UNAVAILABLE_DETAIL: Final = "Open Food Facts non risponde, riprova tra poco"
NOT_FOUND_DETAIL: Final = "Prodotto non trovato"
INVALID_BARCODE_DETAIL: Final = "Barcode non valido: servono da 8 a 14 cifre"

NUTRIENT_FIELDS: Final = {
    "energy_kcal": "energy-kcal_100g",
    "energy_kj": "energy-kj_100g",
    "fat_g": "fat_100g",
    "sat_fat_g": "saturated-fat_100g",
    "carbs_g": "carbohydrates_100g",
    "sugars_g": "sugars_100g",
    "fiber_g": "fiber_100g",
    "protein_g": "proteins_100g",
    "salt_g": "salt_100g",
    "sodium_mg": "sodium_100g",
}
"""Codice dell'API -> campo di `nutriments` di Open Food Facts, sempre per 100 g o 100 ml.

I codici sono quelli della tabella `nutrient` dell'app (`apps/mobile/src/data/database/schema.ts`).
"""
TO_MILLIGRAMS: Final = frozenset({"sodium_mg"})
"""Open Food Facts dà il sodio in grammi; l'app lo tiene in mg (stesso valore, altra unità)."""
MACROS: Final = ("energy_kcal", "protein_g", "carbs_g", "fat_g")

_BARCODE = re.compile(r"[0-9]{8,14}")
_LIQUID_QUANTITY = re.compile(r"(?:\d|\s)(?:ml|cl|dl|l|litr[oi]|litres?)\b\W*$")


class ProductNotFoundError(Exception):
    """Open Food Facts non conosce il barcode."""


class ProductUnavailableError(Exception):
    """Open Food Facts non risponde o risponde con qualcosa di inutilizzabile."""


class Product(BaseModel):
    barcode: str
    name: str | None
    brand: str | None
    base_unit: Literal["g", "ml"]
    serving_g: float | None
    """Porzione dichiarata sulla confezione, in g o ml secondo `base_unit`."""
    provenance: Literal["open_food_facts"] = "open_food_facts"
    food_group: FoodGroup | None
    """Categoria della Dispensa secondo Open Food Facts, `None` se non si ricava."""
    values: dict[str, float]
    """Solo i nutrienti presenti nella scheda, per 100 g o 100 ml."""
    missing_macros: list[str]
    """Tra `energy_kcal`, `protein_g`, `carbs_g`, `fat_g`, quelli assenti."""


# --- Cache ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class CachedProduct:
    """Voce di cache: `product` è `None` per un prodotto che Open Food Facts non conosce."""

    product: Product | None


class ProductCache(Protocol):
    """Cache dei prodotti per barcode normalizzato; sostituibile (Redis, database...)."""

    def get(self, barcode: str) -> CachedProduct | None: ...

    def put(self, barcode: str, entry: CachedProduct) -> None: ...


class InMemoryProductCache:
    """Cache per processo con scadenza (24 h se trovato, 1 h se non trovato) e al più
    `max_entries` voci: oltre il limite esce la meno usata di recente (LRU)."""

    def __init__(
        self, clock: Callable[[], float] = time.monotonic, max_entries: int = MAX_ENTRIES
    ) -> None:
        self._clock = clock
        self._max_entries = max_entries
        self._entries: OrderedDict[str, tuple[float, CachedProduct]] = OrderedDict()
        self._lock = threading.Lock()

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)

    def get(self, barcode: str) -> CachedProduct | None:
        with self._lock:
            hit = self._entries.get(barcode)
            if hit is None:
                return None
            expires_at, entry = hit
            if self._clock() >= expires_at:
                del self._entries[barcode]
                return None
            self._entries.move_to_end(barcode)
            return entry

    def put(self, barcode: str, entry: CachedProduct) -> None:
        ttl = FOUND_TTL_SECONDS if entry.product is not None else NOT_FOUND_TTL_SECONDS
        with self._lock:
            now = self._clock()
            for key in [key for key, (expires_at, _) in self._entries.items() if now >= expires_at]:
                del self._entries[key]
            self._entries[barcode] = (now + ttl, entry)
            self._entries.move_to_end(barcode)
            while len(self._entries) > self._max_entries:
                self._entries.popitem(last=False)


_cache = InMemoryProductCache()


def get_product_cache() -> ProductCache:
    """Dipendenza FastAPI: la cache del processo. I test la sostituiscono."""
    return _cache


@lru_cache
def _client_for(user_agent: str) -> httpx2.Client:
    return httpx2.Client(
        timeout=OFF_TIMEOUT,
        headers={"User-Agent": user_agent},
        follow_redirects=False,
    )


def get_off_client(
    settings: Annotated[Settings, Depends(get_settings)],
) -> httpx2.Client:
    """Dipendenza FastAPI: il client verso Open Food Facts, con lo user agent di
    configurazione. I test lo sostituiscono con un `MockTransport`."""
    return _client_for(settings.off_user_agent)


# --- Mappatura -----------------------------------------------------------------------------


def normalize_barcode(raw: str) -> str:
    """Un GTIN-14 con lo zero davanti è un EAN-13, un UPC-A (12 cifre) è l'EAN-13 con lo zero
    davanti; gli altri barcode (EAN-8 compreso) restano come sono."""
    if not _BARCODE.fullmatch(raw):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, INVALID_BARCODE_DETAIL)
    if len(raw) == 14 and raw[0] == "0":
        raw = raw[1:]
    return "0" + raw if len(raw) == 12 else raw


def _number(raw: Any) -> float | None:
    """Un numero finito e non negativo, anche scritto come stringa; altrimenti `None`."""
    if isinstance(raw, bool) or not isinstance(raw, int | float | str):
        return None
    try:
        value = float(raw)
    except (ValueError, OverflowError):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def _text(raw: Any) -> str | None:
    return raw.strip() or None if isinstance(raw, str) else None


def _base_unit(product: dict[str, Any]) -> Literal["g", "ml"]:
    unit = _text(product.get("product_quantity_unit"))
    quantity = (_text(product.get("quantity")) or "").lower()
    if (unit is not None and unit.lower() == "ml") or _LIQUID_QUANTITY.search(quantity):
        return "ml"
    return "g"


def _serving(product: dict[str, Any], base_unit: str) -> float | None:
    unit = _text(product.get("serving_quantity_unit"))
    amount = _number(product.get("serving_quantity"))
    if unit is None or unit.lower() != base_unit or amount is None or amount == 0:
        return None
    return amount


def _has_macro(values: dict[str, float], code: str) -> bool:
    """L'energia c'è anche solo in kJ: l'app ricava i kcal e li segna come stimati."""
    if code == "energy_kcal":
        return "energy_kcal" in values or "energy_kj" in values
    return code in values


def map_product(barcode: str, product: dict[str, Any]) -> Product:
    nutriments = product.get("nutriments")
    source = nutriments if isinstance(nutriments, dict) else {}
    values: dict[str, float] = {}
    for code, field in NUTRIENT_FIELDS.items():
        amount = _number(source.get(field))
        if amount is not None:
            values[code] = round(amount * 1000, 1) if code in TO_MILLIGRAMS else amount
    brands = _text(product.get("brands"))
    base_unit = _base_unit(product)
    return Product(
        barcode=barcode,
        name=_text(product.get("product_name_it")) or _text(product.get("product_name")),
        brand=_text(brands.split(",")[0]) if brands else None,
        base_unit=base_unit,
        serving_g=_serving(product, base_unit),
        food_group=food_group_of(product.get("categories_tags")),
        values=values,
        missing_macros=[code for code in MACROS if not _has_macro(values, code)],
    )


# --- Open Food Facts -----------------------------------------------------------------------


def fetch_product(client: httpx2.Client, base_url: str, barcode: str) -> Product:
    """Scarica e mappa un prodotto. `ProductNotFoundError` se non esiste,
    `ProductUnavailableError` per ogni altro problema (rete, timeout, risposta strana)."""
    try:
        response = client.get(
            base_url.rstrip("/") + OFF_PATH.format(barcode=barcode), params={"fields": OFF_FIELDS}
        )
    except httpx2.HTTPError as exc:
        logger.warning("Open Food Facts non raggiungibile: %s", type(exc).__name__)
        raise ProductUnavailableError from exc

    if response.status_code not in (200, 404):
        logger.warning("Open Food Facts ha risposto %s", response.status_code)
        raise ProductUnavailableError

    try:
        body = response.json()
    except ValueError as exc:
        # L'API v2 risponde in JSON anche per un prodotto inesistente: un 404 in HTML viene
        # da instradamento o manutenzione e non va in cache come "non trovato".
        raise ProductUnavailableError from exc
    if not isinstance(body, dict):
        raise ProductUnavailableError

    product = body.get("product")
    if body.get("status") == 0 or response.status_code == 404:
        raise ProductNotFoundError
    if body.get("status") != 1 or not isinstance(product, dict):
        raise ProductUnavailableError
    return map_product(barcode, product)


@router.get(
    "/products/{barcode}",
    responses={
        401: {"description": "Token mancante o non valido"},
        404: {"description": NOT_FOUND_DETAIL},
        422: {"description": INVALID_BARCODE_DETAIL},
        503: {"description": UNAVAILABLE_DETAIL},
    },
)
def get_product(
    barcode: str,
    _user: CurrentUser,
    settings: Annotated[Settings, Depends(get_settings)],
    client: Annotated[httpx2.Client, Depends(get_off_client)],
    cache: Annotated[ProductCache, Depends(get_product_cache)],
) -> Product:
    """Il prodotto di un barcode da Open Food Facts, con cache in memoria (24 h se
    trovato, 1 h se non trovato). Solo dati della scheda: niente valori inventati."""
    normalized = normalize_barcode(barcode)
    cached = cache.get(normalized)
    if cached is None:
        try:
            cached = CachedProduct(fetch_product(client, settings.off_base_url, normalized))
        except ProductNotFoundError:
            cached = CachedProduct(None)
        except ProductUnavailableError as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, UNAVAILABLE_DETAIL) from exc
        cache.put(normalized, cached)
    if cached.product is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND_DETAIL)
    return cached.product
