from __future__ import annotations

import io
import zipfile
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from openpyxl import Workbook

from tara_catalog import build
from tara_catalog.integrate import load_integrations
from tara_catalog.tables import (
    TableFood,
    TableFormatError,
    TableValue,
    load_table_mapping,
    parse_amount,
    read_bls,
    read_swiss,
    read_usda,
)

MAPPING = load_table_mapping()


def sheet(rows: list[list[Any]]) -> bytes:
    workbook = Workbook()
    assert workbook.active is not None
    for row in rows:
        workbook.active.append(row)
    out = io.BytesIO()
    workbook.save(out)
    return out.getvalue()


def bls_zip(path: Path, values: dict[str, tuple[Any, str, str]]) -> Path:
    header: list[Any] = ["BLS Code", "Lebensmittelbezeichnung", "Food name"]
    row: list[Any] = ["M710100", "Skyr, Frischkäse", "Skyr"]
    for code in MAPPING["bls"]["nutrienti"].values():
        header += [f"{code} Name [mg/100g]", f"{code} Datenherkunft", f"{code} Referenz"]
        row += values.get(code, ("-", "-", "-"))
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("BLS_4_0_2025_DE/BLS_4_0_Daten_2025_DE.xlsx", sheet([header, row]))
    return path


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (141.5, (Decimal("141.5"), False)),
        (0.1 + 0.2, (Decimal("0.3"), False)),
        ("2000", (Decimal(2000), False)),
        ("<LOQ", (Decimal(0), True)),
        ("<0.01", (Decimal(0), True)),
        ("tr.", (Decimal(0), True)),
        ("TR", (Decimal(0), True)),
        ("-", None),
        ("nd", None),
        (None, None),
    ],
)
def test_parse_amount(raw: object, expected: tuple[Decimal, bool] | None) -> None:
    assert parse_amount(raw) == expected


@pytest.mark.parametrize("raw", ["Enthält Maltitol", -1, "NaN"])
def test_parse_amount_refuses_what_it_cannot_read(raw: object) -> None:
    with pytest.raises(TableFormatError):
        parse_amount(raw)


def test_bls_values_carry_the_declared_origin(tmp_path: Path) -> None:
    archive = bls_zip(
        tmp_path / "bls.zip",
        {
            "K": (141.5, "Analyse", "-"),
            "FE": ("<LOD", "Analyse", "-"),
            "ZN": (0.46, "Nährstoffdatenbank", "ANSES-CIQUAL 2020"),
        },
    )
    [food] = read_bls(archive, MAPPING)
    assert (food.source, food.code, food.name, food.lang) == ("bls", "M710100", "Skyr", "en")
    assert food.nutrients == {
        "potassium_mg": TableValue(Decimal("141.5"), 0.85),
        "iron_mg": TableValue(Decimal(0), 0.425),
        "zinc_mg": TableValue(Decimal("0.46"), 0.7, independent=False),
    }


def test_bls_refuses_an_unknown_origin(tmp_path: Path) -> None:
    archive = bls_zip(tmp_path / "bls.zip", {"K": (1, "Vermutung", "-")})
    with pytest.raises(TableFormatError, match="Vermutung"):
        read_bls(archive, MAPPING)


def test_bls_refuses_an_archive_without_data(tmp_path: Path) -> None:
    with zipfile.ZipFile(tmp_path / "x.zip", "w") as z:
        z.writestr("leggimi.txt", "")
    with pytest.raises(TableFormatError, match="non è nell'archivio"):
        read_bls(tmp_path / "x.zip", MAPPING)


def test_swiss_table_skips_the_preamble(tmp_path: Path) -> None:
    titles = list(MAPPING["svizzera"]["nutrienti"].values())
    # Nel file vero "Zinco (Zn)  (mg)" ha due spazi.
    header = ["ID", "Nome", *(title.replace("(Zn) (", "(Zn)  (") for title in titles)]
    values = ["nd"] * len(titles)
    values[titles.index("Zinco (Zn) (mg)")] = "3.8"
    path = tmp_path / "ch.xlsx"
    path.write_bytes(
        sheet([["Banca dati svizzera"], [], header, ["414", "Tuorlo d'uovo, crudo", *values]])
    )
    [food] = read_swiss(path, MAPPING)
    assert (food.source, food.code, food.lang) == ("svizzera", "414", "it")
    assert food.nutrients == {"zinc_mg": TableValue(Decimal("3.8"), 0.7)}


