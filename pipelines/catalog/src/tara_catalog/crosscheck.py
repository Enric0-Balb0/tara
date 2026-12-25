"""Confronta CIQUAL con BLS e con la tabella svizzera, per trovare i valori sbagliati.

    uv run python -m tara_catalog.crosscheck

Il codice di affidabilità di CIQUAL non basta: il tuorlo d'uovo 2025 ha minerali di 3–9
volte troppo bassi con il codice migliore, A. Per ogni alimento si cerca quello
corrispondente nelle altre due tabelle (nome, stato e macro vicini) e si segnala un valore
quando entrambe lo smentiscono e concordano tra loro.

Scrive data/build/ciqual-2025/confronto.csv. È un aiuto alla revisione, non una sentenza:
gli abbinamenti si rileggono a mano, e le decisioni stanno in data/correzioni.csv e
data/in_dubbio.csv. Le righe già decise hanno la colonna "deciso".
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from tara_catalog.build import load_table
from tara_catalog.export import CATALOG
from tara_catalog.integrate import Integrations, load_integrations
from tara_catalog.tables import TableFood

DESCRIPTION = "Confronta CIQUAL con BLS e con la tabella svizzera."
REPORT = CATALOG.with_name("confronto.csv")
COLUMNS = (
    "codice",
    "nome",
    "stato",
    "nutriente",
    "ciqual",
    "confidenza",
    "bls",
    "nome_bls",
    "svizzera",
    "nome_svizzera",
    "deciso",
)

FAR = 0.5
"""Scarto relativo oltre il quale una tabella smentisce CIQUAL."""
AGREE = 0.35
"""Scarto relativo entro il quale due tabelle concordano."""
MIN_NAME = 0.5
NEGLIGIBLE = {
    "sodium_mg": 60,
    "potassium_mg": 40,
    "calcium_mg": 25,
    "magnesium_mg": 5,
    "phosphorus_mg": 30,
    "iron_mg": 0.6,
    "zinc_mg": 0.5,
    "vit_a_ug": 60,
    "vit_d_ug": 1,
    "vit_e_mg": 1,
    "vit_c_mg": 6,
    "vit_b12_ug": 0.4,
    "folate_ug": 25,
}
"""Nutrienti confrontati, con la differenza per 100 g sotto la quale lo scarto non conta."""

MACROS = {"protein_g": 3, "fat_g": 3, "carbs_g": 5, "water_g": 6}
MACRO_SLACK = 0.15
STOPWORDS = {
    # Articoli, preposizioni e parole che non distinguono un alimento.
    "en": frozenset(
        {"a", "all", "and", "average", "dry", "fat", "food", "for", "from", "g", "in", "matter"}
        | {"no", "of", "or", "plain", "style", "the", "to", "type", "types", "with", "without"}
    ),
    "it": frozenset(
        {"a", "aggiunta", "aggiunti", "al", "alla", "con", "d", "da", "del", "della", "di", "e"}
        | {"grassi", "il", "in", "l", "la", "le", "lo", "media", "naturale", "o", "sale", "senza"}
    ),
}
RAW = re.compile(r"\braw\b|\bcrud", re.IGNORECASE)
COOKED = re.compile(
    r"cooked|boiled|roast|fried|grilled|baked|steam|cott[oaie]\b|bollit|vapore|padella",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class _Indexed:
    food: TableFood
    words: frozenset[str]
    state: str | None
    amounts: dict[str, float]


def words(text: str, lang: str) -> frozenset[str]:
    """Parole del nome senza articoli e, alla buona, senza singolare e plurale."""
    found = set()
    for word in re.findall(r"[^\W\d_]+", text.casefold()):
        if word in STOPWORDS[lang]:
            continue
        if lang == "en":
            word = re.sub(r"(?<=\w{3})s$", "", re.sub(r"ies$", "y", word))
        elif len(word) > 4:
            word = word[:-1]
        found.add(word)
    return frozenset(found)


def named_state(name: str) -> str | None:
    if RAW.search(name):
        return "raw"
    return "cooked" if COOKED.search(name) else None


def macro_distance(a: Mapping[str, float], b: Mapping[str, float]) -> float | None:
    """1 = al limite della tolleranza; None se i macro in comune sono meno di tre."""
    distances = [
        abs(a[code] - b[code]) / (slack + MACRO_SLACK * max(a[code], b[code]))
        for code, slack in MACROS.items()
        if code in a and code in b
    ]
    return max(distances) if len(distances) >= 3 else None


def index(foods: Iterable[TableFood]) -> list[_Indexed]:
    return [
        _Indexed(
            food,
            words(food.name, food.lang),
            named_state(food.name),
            {code: float(value.amount) for code, value in food.nutrients.items()},
        )
        for food in foods
    ]


def best_match(
    name: str, lang: str, state: str, amounts: Mapping[str, float], table: list[_Indexed]
) -> TableFood | None:
    wanted = words(name, lang)
    best: tuple[float, TableFood] | None = None
    for candidate in table:
        shared = len(wanted & candidate.words)
        if not shared or shared / len(wanted | candidate.words) < MIN_NAME:
            continue
        if state != "not_applicable" and candidate.state not in (None, state):
            continue
        distance = macro_distance(amounts, candidate.amounts)
        if distance is None or distance > 1:
            continue
        score = shared / len(wanted | candidate.words) - 0.2 * distance
        if best is None or score > best[0]:
            best = (score, candidate.food)
    return best[1] if best else None


def _gap(a: float, b: float) -> float:
    return abs(a - b) / max(a, b) if max(a, b) > 0 else 0.0


def contradicted(nutrient: str, value: float, first: float, second: float) -> bool:
    """Le due tabelle concordano tra loro e smentiscono il valore."""
    return _gap(first, second) <= AGREE and all(
        abs(value - other) > NEGLIGIBLE[nutrient] and _gap(value, other) > FAR
        for other in (first, second)
    )


def crosscheck(
    entries: Iterable[dict[str, Any]],
    bls: Iterable[TableFood],
    swiss: Iterable[TableFood],
    integrations: Integrations,
) -> tuple[list[dict[str, str]], int]:
    """Le righe segnalate e il numero di alimenti trovati in entrambe le tabelle."""
    bls_index, swiss_index = index(bls), index(swiss)
    decided = {
        **{(row["codice"], row["nutriente"]): "corretto" for row in integrations.corrections},
        **{(row["codice"], row["nutriente"]): "in dubbio" for row in integrations.doubtful},
    }
    rows, compared = [], 0
    for entry in entries:
        amounts = {code: float(v["amount"]) for code, v in entry["nutrients"].items()}
        english = next((n["name"] for n in entry["names"] if n["lang"] == "en"), None)
        if english is None:
            continue
        german = best_match(english, "en", entry["state"], amounts, bls_index)
        helvetic = best_match(entry["name"], "it", entry["state"], amounts, swiss_index)
        if german is None or helvetic is None:
            continue
        compared += 1
        for nutrient in NEGLIGIBLE:
            a, b = german.nutrients.get(nutrient), helvetic.nutrients.get(nutrient)
            if nutrient not in amounts or a is None or b is None or not a.independent:
                continue
            if contradicted(nutrient, amounts[nutrient], float(a.amount), float(b.amount)):
                row = (
                    entry["source_code"],
                    entry["name"],
                    entry["state"],
                    nutrient,
                    entry["nutrients"][nutrient]["amount"],
                    str(entry["nutrients"][nutrient]["confidence"]),
                    format(a.amount, "f"),
                    german.name,
                    format(b.amount, "f"),
                    helvetic.name,
                    decided.get((entry["source_code"], nutrient), ""),
                )
                rows.append(dict(zip(COLUMNS, row, strict=True)))
    return rows, compared


def main(argv: Sequence[str] | None = None) -> None:
    argparse.ArgumentParser(description=DESCRIPTION).parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    entries = [json.loads(line) for line in CATALOG.read_text(encoding="utf-8").splitlines()]
    rows, compared = crosscheck(
        [entry for entry in entries if entry["source"] == "ciqual"],
        load_table("bls").values(),
        load_table("svizzera").values(),
        load_integrations(),
    )
    write_report(rows, REPORT)
    open_rows = sum(not row["deciso"] for row in rows)
    print(f"alimenti trovati in entrambe le tabelle: {compared}")
    print(f"valori smentiti da entrambe: {len(rows)}, da decidere: {open_rows}")
    print(f"scritto in {REPORT}")


def write_report(rows: list[dict[str, str]], path: Path) -> None:
    # BOM e punto e virgola: Excel in italiano apre il file senza importazione guidata.
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS, delimiter=";")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
