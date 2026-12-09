#!/usr/bin/env python3
"""Aplica heatmaps SofaScore coletados pelo sofascore-download nos estaduais
por campeonato (est-<slug>), raiz e seasons/{ano}.

Identidade: `sofascore_id` carimbado na linha por stamp_sofascore_ids.py
(casamento um-para-um clube + nome + minutos + nascimento) — rode o stamp
antes. Linha sem id SS fica sem heatmap (nunca casa por nome aqui).

Fonte: {SOFASCORE_DIR}/estaduais/<slug>/<ano>/heatmaps/{ss_id}.json.

Grava:
  - `heatmap` em players.json + family-*.json da temporada;
  - storage em data/heatmaps/seasons/{liga}-{ano}/{player_id}.json
    (build_people.py lê esse diretório para estampar âncoras SS);
  - meta.json: heatmaps_enabled = true quando ao menos 1 linha recebeu mapa.

Uso:
  python scripts/apply_heatmaps_est.py --slug baiano [--anos 2022-2026] [--dry-run]
Depois: cadeia de identidade passos 2–4 (build_people → apply_athlete_ids).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from engine.json_util import dumps_json  # noqa: E402

ROOT = SCRIPTS_DIR.parent
DATA = ROOT / "data"
SOFASCORE_DIR = Path(os.environ.get("SOFASCORE_DIR", ROOT.parent / "sofascore-download"))
MIN_POINTS = 20


def competition_name(slug: str) -> str:
    try:
        comps = json.loads((SOFASCORE_DIR / "competicoes.json").read_text(encoding="utf-8"))
        return comps["estaduais"][slug]["nome"]
    except (OSError, KeyError, json.JSONDecodeError):
        return slug.replace("-", " ").title()


def parse_years(value: str) -> list[str]:
    out: list[str] = []
    for part in value.split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            out.extend(str(y) for y in range(int(a), int(b) + 1))
        elif part.strip():
            out.append(part.strip())
    return out


def season_dir(league: str, year: str) -> Path | None:
    root = DATA / league
    meta = root / "meta.json"
    if meta.is_file() and str(json.loads(meta.read_text(encoding="utf-8")).get("season")) == year:
        return root
    archived = root / "seasons" / year
    return archived if archived.is_dir() else None


def heatmap_field(payload: dict, competition: str) -> dict:
    points = payload.get("points") or []
    return {
        "tournament_id": payload.get("tournament_id"),
        "season_id": payload.get("season_id"),
        "scope": payload.get("scope", "overall"),
        "competition": competition,
        "points": points,
        "point_count": payload.get("point_count") or len(points),
        "image_url": None,
    }


def apply_season(slug: str, year: str, *, dry_run: bool) -> tuple[int, int]:
    league = f"est-{slug}"
    target = season_dir(league, year)
    source = SOFASCORE_DIR / "estaduais" / slug / year / "heatmaps"
    if target is None:
        print(f"  {league}/{year}: sem temporada no site, pulando")
        return 0, 0
    if not source.is_dir():
        print(f"  {league}/{year}: sem heatmaps coletados, pulando")
        return 0, 0
    competition = competition_name(slug)

    players_path = target / "players.json"
    players_blob = json.loads(players_path.read_text(encoding="utf-8"))
    rows = players_blob["players"] if isinstance(players_blob, dict) else players_blob

    updates: dict[str, dict] = {}
    storage: dict[str, dict] = {}
    with_ss = 0
    for row in rows:
        ss = row.get("sofascore_id")
        if not ss:
            continue
        with_ss += 1
        path = source / f"{ss}.json"
        if not path.is_file():
            continue
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if len(payload.get("points") or []) < MIN_POINTS:
            continue
        pid = str(row["player_id"])
        updates[pid] = heatmap_field(payload, competition)
        stored = dict(payload)
        stored.update(
            player_id=pid,
            competition=competition,
            person_key=row.get("person_key"),
            source=f"sofascore-download/estaduais/{slug}/{year}",
        )
        storage[pid] = stored

    print(f"  {league}/{year}: {len(rows)} linhas | {with_ss} com id SS | {len(updates)} com heatmap")
    if dry_run or not updates:
        return len(rows), len(updates)

    for row in rows:
        hm = updates.get(str(row.get("player_id")))
        if hm:
            row["heatmap"] = hm
    players_path.write_text(dumps_json(players_blob), encoding="utf-8")

    for fam_path in target.glob("family-*.json"):
        fam = json.loads(fam_path.read_text(encoding="utf-8"))
        dirty = False
        for row in fam.get("players", []):
            hm = updates.get(str(row.get("player_id")))
            if hm:
                row["heatmap"] = hm
                dirty = True
        if dirty:
            fam_path.write_text(dumps_json(fam), encoding="utf-8")

    out_dir = DATA / "heatmaps" / "seasons" / f"{league}-{year}"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.json"):
        old.unlink()
    for pid, payload in storage.items():
        (out_dir / f"{pid}.json").write_text(dumps_json(payload), encoding="utf-8")

    meta_path = target / "meta.json"
    if meta_path.is_file():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if not meta.get("heatmaps_enabled"):
            meta["heatmaps_enabled"] = True
            meta_path.write_text(dumps_json(meta), encoding="utf-8")
    return len(rows), len(updates)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--slug", required=True, action="append", help="campeonato (ex.: baiano); repetível")
    ap.add_argument("--anos", default="2022-2026")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    total_rows = total_hm = 0
    for slug in args.slug:
        print(f"=== est-{slug} ===")
        for year in parse_years(args.anos):
            r, h = apply_season(slug, year, dry_run=args.dry_run)
            total_rows += r
            total_hm += h
    print(f"total: {total_hm}/{total_rows} linhas com heatmap")
    return 0


if __name__ == "__main__":
    sys.exit(main())
