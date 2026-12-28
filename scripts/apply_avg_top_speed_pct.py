#!/usr/bin/env python3
"""Percentil e posição da velocidade máxima média (GPS) nas linhas já publicadas.

`engine/sofascore_run.py` passou a gravar `percentiles.avg_top_speed` e
`ranks.avg_top_speed` (mesmo pool dos outros números do GPS: mesma posição, 270+ min,
só quem tem a média — 3+ jogos de 45+ min). Este script refaz a conta a partir do bloco
`physical_run` que já está nas linhas, sem rodar a coleta de novo: cada pasta de liga
(raiz e `seasons/<ano>`) é um pool. Mantém o estilo de cada JSON.

Uso: python scripts/apply_avg_top_speed_pct.py [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pandas as pd

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from engine.normalize import percentile_rank  # noqa: E402
from engine.sofascore_run import MIN_POOL_MINUTES  # noqa: E402

DATA = ROOT / "data"


def _read(path: Path):
    text = path.read_text(encoding="utf-8")
    return json.loads(text), text


def _write_like(path: Path, payload, original: str) -> None:
    probe = original.lstrip("\ufeff")
    if probe[:2] in ("{\n", "[\n") or probe[:3] in ("{\r\n", "[\r\n"):
        text = json.dumps(payload, ensure_ascii=False, indent=2)
    else:
        text = json.dumps(payload, ensure_ascii=False, separators=(", ", ": ") if '": ' in probe[:400] else (",", ":"))
    if original.endswith("\n"):
        text += "\n"
    path.write_bytes(text.encode("utf-8"))


def _rows(doc):
    if isinstance(doc, dict) and "players" in doc:
        return doc["players"]
    return doc if isinstance(doc, list) else []


def league_dirs() -> list[Path]:
    out = []
    for path in sorted({p.parent for p in DATA.rglob("family-*.json")}):
        if "heatmaps" in path.parts or "action-maps" in path.parts:
            continue
        out.append(path)
    return out


def compute(folder: Path) -> dict[str, tuple[float, int]]:
    runs: dict[str, dict] = {}
    for fam in folder.glob("family-*.json"):
        for row in _rows(_read(fam)[0]):
            run = row.get("physical_run")
            if isinstance(run, dict) and row.get("player_id"):
                runs.setdefault(str(row["player_id"]), run)
    frame = pd.DataFrame(
        [
            {"pid": pid, "pos": run.get("position_pool") or "", "min": run.get("minutes") or 0, "avg": run.get("avg_top_speed")}
            for pid, run in runs.items()
        ]
    )
    if frame.empty:
        return {}
    frame["avg"] = pd.to_numeric(frame["avg"], errors="coerce")
    pool = frame[(frame["min"] >= MIN_POOL_MINUTES) & frame["avg"].notna()]
    out: dict[str, tuple[float, int]] = {}
    for _, group in pool.groupby("pos"):
        pct = percentile_rank(group["avg"], ascending=True)
        rank = group["avg"].rank(method="min", ascending=False)
        for idx in group.index:
            out[group.at[idx, "pid"]] = (round(float(pct.loc[idx]), 1), int(rank.loc[idx]) if len(group) > 1 else 1)
    return out


def patch_row(row: dict, values: dict[str, tuple[float, int]]) -> bool:
    run = row.get("physical_run")
    if not isinstance(run, dict):
        return False
    hit = values.get(str(row.get("player_id")))
    pcts = run.setdefault("percentiles", {})
    ranks = run.setdefault("ranks", {})
    before = (pcts.get("avg_top_speed"), ranks.get("avg_top_speed"))
    if hit:
        pcts["avg_top_speed"], ranks["avg_top_speed"] = hit
    else:
        pcts.pop("avg_top_speed", None)
        ranks.pop("avg_top_speed", None)
    return before != (pcts.get("avg_top_speed"), ranks.get("avg_top_speed"))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    total = 0
    for folder in league_dirs():
        values = compute(folder)
        if not values:
            continue
        files = [*folder.glob("family-*.json"), folder / "players.json"]
        profiles = folder / "profiles"
        if profiles.is_dir():
            files += [profiles / f"{pid}.json" for pid in values]
        changed = 0
        for path in files:
            if not path.is_file():
                continue
            doc, original = _read(path)
            rows = [doc] if isinstance(doc, dict) and "player_id" in doc else _rows(doc)
            dirty = False
            for row in rows:
                if isinstance(row, dict) and patch_row(row, values):
                    dirty = True
            if dirty:
                changed += 1
                if not args.dry_run:
                    _write_like(path, doc, original)
        total += len(values)
        print(f"{folder.relative_to(DATA)}: {len(values)} atletas com percentil · {changed} arquivos")
    print(f"total: {total}")


if __name__ == "__main__":
    main()
