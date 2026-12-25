"""Integrazioni del catalogo: alimenti aggiunti, valori corretti e valori in dubbio.

Cinque elenchi versionati, scritti e riletti a mano:
- data/aggiunte.csv: alimenti che CIQUAL non ha, presi da BLS o USDA con il nome italiano;
- data/correzioni.csv: valori di CIQUAL sbagliati o mancanti, sostituiti con quelli di
  un'altra tabella, citata riga per riga;
- data/completamenti.csv: alimenti di CIQUAL a cui mancano minerali, ciascuno con lo stesso
  alimento di un'altra tabella. Riempie solo i minerali assenti, non sostituisce mai;
- data/ricerca.csv: alimenti di nicchia, in fondo alla ricerca o nascosti. Restano nel
  catalogo: diari e ricette possono citarli;
- data/in_dubbio.csv: valori poco credibili ma non corretti, di CIQUAL o degli alimenti
  aggiunti. Restano come li pubblica la fonte, con confidenza bassa: chi riempie valori in
  automatico li può scartare.

Nessun numero si scrive a mano: gli elenchi dicono da dove prenderlo.
"""

from __future__ import annotations

import csv
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from tara_catalog.fetch import DATA_DIR
from tara_catalog.tables import TableFood, TableValue

ADDITIONS_PATH = DATA_DIR / "aggiunte.csv"
CORRECTIONS_PATH = DATA_DIR / "correzioni.csv"
COMPLETIONS_PATH = DATA_DIR / "completamenti.csv"
DOUBTFUL_PATH = DATA_DIR / "in_dubbio.csv"
VISIBILITY_PATH = DATA_DIR / "ricerca.csv"
DOUBTFUL_CONFIDENCE = 0.25
COMPLETED_NUTRIENTS = (
    "potassium_mg",
    "magnesium_mg",
    "phosphorus_mg",
    "calcium_mg",
    "zinc_mg",
    "iron_mg",
)
"""Solo minerali: energia e macro devono restare di una tabella sola per tornare tra loro, il
sodio dipende dal sale aggiunto e le vitamine da cottura e arricchimento."""
NORMAL = "normal"
VISIBILITIES = ("low", "hidden")
"""In fondo ai risultati, o fuori dalla ricerca."""
STATES = ("raw", "cooked", "not_applicable")

Tables = Mapping[str, Mapping[str, TableFood]]
"""Fonte → codice → alimento."""


class IntegrationError(ValueError):
    """Un elenco cita un alimento o un valore che non esiste."""


@dataclass(frozen=True)
class Integrations:
    additions: tuple[dict[str, str], ...] = ()
    corrections: tuple[dict[str, str], ...] = ()
    doubtful: tuple[dict[str, str], ...] = ()
    completions: tuple[dict[str, str], ...] = ()
    visibility: tuple[dict[str, str], ...] = ()

    def codes(self, source: str) -> frozenset[str]:
        """I codici che servono di una fonte."""
        return frozenset(
            [row["codice"] for row in self.additions if row["fonte"] == source]
            + [
                row["codice_fonte"]
                for row in (*self.corrections, *self.completions)
                if row["fonte"] == source
            ]
        )

    @property
    def sources(self) -> frozenset[str]:
        return frozenset(
            row["fonte"] for row in (*self.additions, *self.corrections, *self.completions)
        )


def load_integrations(
    additions: Path = ADDITIONS_PATH,
    corrections: Path = CORRECTIONS_PATH,
    doubtful: Path = DOUBTFUL_PATH,
    completions: Path = COMPLETIONS_PATH,
    visibility: Path = VISIBILITY_PATH,
) -> Integrations:
    return Integrations(*map(_read, (additions, corrections, doubtful, completions, visibility)))


def _read(path: Path) -> tuple[dict[str, str], ...]:
    with path.open(encoding="utf-8", newline="") as f:
        return tuple(csv.DictReader(f))


