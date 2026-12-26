"""Le traduzioni versionate in data/traduzioni.jsonl, da cui dipende il catalogo intero."""

from __future__ import annotations

import json
from pathlib import Path

from tara_catalog.review import load_reviewed
from tara_catalog.translate import TRANSLATIONS, current_records
from tara_catalog.translation import PROMPT_VERSION

CIQUAL_FOODS = 3484
"""Alimenti di CIQUAL 2025: una versione nuova della tabella cambia questo numero."""


def configured_model() -> str:
    example = (Path(__file__).resolve().parents[1] / ".env.example").read_text(encoding="utf-8")
    [line] = [line for line in example.splitlines() if line.startswith("TARA_AI_MODEL=")]
    return line.removeprefix("TARA_AI_MODEL=")


def test_every_ciqual_food_has_a_current_translation() -> None:
    records = current_records(configured_model())

    assert len(records) == CIQUAL_FOODS
    assert all(record["name_it"].strip() for record in records)
    assert load_reviewed().keys() <= {record["source_code"] for record in records}


def test_the_file_keeps_only_the_translations_in_use() -> None:
    rows = [json.loads(line) for line in TRANSLATIONS.read_text(encoding="utf-8").splitlines()]

    assert len(rows) == CIQUAL_FOODS
    assert {(row["model"], row["prompt_version"]) for row in rows} == {
        (configured_model(), PROMPT_VERSION)
    }
