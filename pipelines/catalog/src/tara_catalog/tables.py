"""Lettura delle tabelle che integrano e controllano CIQUAL: BLS, Svizzera e USDA.

Ogni lettore restituisce la stessa forma: valori per 100 g nei nutrienti di Tara, con la
confidenza ricavata dall'origine dichiarata. Un valore assente resta assente, mai zero.
"""

from __future__ import annotations

import csv
import io
import json
import re
import tomllib
import zipfile
from collections.abc import Callable, Container, Iterable, Iterator
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import IO, Any

from openpyxl import load_workbook

from tara_catalog.fetch import DATA_DIR

MAPPING_PATH = DATA_DIR / "mappatura_tabelle.toml"
BLS_SHEET = "BLS_4_0_Daten_2025_DE.xlsx"
MISSING = {"", "-", "nd", "none"}
TRACE = re.compile(r"^(<.*|tr\.?)$", re.IGNORECASE)
SALT_PER_SODIUM_MG = Decimal("0.0025")


class TableFormatError(ValueError):
    """La tabella non ha la forma attesa: colonna sparita o valore illeggibile."""


@dataclass(frozen=True)
class TableValue:
    amount: Decimal
    confidence: float
    independent: bool = True
    """Falso se la tabella dichiara di averlo preso da CIQUAL: non può confermarlo."""


@dataclass(frozen=True)
class TableFood:
    source: str
    code: str
    name: str
    lang: str
    nutrients: dict[str, TableValue]

    def to_json(self) -> dict[str, Any]:
        return {
            "source": self.source,
            "source_code": self.code,
            "name": self.name,
            "lang": self.lang,
            "nutrients": {
                code: {
                    "amount": format(value.amount, "f"),
                    "confidence": value.confidence,
                    "independent": value.independent,
                }
                for code, value in sorted(self.nutrients.items())
            },
        }

    @classmethod
    def from_json(cls, row: dict[str, Any]) -> TableFood:
        return cls(
            source=row["source"],
            code=row["source_code"],
            name=row["name"],
            lang=row["lang"],
            nutrients={
                code: TableValue(Decimal(v["amount"]), v["confidence"], v["independent"])
                for code, v in row["nutrients"].items()
            },
        )


def load_table_mapping(path: Path = MAPPING_PATH) -> dict[str, Any]:
    return tomllib.loads(path.read_text(encoding="utf-8"))


def load_snapshot(path: Path) -> dict[str, TableFood]:
    foods = (
        TableFood.from_json(json.loads(line))
        for line in path.read_text(encoding="utf-8").splitlines()
    )
    return {food.code: food for food in foods}


def parse_amount(raw: object) -> tuple[Decimal, bool] | None:
    """(valore, è una traccia); None se il valore manca."""
    text = "" if raw is None else str(raw).strip()
    if text.casefold() in MISSING:
        return None
    if TRACE.match(text):
        return Decimal(0), True
    try:
        amount = Decimal(text)
    except InvalidOperation as error:
        raise TableFormatError(f"valore illeggibile: {text!r}") from error
    if not amount.is_finite() or amount < 0:
        raise TableFormatError(f"valore fuori intervallo: {text!r}")
    # I fogli di calcolo danno numeri binari: quattro decimali bastano a ogni unità.
    return round(amount, 4).normalize() + Decimal(0), False


def _rows(file: Path | IO[bytes]) -> Iterator[tuple[Any, ...]]:
    workbook = load_workbook(file, read_only=True, data_only=True)
    try:
        yield from workbook.worksheets[0].iter_rows(values_only=True)
    finally:
        workbook.close()


def _columns(header: list[str], wanted: dict[str, str]) -> dict[str, int]:
    missing = [title for title in wanted.values() if title not in header]
    if missing:
        raise TableFormatError(f"colonne non trovate: {', '.join(missing)}")
    return {nutrient: header.index(title) for nutrient, title in wanted.items()}


