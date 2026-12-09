#!/usr/bin/env python3
"""Corrige o birth_year das temporadas arquivadas das séries A/B/C (2022–2025).

As planilhas wyscout/historical/serie-* foram exportadas em 2025: o "Idade" do
Wyscout é a idade nessa data, mas o loader calculava `2026 - Idade`, e o
birth_year saía +1 (e +2 para quem ainda não tinha feito aniversário). Isso
travava o casamento com o SofaScore (diferença ≥2 é vetada) e a identidade.

O builder já usa a referência certa (build_historical_seasons.HIST_AGE_REFERENCE_YEAR).
Este script corrige os snapshots gerados antes: birth_year −1 em players.json,
family-*.json e profiles/, e grava `birth_year_reference` no meta.json. Com a
marca presente, a temporada é pulada (idempotente).

Calibração: idade + nascimento SofaScore do mesmo atleta dá o ano da exportação
(2025 em 49–95% das linhas dessas temporadas; estaduais e 2026 = 2026).

  python scripts/fix_archived_birth_year.py [--dry-run]
Depois: stamp_sofascore_ids.py + cadeia 2–5 (sem o passo 1, para manter os person_key).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from build_historical_seasons import HIST_AGE_REFERENCE_YEAR  # noqa: E402
from engine.json_util import dumps_json  # noqa: E402

DATA = ROOT / "data"
LEAGUES = ("serie-a", "serie-b", "serie-c")
SEASONS = ("2022", "2023", "2024", "2025")
OLD_REFERENCE = 2026


def rows_files(directory: Path) -> list[Path]:
    files = [directory / "players.json", *sorted(directory.glob("family-*.json"))]
    if (directory / "profiles").is_dir():
        files += sorted((directory / "profiles").glob("*.json"))
    return [f for f in files if f.exists()]


def rows_of(blob) -> list[dict]:
    if isinstance(blob, list):
        return blob
    if isinstance(blob, dict) and isinstance(blob.get("players"), list):
        return blob["players"]
    if isinstance(blob, dict) and blob.get("player_id"):
        return [blob]
    return []


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    shift = OLD_REFERENCE - HIST_AGE_REFERENCE_YEAR
    if shift <= 0:
        print("nada a corrigir")
        return 0
    for league in LEAGUES:
        for season in SEASONS:
            directory = DATA / league / "seasons" / season
            meta_path = directory / "meta.json"
            if not meta_path.exists():
                continue
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if meta.get("birth_year_reference") == HIST_AGE_REFERENCE_YEAR:
                print(f"[{league} {season}] já corrigida")
                continue
            changed = 0
            for path in rows_files(directory):
                blob = json.loads(path.read_text(encoding="utf-8"))
                dirty = False
                for row in rows_of(blob):
                    by = row.get("birth_year")
                    if isinstance(by, (int, float)) and by:
                        row["birth_year"] = int(by) - shift
                        dirty = True
                        if path.name == "players.json":
                            changed += 1
                if dirty and not args.dry_run:
                    path.write_text(dumps_json(blob), encoding="utf-8")
            meta["birth_year_reference"] = HIST_AGE_REFERENCE_YEAR
            if not args.dry_run:
                meta_path.write_text(dumps_json(meta), encoding="utf-8")
            print(f"[{league} {season}] birth_year −{shift} em {changed} linhas")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
