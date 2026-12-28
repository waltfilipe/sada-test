#!/usr/bin/env python3
"""Refaz as leituras de condução progressiva nos mapas de ações já gravados.

A régua das conduções progressivas mudou em dez/2026 para 15/10/5 m por zona
(`engine.action_insights.is_progressive_carry`); os passes seguem 30/15/10 m. Este
script recalcula, a partir dos jogos que já estão em `data/action-maps/{liga}-{ano}/{ss}.json`,
só o que depende dela no bloco `ins` — `carry_prog_p90`, `carry_prog_m`,
`carry_prog_gain_p90`, `carry_prog_n`, `carry_prog_rec100` e os percentis — sem rodar o
`build_action_maps.py` de novo (que precisa do motor do xPV para não perder o valor dos
passes). Mesmas regras do builder: percentil na família do xPass, referência 450+ min.

Uso: python scripts/apply_carry_rule.py [--dir data/action-maps/serie-a-2026]
Depois: apply_action_aspects.py e build_action_links.py (stats da ficha e ligações).
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))

from engine.action_insights import REF_MINUTES, is_progressive_carry  # noqa: E402

ROOT = SCRIPT_DIR.parent
METRICS = ("carry_prog_p90", "carry_prog_m", "carry_prog_gain_p90", "carry_prog_rec100")


def carry_stats(games: list[dict], minutes: float) -> dict:
    dists: list[float] = []
    gain = 0.0
    for g in games:
        for a in g.get("a") or []:
            if a[0] != "bc" or a[3] is None or a[4] is None:
                continue
            x, y, ex, ey = a[1], a[2], a[3], a[4]
            if is_progressive_carry(x, ex):
                dists.append(math.hypot((ex - x) * 1.05, (ey - y) * 0.68))
                gain += (ex - x) * 1.05
    p90 = 90 / minutes if minutes else 0
    return {
        "carry_prog_p90": round(len(dists) * p90, 2),
        "carry_prog_m": round(sum(dists) / len(dists), 1) if len(dists) >= 8 else None,
        "carry_prog_gain_p90": round(gain * p90, 1),
        "carry_prog_n": len(dists),
    }


def process(folder: Path) -> int:
    blobs: dict[Path, dict] = {}
    for path in folder.glob("*.json"):
        if not path.stem.isdigit():
            continue
        blob = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(blob.get("ins"), dict):
            blobs[path] = blob
    for blob in blobs.values():
        ins = blob["ins"]
        ins.update(carry_stats(blob.get("games") or [], ins.get("min") or 0))
        rec = ins.get("rec_p90")
        if rec and ins.get("min"):
            ins["carry_prog_rec100"] = round(ins["carry_prog_p90"] / rec * 100, 2)
        elif "carry_prog_rec100" in ins:
            ins["carry_prog_rec100"] = None
    stats = [b["ins"] for b in blobs.values()]
    for fam in {s.get("fam") for s in stats}:
        ref = [s for s in stats if s.get("fam") == fam and (s.get("min") or 0) >= REF_MINUTES]
        for m in METRICS:
            vals = [s[m] for s in ref if s.get(m) is not None]
            for s in stats:
                if s.get("fam") != fam:
                    continue
                pct = s.setdefault("pct", {})
                if s.get(m) is None or len(vals) < 8:
                    pct.pop(m, None)
                    continue
                below = sum(1 for v in vals if v < s[m])
                ties = sum(1 for v in vals if v == s[m])
                pct[m] = int(round((below + 0.5 * ties) / len(vals) * 100))
    for path, blob in blobs.items():
        path.write_text(json.dumps(blob, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return len(blobs)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", action="append", type=Path)
    args = ap.parse_args()
    folders = args.dir or sorted(p for p in (ROOT / "data" / "action-maps").iterdir() if p.is_dir())
    for folder in folders:
        print(f"{folder.name}: {process(folder)} atletas")


if __name__ == "__main__":
    main()