def added_entries(integrations: Integrations, tables: Tables) -> list[dict[str, Any]]:
    """Gli alimenti aggiunti, nella forma di catalogo.jsonl."""
    entries = []
    for row in integrations.additions:
        food = _food(tables, row["fonte"], row["codice"])
        if row["stato"] not in STATES:
            raise IntegrationError(f"{row['nome']}: stato sconosciuto {row['stato']!r}")
        names = [row["nome"], *filter(None, row["alias"].split("|"))]
        entries.append(
            {
                "source": food.source,
                "source_code": food.code,
                "name": row["nome"],
                "state": row["stato"],
                "cooking": row["cottura"] or None,
                "names": [
                    *({"lang": "it", "name": name, "origin": "reviewed"} for name in names),
                    {"lang": food.lang, "name": food.name, "origin": "source"},
                ],
                "nutrients": {
                    code: _value(value) for code, value in sorted(food.nutrients.items())
                },
            }
        )
    return entries


def amend(entries: list[dict[str, Any]], integrations: Integrations, tables: Tables) -> None:
    """Applica correzioni, completamenti e dubbi, sul posto. I dubbi valgono anche per gli
    alimenti aggiunti: i codici delle fonti non si sovrappongono."""
    by_code = {entry["source_code"]: entry for entry in entries}
    for row in integrations.corrections:
        food = _food(tables, row["fonte"], row["codice_fonte"])
        value = food.nutrients.get(row["nutriente"])
        if value is None:
            raise IntegrationError(f"{food.source} {food.code} non ha {row['nutriente']}")
        nutrients = _nutrients(by_code, row)
        nutrients[row["nutriente"]] = _value(value)
    for row in integrations.completions:
        food = _food(tables, row["fonte"], row["codice_fonte"])
        nutrients = _nutrients(by_code, row)
        missing = {
            code: _value(food.nutrients[code])
            for code in COMPLETED_NUTRIENTS
            if code not in nutrients and code in food.nutrients
        }
        if not missing:
            raise IntegrationError(
                f"alimento {row['codice']} non riceve niente da {food.source} {food.code}"
            )
        nutrients.update(missing)
    for row in integrations.doubtful:
        current = _nutrients(by_code, row).get(row["nutriente"])
        if current is None:
            raise IntegrationError(f"alimento {row['codice']} non ha {row['nutriente']}")
        current["confidence"] = min(current["confidence"], DOUBTFUL_CONFIDENCE)


def set_visibility(entries: list[dict[str, Any]], integrations: Integrations) -> None:
    """Segna su ogni alimento quanto è visibile nella ricerca, sul posto."""
    by_code = {entry["source_code"]: entry for entry in entries}
    for entry in entries:
        entry["search_visibility"] = NORMAL
    for row in integrations.visibility:
        if row["visibilita"] not in VISIBILITIES:
            raise IntegrationError(f"{row['nome']}: visibilità sconosciuta {row['visibilita']!r}")
        if row["codice"] not in by_code:
            raise IntegrationError(f"alimento {row['codice']} non è nel catalogo")
        by_code[row["codice"]]["search_visibility"] = row["visibilita"]


def _nutrients(by_code: dict[str, dict[str, Any]], row: dict[str, str]) -> dict[str, Any]:
    if row["codice"] not in by_code:
        raise IntegrationError(f"alimento {row['codice']} non è nel catalogo")
    nutrients: dict[str, Any] = by_code[row["codice"]]["nutrients"]
    return nutrients


def _food(tables: Tables, source: str, code: str) -> TableFood:
    try:
        return tables[source][code]
    except KeyError as error:
        raise IntegrationError(f"{source} {code} non trovato: rigenera la tabella") from error


def _value(value: TableValue) -> dict[str, Any]:
    return {
        "amount": format(value.amount, "f"),
        "provenance": "reference",
        "confidence": value.confidence,
    }
