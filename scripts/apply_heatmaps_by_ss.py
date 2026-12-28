#!/usr/bin/env python3
"""Mapa de calor pelo id SofaScore carimbado (Série A e B, temporada corrente).

`apply_heatmaps_to_site.py` casa o heatmap por nome + clube do CSV defensivo; atleta
transferido no meio da temporada (clube Wyscout = clube atual, SofaScore = clube da
competição) fica sem mapa mesmo com o `sofascore_id` carimbado pelo
`stamp_sofascore_ids.py` (passe de transferência). Este script só **preenche** linhas
com `sofascore_id` e sem heatmap: lê `{ss}.json` da coleta do sofascore-download,
embute em players/family/profiles e grava o storage `data/heatmaps/{player_id}.json`
+ `index.json`. Nunca troca um heatmap que já existe.

Uso: python scripts/apply_heatmaps_by_ss.py [--league serie-b] [--dry-run]
Rode depois do stamp + cadeia de identidade (passos 0–4).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from engine.sofascore_heatmap import HEATMAP_DIR, write_heatmap_index  # noqa: E402

DATA = ROOT / "data"
SOFASCORE_DIR = Path(os.environ.get("SOFASCORE_DIR", ROOT.parent / "sofascore-download"))
MIN_POINTS = 20

# liga -> (pastas do site, pasta de heatmaps da coleta, competição)
LEAGUES: dict[str, tuple[list[Path], Path, str]] = {
    "serie-a": ([DATA / "serie-a", DATA], SOFASCORE_DIR / "allmatch" / "BRA26_Defensive" / "heatmaps", "Brasileirão Série A"),
    "serie-b": ([DATA / "serie-b"], SOFASCORE_DIR / "allmatch" / "BRB26_Defensive" / "heatmapsB", "Brasileirão Série B"),
}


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
    return doc["players"] if isinstance(doc, dict) else doc


def heatmap_field(payload: dict, competition: str) -> dict:
    points = payload.get("points") or []
    return {
        "tournament_id": payload.get("tournament_id"),
        "season_id": payload.get("season_id"),
        "scope": payload.get("scope", "overall"),
        "competition": competition,
        "points": points,
        "point_count": len(points),
        "image_url": None,
    }


def apply_league(league: str, *, dry_run: bool) -> int:
    dirs, source, competition = LEAGUES[league]
    if not source.is_dir():
        print(f"{league}: sem coleta em {source}")
        return 0
    updates: dict[str, tuple[dict, dict]] = {}
    # players.json não guarda o heatmap: quem já tem mapa na família, no perfil ou no
    # storage fica de fora
    has_map: set[str] = {p.stem for p in HEATMAP_DIR.glob("*.json")}
    for base in dirs:
        for fam in base.glob("family-*.json"):
            for row in _rows(_read(fam)[0]):
                if (row.get("heatmap") or {}).get("points"):
                    has_map.add(str(row.get("player_id")))
    for base in dirs:
        players = base / "players.json"
        if not players.is_file():
            continue
        doc, _ = _read(players)
        for row in _rows(doc):
            pid = str(row.get("player_id") or "")
            ss = row.get("sofascore_id")
            if not pid or not ss or pid in has_map or (row.get("heatmap") or {}).get("points") or pid in updates:
                continue
            src = source / f"{ss}.json"
            if not src.is_file():
                continue
            payload = json.loads(src.read_text(encoding="utf-8"))
            if len(payload.get("points") or []) < MIN_POINTS:
                continue
            updates[pid] = (heatmap_field(payload, competition), payload)
    print(f"{league}: {len(updates)} linhas ganham mapa de calor -> {', '.join(sorted(updates))}")
    if dry_run or not updates:
        return len(updates)

    for base in dirs:
        # players.json (índice da lista) não carrega heatmap: só família + perfil
        targets = sorted(base.glob("family-*.json"))
        for path in targets:
            if not path.is_file():
                continue
            doc, original = _read(path)
            dirty = False
            for row in _rows(doc):
                hit = updates.get(str(row.get("player_id")))
                if hit and not (row.get("heatmap") or {}).get("points"):
                    row["heatmap"] = hit[0]
                    dirty = True
            if dirty:
                _write_like(path, doc, original)
        profiles = base / "profiles"
        for pid, (field, _) in updates.items():
            path = profiles / f"{pid}.json"
            if path.is_file():
                row, original = _read(path)
                if not (row.get("heatmap") or {}).get("points"):
                    row["heatmap"] = field
                    _write_like(path, row, original)

    now = datetime.now(timezone.utc).isoformat()
    for pid, (_, payload) in updates.items():
        stored = dict(payload)
        stored.update(
            point_count=len(payload.get("points") or []),
            file_id=str(payload.get("sofascore_player_id")),
            competition=competition,
            fetched_at=now,
            player_id=pid,
            source="sofascore_id",
        )
        HEATMAP_DIR.mkdir(parents=True, exist_ok=True)
        (HEATMAP_DIR / f"{pid}.json").write_text(json.dumps(stored, ensure_ascii=False, indent=2), encoding="utf-8")
    write_heatmap_index()
    return len(updates)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", action="append", choices=sorted(LEAGUES))
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    for league in args.league or sorted(LEAGUES):
        apply_league(league, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
