#!/usr/bin/env python3
"""Regera o bloco `aspects` dos JSONs sem rebuild completo dos dados.

Carrega as mesmas fontes de `build_league` (Wyscout + defensivo SofaScore),
recomputa os percentis de aspecto e reescreve apenas `aspects` em
`data/{liga}/family-*.json` e `data/{liga}/profiles/*.json`. Todo o resto
(enrichments pós-build: athlete_id, transfermarkt, heatmap, xprog, discipline,
cross_season) é preservado. Uso: `python scripts/apply_restructured_aspects.py`
ou `--league serie-a` para uma liga só.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from engine.json_util import dumps_json
from engine.leagues import LEAGUES
from engine.load_data import load_players_dataframe
from engine.measures import attach_base_measures
from engine.sofascore import attach_sofascore_metrics
from engine.pool_reference import reference_pool
from engine.positions import (
    POSITION_FAMILIES,
    _build_aspects,
    attach_aspect_percentiles,
    compute_family_metrics,
)
from build_site_data import DATA_DIR, _sync_serie_a_legacy


def league_aspects(league_id: str) -> dict[str, dict[str, list[dict]]]:
    """player_id -> aspects dict, computado com o mesmo input do build."""
    league = LEAGUES[league_id]
    raw_df = load_players_dataframe(league_id)
    df = attach_base_measures(raw_df)
    df = attach_sofascore_metrics(
        df,
        path=league["defensive_csv"],
        require_club=league_id.startswith("est"),
    )
    df = df[df["Posição"] != "Goleiro"].copy()

    out: dict[str, dict[str, list[dict]]] = {}
    for family_key in POSITION_FAMILIES:
        computed = compute_family_metrics(df, family_key, publish_all=True)
        reference_index = computed.attrs.get("reference_index")
        if reference_index is not None:
            with reference_pool(reference_index):
                computed = attach_aspect_percentiles(computed)
        else:
            computed = attach_aspect_percentiles(computed)
        for _, row in computed.iterrows():
            out[str(row["player_id"])] = _build_aspects(row, family_key)
    return out


def patch_league(league_id: str) -> None:
    out_dir = DATA_DIR / league_id
    if not (out_dir / "players.json").is_file():
        print(f"  {league_id}: sem dados em disco, pulando")
        return

    aspects_by_pid = league_aspects(league_id)
    targets = sorted(out_dir.glob("family-*.json")) + sorted((out_dir / "profiles").glob("*.json"))
    updated = missing = 0
    missing_ids: list[str] = []
    for path in targets:
        payload = json.loads(path.read_text(encoding="utf-8"))
        players = payload["players"] if isinstance(payload, dict) and "players" in payload else [payload]
        changed = False
        for player in players:
            aspects = aspects_by_pid.get(str(player.get("player_id")))
            if aspects is None:
                missing += 1
                missing_ids.append(str(player.get("player_id")))
                continue
            player["aspects"] = aspects
            updated += 1
            changed = True
        if changed:
            path.write_text(dumps_json(payload), encoding="utf-8")
    print(f"  {league_id}: {updated} linhas atualizadas, {missing} sem linha no pool")
    if missing_ids:
        print(f"    ids sem match: {sorted(set(missing_ids))[:10]}{'…' if len(set(missing_ids)) > 10 else ''}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--league", help="regera aspectos de uma liga só")
    args = parser.parse_args()

    league_ids = [args.league] if args.league else list(LEAGUES)
    for league_id in league_ids:
        print(f"\n=== {league_id} ===")
        try:
            patch_league(league_id)
        except Exception as exc:  # noqa: BLE001 — uma liga ruim não derruba as demais
            print(f"  {league_id}: FALHOU ({exc})")

    if not args.league or args.league == "serie-a":
        _sync_serie_a_legacy()
        print("\nCópias legadas em data/ sincronizadas com data/serie-a")


if __name__ == "__main__":
    main()
