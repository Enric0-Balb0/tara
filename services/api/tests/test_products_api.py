"""Proxy di Open Food Facts (RF-10, RF-11, RNF-02).

Nessuna rete: il client httpx2 usa un `MockTransport` che serve le fixture di
`tests/fixtures/off/`; la cache ha un orologio finto, quindi niente `sleep`.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient

from tara_api.auth import AuthenticatedUser, current_user
from tara_api.config import Settings, get_settings
from tara_api.main import app
from tara_api.products import (
    FOUND_TTL_SECONDS,
    MAX_ENTRIES,
    NOT_FOUND_TTL_SECONDS,
    NUTRIENT_FIELDS,
    CachedProduct,
    InMemoryProductCache,
    _client_for,
    get_off_client,
    get_product_cache,
)

FIXTURES = Path(__file__).parent / "fixtures" / "off"
USER = AuthenticatedUser(id=uuid.UUID("0190a6e2-7c1e-7b3a-9f00-000000000001"), email=None)

COMPLETE = "8076809513722"
UPC = "123456789012"
UPC_AS_EAN = "0123456789012"
PARTIAL = "5000000000017"
LIQUID = "8000000000010"
MISSING = "9999999999994"
SERVED = {
    COMPLETE: ("complete.json", 200),
    PARTIAL: ("partial.json", 200),
    LIQUID: ("liquid.json", 200),
    MISSING: ("not_found.json", 404),
    UPC_AS_EAN: ("complete.json", 200),
}
UNAVAILABLE = "Open Food Facts non risponde, riprova tra poco"

Responder = Callable[[httpx2.Request], httpx2.Response]


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class OffStub:
    """Open Food Facts finto: registra le richieste e può rompersi."""

    def __init__(self) -> None:
        self.requests: list[httpx2.Request] = []
        self.override: Responder | None = None

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        if self.override is not None:
            return self.override(request)
        barcode = request.url.path.rsplit("/", 1)[-1].removesuffix(".json")
        name, status = SERVED[barcode]
        return httpx2.Response(status, content=(FIXTURES / name).read_bytes())

    def reply_json(self, payload: dict[str, Any]) -> None:
        self.override = lambda _r: httpx2.Response(200, content=json.dumps(payload).encode())

    def reply_product(self, **product: Any) -> None:
        self.reply_json(
            {"status": 1, "product": {"product_name": "X", "nutriments": {}, **product}}
        )


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def off() -> OffStub:
    return OffStub()


@pytest.fixture
def api(off: OffStub, clock: FakeClock) -> Iterator[TestClient]:
    off_client = httpx2.Client(
        transport=httpx2.MockTransport(off.handle),
        headers={"User-Agent": "Tara/test"},
    )
    cache = InMemoryProductCache(clock=clock)
    app.dependency_overrides[get_off_client] = lambda: off_client
    app.dependency_overrides[get_product_cache] = lambda: cache
    app.dependency_overrides[current_user] = lambda: USER
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()
        off_client.close()


def fetch(api: TestClient, barcode: str) -> httpx2.Response:
    return api.get(f"/v1/products/{barcode}")


# --- Mappatura dei campi -------------------------------------------------------------------


def test_a_complete_product_is_mapped_from_the_off_fields(api: TestClient) -> None:
    response = fetch(api, COMPLETE)

    assert response.status_code == 200
    assert response.json() == {
        "barcode": COMPLETE,
        "name": "Penne integrali",
        "brand": "Marca Prova",
        "base_unit": "g",
        "serving_g": 80.0,
        "provenance": "open_food_facts",
        "food_group": "grains",
        "values": {
            "energy_kcal": 352.0,
            "energy_kj": 1490.0,
            "fat_g": 2.5,
            "sat_fat_g": 0.5,
            "carbs_g": 64.0,
            "sugars_g": 3.2,
            "fiber_g": 7.1,
            "protein_g": 13.5,
            "salt_g": 0.013,
            "sodium_mg": 5.2,
        },
        "missing_macros": [],
    }


def test_the_request_to_off_uses_the_v2_api_with_selected_fields(
    api: TestClient, off: OffStub
) -> None:
    fetch(api, COMPLETE)

    (request,) = off.requests
    assert request.url.host == "world.openfoodfacts.org"
    assert request.url.path == f"/api/v2/product/{COMPLETE}.json"
    fields = request.url.params["fields"].split(",")
    assert {"product_name_it", "nutriments", "serving_quantity", "categories_tags"} <= set(fields)


def test_the_food_group_comes_from_the_off_categories(api: TestClient) -> None:
    assert fetch(api, LIQUID).json()["food_group"] == "drinks"


def test_a_product_without_categories_has_a_null_food_group(api: TestClient) -> None:
    assert fetch(api, PARTIAL).json()["food_group"] is None


@pytest.mark.parametrize(
    "tags", [None, "en:chocolates", 7, {"a": 1}, [None, 3], ["en:unknown"], ["x"] * 50_000]
)
def test_unexpected_categories_never_break_the_product(
    api: TestClient, off: OffStub, tags: Any
) -> None:
    off.reply_product(categories_tags=tags, nutriments={"fat_100g": 1})

    response = fetch(api, COMPLETE)

    assert response.status_code == 200
    assert response.json()["food_group"] is None
    assert response.json()["values"] == {"fat_g": 1.0}


def test_the_raw_categories_do_not_reach_the_app(api: TestClient) -> None:
    assert "en:" not in fetch(api, COMPLETE).text


def test_absent_fields_have_no_key_and_missing_macros_are_listed(api: TestClient) -> None:
    body = fetch(api, PARTIAL).json()

    assert body["values"] == {"energy_kcal": 410.0, "protein_g": 0.0, "sodium_mg": 200.0}
    assert body["missing_macros"] == ["carbs_g", "fat_g"]
    assert body["serving_g"] is None
    assert body["brand"] is None
    assert body["name"] == "Mystery bar"


def test_the_value_codes_are_the_ones_of_the_app_nutrient_table(api: TestClient) -> None:
    # Fonte: tabella `nutrient` in apps/mobile/src/data/database/schema.ts. Se cambia lì,
    # cambia qui.
    allowed = {
        "energy_kcal",
        "energy_kj",
        "fat_g",
        "sat_fat_g",
        "carbs_g",
        "sugars_g",
        "fiber_g",
        "protein_g",
        "salt_g",
        "sodium_mg",
    }

    assert set(NUTRIENT_FIELDS) == allowed
    assert set(fetch(api, COMPLETE).json()["values"]) == allowed


def test_sodium_alone_does_not_derive_salt(api: TestClient) -> None:
    values = fetch(api, PARTIAL).json()["values"]

    assert values["sodium_mg"] == 200.0
    assert "salt_g" not in values


def test_salt_alone_does_not_derive_sodium(api: TestClient) -> None:
    values = fetch(api, LIQUID).json()["values"]

    assert values["salt_g"] == 0.1
    assert "sodium_mg" not in values


def test_a_liquid_has_ml_base_unit_and_serving(api: TestClient) -> None:
    body = fetch(api, LIQUID).json()

    assert body["base_unit"] == "ml"
    assert body["serving_g"] == 250.0
    assert body["brand"] == "Bevi Bene"
    assert body["name"] == "Oat drink"  # `product_name_it` vuoto: si ripiega su `product_name`
    assert body["missing_macros"] == []


@pytest.mark.parametrize(
    ("product", "expected"),
    [
        ({"quantity": "500 g"}, "g"),
        ({"quantity": "33 cl"}, "ml"),
        ({"quantity": "1.5 l"}, "ml"),
        ({"quantity": "1,5 L"}, "ml"),
        ({"quantity": "750 g"}, "g"),
        ({"quantity": "5 dl"}, "ml"),
        ({"quantity": "1 litro"}, "ml"),
        ({"quantity": "2 litri"}, "ml"),
        ({"quantity": "1 litre"}, "ml"),
        ({"quantity": "1 Litres"}, "ml"),
        ({"quantity": "500 ml."}, "ml"),
        ({"quantity": "250ml"}, "ml"),
        ({"quantity": "2 pezzi"}, "g"),
        ({"quantity": "12 oz", "product_quantity_unit": "ml"}, "ml"),
        ({}, "g"),
    ],
)
def test_base_unit_rules(
    api: TestClient, off: OffStub, product: dict[str, Any], expected: str
) -> None:
    off.reply_product(**product)

    assert fetch(api, COMPLETE).json()["base_unit"] == expected


@pytest.mark.parametrize(
    "extra",
    [
        {"serving_quantity": 30},  # senza unità: non si indovina
        {"serving_quantity": 30, "serving_quantity_unit": "oz"},
        {"serving_quantity": "n/d", "serving_quantity_unit": "g"},
        {"serving_quantity": 0, "serving_quantity_unit": "g"},
        # unità diversa da `base_unit`: convertire richiederebbe una densità inventata
        {"quantity": "500 g", "serving_quantity": 200, "serving_quantity_unit": "ml"},
        {"quantity": "1 l", "serving_quantity": 200, "serving_quantity_unit": "g"},
    ],
)
def test_an_unusable_serving_is_left_out(
    api: TestClient, off: OffStub, extra: dict[str, Any]
) -> None:
    off.reply_product(**extra)

    assert fetch(api, COMPLETE).json()["serving_g"] is None


def test_non_numeric_and_negative_nutrients_are_treated_as_absent(
    api: TestClient, off: OffStub
) -> None:
    off.reply_product(
        nutriments={
            "energy-kcal_100g": "n/d",
            "proteins_100g": -3,
            "fat_100g": True,
            "carbohydrates_100g": "12.5",
            "fiber_100g": 10**400,  # fuori dall'intervallo dei double: OverflowError
            "sugars_100g": float("nan"),
            "salt_100g": "Infinity",
            "sat-fat": 1,
        }
    )

    body = fetch(api, COMPLETE).json()

    assert body["values"] == {"carbs_g": 12.5}
    assert body["missing_macros"] == ["energy_kcal", "protein_g", "fat_g"]


def test_energy_only_in_kj_counts_as_present_without_converting(
    api: TestClient, off: OffStub
) -> None:
    off.reply_product(nutriments={"energy-kj_100g": 1500, "proteins_100g": 10})

    body = fetch(api, COMPLETE).json()

    assert body["values"] == {"energy_kj": 1500.0, "protein_g": 10.0}
    assert "energy_kcal" not in body["values"]
    assert body["missing_macros"] == ["carbs_g", "fat_g"]


def test_a_product_without_any_name_has_a_null_name(api: TestClient, off: OffStub) -> None:
    off.reply_product(product_name="", brands=None)

    body = fetch(api, COMPLETE).json()

    assert body["name"] is None
    assert body["brand"] is None


# --- Barcode -------------------------------------------------------------------------------


def test_an_upc_a_is_normalized_to_ean_13(api: TestClient, off: OffStub) -> None:
    body = fetch(api, UPC).json()

    assert body["barcode"] == UPC_AS_EAN
    assert off.requests[0].url.path.endswith(f"/{UPC_AS_EAN}.json")


def test_upc_a_and_ean_13_share_one_cache_entry(api: TestClient, off: OffStub) -> None:
    fetch(api, UPC)
    fetch(api, UPC_AS_EAN)

    assert len(off.requests) == 1


@pytest.mark.parametrize("barcode", ["1234567", "123456789012345", "abc12345678", "1234-5678"])
def test_an_invalid_barcode_is_rejected_with_422(
    api: TestClient, off: OffStub, barcode: str
) -> None:
    response = fetch(api, barcode)

    assert response.status_code == 422
    assert "barcode" in response.json()["detail"].lower()
    assert off.requests == []


def test_a_gtin_14_with_a_leading_zero_loses_it(api: TestClient, off: OffStub) -> None:
    body = fetch(api, "00123456789012").json()

    assert body["barcode"] == UPC_AS_EAN
    assert off.requests[0].url.path.endswith(f"/{UPC_AS_EAN}.json")


def test_a_gtin_14_with_a_leading_zero_shares_the_cache_with_the_ean_13(
    api: TestClient, off: OffStub
) -> None:
    fetch(api, "00123456789012")
    fetch(api, UPC_AS_EAN)

    assert len(off.requests) == 1


def test_an_ean_8_is_left_intact(api: TestClient, off: OffStub) -> None:
    off.reply_product()

    body = fetch(api, "01234567").json()

    assert body["barcode"] == "01234567"
    assert off.requests[0].url.path.endswith("/01234567.json")


@pytest.mark.parametrize("barcode", ["12345678", "12345678901234"])
def test_the_length_bounds_are_accepted(api: TestClient, off: OffStub, barcode: str) -> None:
    off.override = lambda _r: httpx2.Response(
        404, content=(FIXTURES / "not_found.json").read_bytes()
    )

    assert fetch(api, barcode).status_code == 404
    assert len(off.requests) == 1


# --- Errori --------------------------------------------------------------------------------


def test_an_unknown_product_is_404(api: TestClient) -> None:
    response = fetch(api, MISSING)

    assert response.status_code == 404
    assert response.json()["detail"] == "Prodotto non trovato"


def test_an_off_status_zero_with_http_200_is_404(api: TestClient, off: OffStub) -> None:
    off.override = lambda _r: httpx2.Response(
        200, content=(FIXTURES / "not_found.json").read_bytes()
    )

    assert fetch(api, MISSING).status_code == 404


def test_an_off_404_without_json_is_503_and_not_cached(api: TestClient, off: OffStub) -> None:
    off.override = lambda _r: httpx2.Response(404, content=b"<html>Not found</html>")

    assert fetch(api, MISSING).status_code == 503
    off.override = None
    assert fetch(api, MISSING).status_code == 404
    assert len(off.requests) == 2


def _raise(exc: Exception) -> Responder:
    def failing(_request: httpx2.Request) -> httpx2.Response:
        raise exc

    return failing


@pytest.mark.parametrize(
    "failure",
    [
        _raise(httpx2.ReadTimeout("lento")),
        _raise(httpx2.ConnectError("irraggiungibile")),
        lambda _r: httpx2.Response(500, content=b"boom"),
        lambda _r: httpx2.Response(200, content=b"<html>non json</html>"),
        lambda _r: httpx2.Response(200, content=b"[1, 2]"),
        lambda _r: httpx2.Response(200, content=b'{"status": 1}'),
    ],
)
def test_off_failures_are_503_never_500(api: TestClient, off: OffStub, failure: Responder) -> None:
    off.override = failure

    response = fetch(api, COMPLETE)

    assert response.status_code == 503
    assert response.json()["detail"] == UNAVAILABLE


def test_a_failure_is_not_cached(api: TestClient, off: OffStub) -> None:
    off.override = _raise(httpx2.ReadTimeout("lento"))
    assert fetch(api, COMPLETE).status_code == 503

    off.override = None
    assert fetch(api, COMPLETE).status_code == 200


# --- Cache ---------------------------------------------------------------------------------


def test_a_found_product_is_cached_for_24_hours(
    api: TestClient, off: OffStub, clock: FakeClock
) -> None:
    first = fetch(api, COMPLETE).json()
    clock.now += FOUND_TTL_SECONDS - 1
    second = fetch(api, COMPLETE).json()
    assert second == first
    assert len(off.requests) == 1

    clock.now += 2
    fetch(api, COMPLETE)
    assert len(off.requests) == 2


def test_a_missing_product_is_cached_for_1_hour(
    api: TestClient, off: OffStub, clock: FakeClock
) -> None:
    assert fetch(api, MISSING).status_code == 404
    clock.now += NOT_FOUND_TTL_SECONDS - 1
    assert fetch(api, MISSING).status_code == 404
    assert len(off.requests) == 1

    clock.now += 2
    assert fetch(api, MISSING).status_code == 404
    assert len(off.requests) == 2


def test_the_cache_drops_the_oldest_entries_beyond_its_limit(clock: FakeClock) -> None:
    cache = InMemoryProductCache(clock=clock, max_entries=3)
    for key in ("a", "b", "c", "d"):
        cache.put(key, CachedProduct(None))

    assert cache.get("a") is None
    assert all(cache.get(key) is not None for key in ("b", "c", "d"))


def test_reading_an_entry_keeps_it_among_the_newest(clock: FakeClock) -> None:
    cache = InMemoryProductCache(clock=clock, max_entries=3)
    for key in ("a", "b", "c"):
        cache.put(key, CachedProduct(None))
    cache.get("a")
    cache.put("d", CachedProduct(None))

    assert cache.get("a") is not None
    assert cache.get("b") is None


def test_put_removes_expired_entries_nobody_read_again(clock: FakeClock) -> None:
    cache = InMemoryProductCache(clock=clock, max_entries=100)
    cache.put("old", CachedProduct(None))
    clock.now += NOT_FOUND_TTL_SECONDS + 1
    cache.put("new", CachedProduct(None))

    assert len(cache) == 1
    assert cache.get("new") is not None


def test_the_default_cache_limit_is_2000_entries() -> None:
    assert MAX_ENTRIES == 2000


def test_the_ttls_are_the_agreed_ones() -> None:
    assert FOUND_TTL_SECONDS == 24 * 3600
    assert NOT_FOUND_TTL_SECONDS == 3600


def test_the_cache_is_shared_between_users(api: TestClient, off: OffStub) -> None:
    fetch(api, COMPLETE)
    app.dependency_overrides[current_user] = lambda: AuthenticatedUser(
        id=uuid.UUID("0190a6e2-7c1e-7b3a-9f00-000000000002"), email=None
    )
    fetch(api, COMPLETE)

    assert len(off.requests) == 1


# --- Autenticazione ------------------------------------------------------------------------


def test_the_endpoint_requires_a_token(api: TestClient, off: OffStub) -> None:
    app.dependency_overrides.pop(current_user)

    response = fetch(api, COMPLETE)

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"
    assert off.requests == []


def test_authentication_is_checked_before_the_barcode(api: TestClient) -> None:
    app.dependency_overrides.pop(current_user)

    assert fetch(api, "abc").status_code == 401


# --- Dipendenze di produzione --------------------------------------------------------------


def test_the_default_client_uses_the_configured_user_agent_and_a_short_timeout() -> None:
    _client_for.cache_clear()
    client = get_off_client(Settings(_env_file=None, off_user_agent="Tara/9 (prova)"))
    try:
        assert client.headers["User-Agent"] == "Tara/9 (prova)"
        assert client.timeout.connect == 2.0
        assert client.timeout.read == 4.0
        assert client.follow_redirects is False
    finally:
        client.close()
        _client_for.cache_clear()


def test_the_off_base_url_is_configurable(api: TestClient, off: OffStub) -> None:
    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, off_base_url="https://off.example.test/"
    )

    fetch(api, COMPLETE)

    assert str(off.requests[0].url).startswith(
        f"https://off.example.test/api/v2/product/{COMPLETE}"
    )


def test_the_default_off_base_url_is_the_public_site() -> None:
    assert Settings(_env_file=None).off_base_url == "https://world.openfoodfacts.org"


def test_the_default_cache_is_a_process_wide_singleton() -> None:
    assert get_product_cache() is get_product_cache()
