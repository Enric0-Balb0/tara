from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from tara_catalog import crosscheck as module
from tara_catalog.crosscheck import contradicted, crosscheck, macro_distance, named_state, words
from tara_catalog.integrate import Integrations
from tara_catalog.tables import TableFood, TableValue

MACROS = {"protein_g": "15.6", "fat_g": "28", "carbs_g": "1", "water_g": "52"}


def table_food(name: str, lang: str, independent: bool = True, **amounts: str) -> TableFood:
    values = {**MACROS, "potassium_mg": "124", **amounts}
    return TableFood(
        "bls" if lang == "en" else "svizzera",
        name,
        name,
        lang,
        {code: TableValue(Decimal(v), 0.7, independent) for code, v in values.items()},
    )


def entry(potassium: str = "43", state: str = "raw") -> dict[str, Any]:
    amounts = {**MACROS, "potassium_mg": potassium}
    return {
        "source": "ciqual",
        "source_code": "22002",
        "name": "Tuorlo d'uovo",
        "state": state,
        "names": [{"lang": "en", "name": "Egg yolk, raw", "origin": "source"}],
        "nutrients": {code: {"amount": v, "confidence": 1.0} for code, v in amounts.items()},
    }


BLS = table_food("Chicken egg yolk, raw", "en")
SWISS = table_food("Tuorlo d'uovo, crudo", "it", potassium_mg="120")


def test_a_value_contradicted_by_both_tables_is_reported() -> None:
    rows, compared = crosscheck([entry()], [BLS], [SWISS], Integrations())
    assert compared == 1
    [row] = rows
    assert (row["codice"], row["nutriente"], row["ciqual"]) == ("22002", "potassium_mg", "43")
    assert (row["bls"], row["svizzera"], row["deciso"]) == ("124", "120", "")


def test_a_decided_value_says_so() -> None:
    decided = Integrations(doubtful=({"codice": "22002", "nutriente": "potassium_mg"},))
    rows, _ = crosscheck([entry()], [BLS], [SWISS], decided)
    assert rows[0]["deciso"] == "in dubbio"


def test_a_value_copied_from_ciqual_confirms_nothing() -> None:
    copied = table_food("Chicken egg yolk, raw", "en", independent=False)
    rows, compared = crosscheck([entry()], [copied], [SWISS], Integrations())
    assert (rows, compared) == ([], 1)


@pytest.mark.parametrize(
    "other",
    [
        table_food("Chicken egg yolk, boiled", "en"),  # altro stato
        table_food("Chicken egg yolk, raw", "en", fat_g="5"),  # altri macro
        table_food("Rye bread, raw", "en"),  # altro nome
    ],
)
def test_a_different_food_is_not_compared(other: TableFood) -> None:
    assert crosscheck([entry()], [other], [SWISS], Integrations()) == ([], 0)


@pytest.mark.parametrize(
    ("value", "first", "second", "expected"),
    [
        (43, 124, 120, True),
        (43, 124, 60, False),  # le due tabelle non concordano
        (100, 124, 120, False),  # scarto piccolo
        (1, 20, 20, False),  # differenza trascurabile in mg
        (0, 0, 0, False),
    ],
)
def test_contradicted(value: float, first: float, second: float, expected: bool) -> None:
    assert contradicted("potassium_mg", value, first, second) is expected


def test_macro_distance_needs_three_macros() -> None:
    assert macro_distance({"protein_g": 1, "fat_g": 1}, {"protein_g": 1, "fat_g": 1}) is None


def test_words_and_state() -> None:
    assert words("Berries and eggs, raw", "en") == {"berry", "egg", "raw"}
    assert words("Mele, crude", "it") == words("Mele crudo", "it")
    assert [named_state(n) for n in ("Porro, crudo", "Rice, boiled", "Skyr")] == [
        "raw",
        "cooked",
        None,
    ]


def test_cli_writes_the_report(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    catalog = tmp_path / "catalogo.jsonl"
    catalog.write_text(json.dumps(entry()) + "\n", encoding="utf-8")
    monkeypatch.setattr(module, "CATALOG", catalog)
    monkeypatch.setattr(module, "REPORT", tmp_path / "confronto.csv")
    monkeypatch.setattr(module, "load_integrations", Integrations)
    monkeypatch.setattr(
        module, "load_table", lambda source: {"x": BLS if source == "bls" else SWISS}
    )
    module.main([])
    assert "valori smentiti da entrambe: 1, da decidere: 1" in capsys.readouterr().out
    assert "Tuorlo d'uovo;raw;potassium_mg;43" in (tmp_path / "confronto.csv").read_text(
        "utf-8-sig"
    )