def read_bls(archive: Path, mapping: dict[str, Any]) -> list[TableFood]:
    """Ogni nutriente ha tre colonne: valore, origine del dato e riferimento."""
    confidence: dict[str, float] = mapping["bls"]["confidenza"]
    trace: float = mapping["comune"]["tracce"]
    with zipfile.ZipFile(archive) as z:
        name = next((n for n in z.namelist() if n.endswith(BLS_SHEET)), None)
        if name is None:
            raise TableFormatError(f"{BLS_SHEET} non è nell'archivio")
        rows = _rows(io.BytesIO(z.read(name)))
    # "K Kalium [mg/100g]" → "K"; le colonne senza unità sono origine e riferimento.
    header = [str(t).split(" ")[0] if "[" in str(t) else "" for t in next(rows)]
    columns = _columns(header, mapping["bls"]["nutrienti"])
    foods = []
    for row in rows:
        values = {}
        for nutrient, i in columns.items():
            parsed = parse_amount(row[i])
            if parsed is None:
                continue
            amount, is_trace = parsed
            origin = str(row[i + 1])
            if origin not in confidence:
                raise TableFormatError(f"{row[0]}, {nutrient}: origine sconosciuta {origin!r}")
            values[nutrient] = TableValue(
                amount,
                round(confidence[origin] * (trace if is_trace else 1), 4),
                independent="ciqual" not in str(row[i + 2]).casefold(),
            )
        foods.append(TableFood("bls", str(row[0]), str(row[2]).strip(), "en", values))
    return foods


def read_swiss(workbook: Path, mapping: dict[str, Any]) -> list[TableFood]:
    confidence: float = mapping["svizzera"]["confidenza"]["predefinita"]
    trace: float = mapping["comune"]["tracce"]
    rows = _rows(workbook)
    for row in rows:
        header = [" ".join(str(title).split()) for title in row]
        if header[0] == "ID":
            break
    else:
        raise TableFormatError("riga dei titoli non trovata")
    columns = _columns(header, mapping["svizzera"]["nutrienti"])
    name_column = header.index("Nome")
    foods = []
    for row in rows:
        if row[0] is None:
            continue
        values = {}
        for nutrient, i in columns.items():
            if (parsed := parse_amount(row[i])) is not None:
                amount, is_trace = parsed
                values[nutrient] = TableValue(
                    amount, round(confidence * (trace if is_trace else 1), 4)
                )
        foods.append(
            TableFood("svizzera", str(row[0]), str(row[name_column]).strip(), "it", values)
        )
    return foods


def read_usda(archive: Path, mapping: dict[str, Any], codes: Container[str]) -> list[TableFood]:
    """Solo gli alimenti richiesti: la tabella intera non serve."""
    confidence: float = mapping["usda"]["confidenza"]["predefinita"]
    nutrient_of = {usda: ours for ours, usda in mapping["usda"]["nutrienti"].items()}
    with zipfile.ZipFile(archive) as z:
        names = {
            row["fdc_id"]: row["description"]
            for row in _csv(z, "/food.csv")
            if row["fdc_id"] in codes
        }
        amounts: dict[str, dict[str, Decimal]] = {code: {} for code in names}
        for row in _csv(z, "/food_nutrient.csv"):
            nutrient = nutrient_of.get(row["nutrient_id"])
            if row["fdc_id"] in names and nutrient is not None:
                parsed = parse_amount(row["amount"])
                if parsed is not None:
                    amounts[row["fdc_id"]][nutrient] = parsed[0]
    foods = []
    for code, name in names.items():
        values = amounts[code]
        # Carboidrati "per differenza": senza le fibre note non si sanno i disponibili.
        total = values.pop("carbs_g", None)
        if total is not None and "fiber_g" in values:
            values["carbs_g"] = max(total - values["fiber_g"], Decimal(0))
        if "sodium_mg" in values:
            values["salt_g"] = round(values["sodium_mg"] * SALT_PER_SODIUM_MG, 4)
        foods.append(
            TableFood(
                "usda", code, name, "en", {k: TableValue(v, confidence) for k, v in values.items()}
            )
        )
    return foods


def _csv(archive: zipfile.ZipFile, suffix: str) -> Iterator[dict[str, str]]:
    name = next((n for n in archive.namelist() if n.endswith(suffix)), None)
    if name is None:
        raise TableFormatError(f"{suffix} non è nell'archivio")
    with archive.open(name) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8", newline=""))


Reader = Callable[[Path, dict[str, Any], Container[str]], Iterable[TableFood]]
READERS: dict[str, Reader] = {
    "bls": lambda path, mapping, _: read_bls(path, mapping),
    "svizzera": lambda path, mapping, _: read_swiss(path, mapping),
    "usda": read_usda,
}