def test_swiss_table_without_a_column_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "ch.xlsx"
    path.write_bytes(sheet([["ID", "Nome", "Proteine (g)"]]))
    with pytest.raises(TableFormatError, match="Potassio"):
        read_swiss(path, MAPPING)
    path.write_bytes(sheet([["altro"]]))
    with pytest.raises(TableFormatError, match="titoli"):
        read_swiss(path, MAPPING)


def test_usda_reads_only_the_requested_foods(tmp_path: Path) -> None:
    nutrients = {"1005": "6.25", "1079": "3.1", "1093": "156", "1092": "500", "9999": "1"}
    with zipfile.ZipFile(tmp_path / "sr.zip", "w") as z:
        z.writestr("sr/food.csv", "fdc_id,description\n1,Whey\n2,Altro\n")
        z.writestr(
            "sr/food_nutrient.csv",
            "fdc_id,nutrient_id,amount\n"
            + "".join(f"1,{code},{amount}\n" for code, amount in nutrients.items())
            + "2,1092,9\n",
        )
    [food] = read_usda(tmp_path / "sr.zip", MAPPING, {"1"})
    amounts = {code: value.amount for code, value in food.nutrients.items()}
    # Carboidrati disponibili = totali meno fibre; sale = sodio × 2,5.
    assert amounts == {
        "fiber_g": Decimal("3.1"),
        "carbs_g": Decimal("3.15"),
        "sodium_mg": Decimal(156),
        "salt_g": Decimal("0.39"),
        "potassium_mg": Decimal(500),
    }


def test_usda_leaves_carbs_out_when_fibre_is_unknown(tmp_path: Path) -> None:
    with zipfile.ZipFile(tmp_path / "sr.zip", "w") as z:
        z.writestr("sr/food.csv", "fdc_id,description\n1,Whey\n")
        z.writestr("sr/food_nutrient.csv", "fdc_id,nutrient_id,amount\n1,1005,6.25\n")
    [food] = read_usda(tmp_path / "sr.zip", MAPPING, {"1"})
    assert food.nutrients == {}


def test_table_snapshot_round_trip(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    archive = bls_zip(tmp_path / "bls.zip", {"K": (2000, "Analyse", "-")})
    out = build.table_path("bls", tmp_path)
    assert build.build_table("bls", archive, out) == 1
    assert build.load_table("bls", tmp_path) == {
        "M710100": TableFood(
            "bls", "M710100", "Skyr", "en", {"potassium_mg": TableValue(Decimal(2000), 0.85)}
        )
    }
    with pytest.raises(SystemExit, match="fetch usda"):
        build.load_table("usda", tmp_path)


def test_build_cli_writes_a_table(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    folder = tmp_path / "raw" / "bls-4.0"
    folder.mkdir(parents=True)
    bls_zip(folder / "BLS_4_0_2025_DE.zip", {"K": (1, "Analyse", "-")})
    monkeypatch.setattr(build, "RAW_DIR", tmp_path / "raw")
    monkeypatch.setattr(build, "table_path", lambda source: tmp_path / f"{source}.jsonl")
    build.main(["bls"])
    assert "alimenti: 1" in capsys.readouterr().out
    assert (tmp_path / "bls.jsonl").exists()


def test_the_lists_only_cite_mapped_nutrients_and_catalog_sources() -> None:
    integrations = load_integrations()
    nutrients = set(MAPPING["bls"]["nutrienti"])
    rows = [*integrations.corrections, *integrations.doubtful]
    assert {row["nutriente"] for row in rows} <= nutrients
    # La tabella svizzera serve solo al confronto.
    assert integrations.sources <= {"bls", "usda"}
    keys = [(row["codice"], row["nutriente"]) for row in rows]
    assert len(keys) == len(set(keys))
    completed = [row["codice"] for row in integrations.completions]
    assert len(completed) == len(set(completed))
    ranked = [row["codice"] for row in integrations.visibility]
    assert len(ranked) == len(set(ranked))
