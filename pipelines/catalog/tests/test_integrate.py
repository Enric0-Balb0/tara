from __future__ import annotations

from dataclasses import replace
from decimal import Decimal
from typing import Any

import pytest

from tara_catalog.integrate import (
    DOUBTFUL_CONFIDENCE,
    IntegrationError,
    Integrations,
    added_entries,
    amend,
    set_visibility,
)
from tara_catalog.tables import TableFood, TableValue

YOLK = TableFood(
    "bls", "E112100", "Chicken egg yolk, raw", "en", {"potassium_mg": TableValue(Decimal(124), 0.7)}
)
TABLES = {"bls": {YOLK.code: YOLK}}


def entries() -> list[dict[str, Any]]:
    value = {"amount": "43", "provenance": "reference", "confidence": 1.0}
    return [
        {
            "source": "ciqual",
            "source_code": "22002",
            "name": "Tuorlo d'uovo",
            "nutrients": {"potassium_mg": dict(value), "iron_mg": {**value, "amount": "0.7"}},
        }
    ]


def correction(**fields: str) -> dict[str, str]:
    return {
        "codice": "22002",
        "nutriente": "potassium_mg",
        "fonte": "bls",
        "codice_fonte": "E112100",
        "motivo": "prova",
        **fields,
    }


def addition(**fields: str) -> dict[str, str]:
    row = {"fonte": "bls", "codice": "E112100", "nome": "Tuorlo", "stato": "raw"}
    return {**row, "cottura": "", "alias": "rosso d'uovo|tuorli", "note": "", **fields}


def test_a_correction_takes_value_and_confidence_from_the_other_table() -> None:
    catalog = entries()
    amend(catalog, Integrations(corrections=(correction(),)), TABLES)
    assert catalog[0]["nutrients"] == {
        "potassium_mg": {"amount": "124", "provenance": "reference", "confidence": 0.7},
        "iron_mg": {"amount": "0.7", "provenance": "reference", "confidence": 1.0},
    }


def test_a_doubtful_value_stays_but_loses_confidence() -> None:
    catalog = entries()
    row = {"codice": "22002", "nutriente": "iron_mg", "note": ""}
    amend(catalog, Integrations(doubtful=(row,)), {})
    assert catalog[0]["nutrients"]["iron_mg"] == {
        "amount": "0.7",
        "provenance": "reference",
        "confidence": DOUBTFUL_CONFIDENCE,
    }


def completion(**fields: str) -> dict[str, str]:
    return {"codice": "22002", "fonte": "bls", "codice_fonte": "E112100", "note": "", **fields}


def test_a_completion_fills_only_the_missing_minerals() -> None:
    donor = {
        "iron_mg": TableValue(Decimal("5.5"), 0.7),
        "zinc_mg": TableValue(Decimal("3.8"), 0.55),
        "vit_c_mg": TableValue(Decimal(1), 0.7),
        "protein_g": TableValue(Decimal(16), 0.7),
    }
    tables = {"bls": {YOLK.code: replace(YOLK, nutrients=donor)}}
    catalog = entries()
    amend(catalog, Integrations(completions=(completion(),)), tables)
    assert catalog[0]["nutrients"] == {
        **entries()[0]["nutrients"],
        "zinc_mg": {"amount": "3.8", "provenance": "reference", "confidence": 0.55},
    }


def test_a_completion_that_adds_nothing_is_refused() -> None:
    with pytest.raises(IntegrationError, match="22002 non riceve"):
        amend(entries(), Integrations(completions=(completion(),)), TABLES)


def visibility(**fields: str) -> dict[str, str]:
    return {"codice": "22002", "visibilita": "low", "gruppo": "prova", "nome": "Tuorlo", **fields}


def test_every_food_says_how_visible_it_is_in_the_search() -> None:
    catalog = [*entries(), {"source_code": "1", "name": "Uovo", "nutrients": {}}]
    set_visibility(catalog, Integrations(visibility=(visibility(),)))
    assert [entry["search_visibility"] for entry in catalog] == ["low", "normal"]


@pytest.mark.parametrize(
    ("row", "message"),
    [
        (visibility(visibilita="basso"), "Tuorlo: visibilità sconosciuta"),
        (visibility(codice="9"), "9 non è nel catalogo"),
    ],
)
def test_a_wrong_visibility_row_is_refused(row: dict[str, str], message: str) -> None:
    with pytest.raises(IntegrationError, match=message):
        set_visibility(entries(), Integrations(visibility=(row,)))


def test_an_added_food_has_the_reviewed_name_and_the_original_one() -> None:
    [entry] = added_entries(Integrations(additions=(addition(),)), TABLES)
    assert entry == {
        "source": "bls",
        "source_code": "E112100",
        "name": "Tuorlo",
        "state": "raw",
        "cooking": None,
        "names": [
            {"lang": "it", "name": "Tuorlo", "origin": "reviewed"},
            {"lang": "it", "name": "rosso d'uovo", "origin": "reviewed"},
            {"lang": "it", "name": "tuorli", "origin": "reviewed"},
            {"lang": "en", "name": "Chicken egg yolk, raw", "origin": "source"},
        ],
        "nutrients": {
            "potassium_mg": {"amount": "124", "provenance": "reference", "confidence": 0.7}
        },
    }


@pytest.mark.parametrize(
    ("integrations", "message"),
    [
        (Integrations(corrections=(correction(codice="1"),)), "1 non è nel catalogo"),
        (Integrations(corrections=(correction(nutriente="zinc_mg"),)), "non ha zinc_mg"),
        (Integrations(corrections=(correction(codice_fonte="X"),)), "bls X non trovato"),
        (
            Integrations(doubtful=({"codice": "22002", "nutriente": "zinc_mg", "note": ""},)),
            "22002 non ha zinc_mg",
        ),
    ],
)
def test_a_list_that_cites_something_missing_is_refused(
    integrations: Integrations, message: str
) -> None:
    with pytest.raises(IntegrationError, match=message):
        amend(entries(), integrations, TABLES)


def test_an_unknown_state_is_refused() -> None:
    with pytest.raises(IntegrationError, match="stato"):
        added_entries(Integrations(additions=(addition(stato="crudo"),)), TABLES)


def test_codes_lists_what_each_source_must_provide() -> None:
    integrations = Integrations((addition(codice="A"),), (correction(),))
    assert integrations.codes("bls") == {"A", "E112100"}
    assert integrations.codes("usda") == frozenset()
    completed = Integrations(completions=(completion(fonte="usda", codice_fonte="9"),))
    assert completed.codes("usda") == {"9"}
    assert completed.sources == {"usda"}
