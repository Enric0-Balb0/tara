"""Costruisce lo snapshot normalizzato di una fonte del catalogo.

    uv run python -m tara_catalog.build ciqual

Legge data/raw/ciqual-2025/ (scaricata con `tara_catalog.fetch`) e scrive in
data/build/ciqual-2025/:
- alimenti.jsonl: un alimento per riga, con nomi originali, gruppi e nutrienti di Tara;
- report.json: copertura per nutriente, tracce e valori sotto il limite, ripieghi usati.

Le tabelle che integrano CIQUAL (`build bls`, `build svizzera`, `build usda`) hanno uno
snapshot loro, data/build/<cartella>/tabella.jsonl: lo leggono il confronto e l'export.

Lo snapshot è l'ingresso della traduzione (nomi italiani, stato) e del caricamento nel
database; si rigenera, non si modifica a mano.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Sequence
from pathlib import Path

from tara_catalog.ciqual import CiqualFiles, NormalizedTable, load_mapping, normalize, read_ciqual
from tara_catalog.fetch import DATA_DIR, RAW_DIR, load_sources
from tara_catalog.integrate import load_integrations
from tara_catalog.tables import READERS, TableFood, load_snapshot, load_table_mapping

BUILD_DIR = DATA_DIR / "build"
DESCRIPTION = "Costruisce lo snapshot normalizzato di una fonte del catalogo."


def build_ciqual(raw_folder: Path, out_folder: Path) -> NormalizedTable:
    table = normalize(read_ciqual(CiqualFiles.in_folder(raw_folder)), load_mapping())
    out_folder.mkdir(parents=True, exist_ok=True)
    with (out_folder / "alimenti.jsonl").open("w", encoding="utf-8", newline="\n") as f:
        for food in table.foods:
            f.write(json.dumps(food.to_json(), ensure_ascii=False, sort_keys=True) + "\n")
    (out_folder / "report.json").write_text(
        json.dumps(table.report, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return table


def table_path(source: str, build_dir: Path = BUILD_DIR) -> Path:
    return build_dir / load_sources()[source].folder / "tabella.jsonl"


def build_table(source: str, raw_file: Path, out: Path) -> int:
    foods = READERS[source](raw_file, load_table_mapping(), load_integrations().codes(source))
    out.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with out.open("w", encoding="utf-8", newline="\n") as f:
        for food in foods:
            f.write(json.dumps(food.to_json(), ensure_ascii=False, sort_keys=True) + "\n")
            count += 1
    return count


def load_table(source: str, build_dir: Path = BUILD_DIR) -> dict[str, TableFood]:
    path = table_path(source, build_dir)
    if not path.exists():
        raise SystemExit(
            f"manca {path}: lancia `tara_catalog.fetch {source}` e `tara_catalog.build {source}`"
        )
    return load_snapshot(path)


def summary(table: NormalizedTable) -> str:
    report = table.report
    lines = [f"alimenti: {report['foods']}", "copertura per nutriente:"]
    for nutrient, coverage in report["coverage"].items():
        fallback = report["fallbacks"].get(nutrient, 0)
        extra = f" (di cui {fallback} da codice di ripiego)" if fallback else ""
        lines.append(f"  {nutrient:<14} {coverage['share']:>6.1%}  {coverage['foods']:>5}{extra}")
    kinds = ", ".join(f"{kind}: {count}" for kind, count in sorted(report["kinds"].items()))
    lines.append(f"valori per tipo: {kinds}")
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=DESCRIPTION)
    parser.add_argument("source", choices=["ciqual", *READERS])
    args = parser.parse_args(argv)
    if args.source != "ciqual":
        source = load_sources()[args.source]
        out = table_path(args.source)
        count = build_table(args.source, RAW_DIR / source.folder / source.files[0].name, out)
        print(f"alimenti: {count}\nscritto in {out}")
        return
    folder = load_sources()["ciqual"].folder
    table = build_ciqual(RAW_DIR / folder, BUILD_DIR / folder)
    print(summary(table))
    print(f"scritto in {BUILD_DIR / folder}")


if __name__ == "__main__":
    main()
