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
import re
import sys
from collections import Counter
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import pandas as pd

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


def _pid_key(player_id: str, league: str) -> str:
    """Slug nome+clube (+ano) do player_id, sem o indice posicional.

    O sufixo numerico do player_id e posicional: se o xlsx e re-exportado com
    linhas reordenadas, o indice muda e o match exato falha. O slug e estavel.
    O ano fica na chave para nao colidir o mesmo atleta em temporadas distintas.
    """
    s = str(player_id).removeprefix(f"{league}-")
    year = ""
    m = re.search(r"-(\d{4})$", s)
    if m:
        year, s = m.group(1), s[: m.start()]
    slug = re.sub(r"-\d+$", "", s)
    return f"{slug}|{year}"


def _slug_index(aspects_by_pid: dict[str, dict], league: str) -> dict[str, dict]:
    """slug -> aspects, apenas para slugs que identificam um jogador so."""
    keys = [_pid_key(pid, league) for pid in aspects_by_pid]
    counts = Counter(keys)
    return {
        _pid_key(pid, league): aspects
        for pid, aspects in aspects_by_pid.items()
        if counts[_pid_key(pid, league)] == 1
    }


def _lookup(aspects_by_pid: dict[str, dict], slug_index: dict[str, dict], player: dict, league: str) -> dict | None:
    pid = str(player.get("player_id"))
    return aspects_by_pid.get(pid) or slug_index.get(_pid_key(pid, league))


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


def hist_season_aspects(league_id: str, xlsx: Path, defensive_csv: Path | None) -> dict[str, dict[str, list[dict]]]:
    """player_id -> aspects de UMA temporada arquivada, espelhando o input de build_historical_seasons."""
    raw_df = load_players_dataframe(league_id, xlsx_override=[xlsx], prefer_period_club=True)
    df = attach_base_measures(raw_df)
    if defensive_csv is not None and defensive_csv.exists():
        df = attach_sofascore_metrics(df, path=defensive_csv, require_club=False)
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


def patch_hist_season(league_id: str, year: str, xlsx: Path, defensive_csv: Path | None) -> None:
    out_dir = DATA_DIR / league_id / "seasons" / year
    if not (out_dir / "players.json").is_file():
        print(f"  {league_id}/{year}: sem dados em disco, pulando")
        return
    if not xlsx.is_file():
        print(f"  {league_id}/{year}: xlsx {xlsx.name} ausente, pulando")
        return
    aspects_by_pid = hist_season_aspects(league_id, xlsx, defensive_csv)
    slug_index = _slug_index(aspects_by_pid, league_id)
    targets = sorted(out_dir.glob("family-*.json"))
    updated = missing = 0
    missing_ids: list[str] = []
    for path in targets:
        payload = json.loads(path.read_text(encoding="utf-8"))
        players = payload["players"] if isinstance(payload, dict) and "players" in payload else [payload]
        changed = False
        for player in players:
            aspects = _lookup(aspects_by_pid, slug_index, player, league_id)
            if aspects is None:
                missing += 1
                missing_ids.append(str(player.get("player_id")))
                continue
            player["aspects"] = aspects
            updated += 1
            changed = True
        if changed:
            path.write_text(dumps_json(payload), encoding="utf-8")
    print(f"  {league_id}/{year}: {updated} linhas atualizadas, {missing} sem linha no pool")
    if missing_ids:
        print(f"    ids sem match: {sorted(set(missing_ids))[:10]}{'…' if len(set(missing_ids)) > 10 else ''}")


def patch_league(league_id: str) -> None:
    out_dir = DATA_DIR / league_id
    if not (out_dir / "players.json").is_file():
        print(f"  {league_id}: sem dados em disco, pulando")
        return

    aspects_by_pid = league_aspects(league_id)
    slug_index = _slug_index(aspects_by_pid, league_id)
    targets = sorted(out_dir.glob("family-*.json")) + sorted((out_dir / "profiles").glob("*.json"))
    updated = missing = 0
    missing_ids: list[str] = []
    for path in targets:
        payload = json.loads(path.read_text(encoding="utf-8"))
        players = payload["players"] if isinstance(payload, dict) and "players" in payload else [payload]
        changed = False
        for player in players:
            aspects = _lookup(aspects_by_pid, slug_index, player, league_id)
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


def championship_aspects(slug: str, level: str, file_base: str, history: bool) -> dict[str, dict[str, list[dict]]]:
    """player_id -> aspects, espelhando build_est_championships.build_championship."""
    from build_est_championships import DEFENSIVE_CSV, sources_for

    league = f"est-{slug}"
    years = sources_for(slug, file_base, history)
    frames: list[pd.DataFrame] = []
    for year, xlsx in sorted(years.items()):
        df = load_players_dataframe(level, xlsx_override=[xlsx], prefer_period_club=True)
        df = attach_base_measures(df)
        csv = DEFENSIVE_CSV.get((slug, year))
        if csv and csv.exists():
            df = attach_sofascore_metrics(df, path=csv, require_club=True, championship=slug)
            ss_cols = [c for c in df.columns if str(c).startswith("ss_")]
            if ss_cols:
                df[ss_cols] = df[ss_cols].fillna(0)
        df["Temporada"] = year
        df["player_id"] = [f"{league}-{s.removeprefix(level + '-')}-{year}" for s in df["player_id"].astype(str)]
        frames.append(df[df["Posição"] != "Goleiro"].copy())

    merged = pd.concat(frames, ignore_index=True)
    num_cols = [c for c in merged.columns if pd.api.types.is_numeric_dtype(merged[c])]
    if num_cols:
        merged[num_cols] = merged[num_cols].fillna(0)

    out: dict[str, dict[str, list[dict]]] = {}
    for family_key in POSITION_FAMILIES:
        computed = compute_family_metrics(merged, family_key, publish_all=True)
        reference_index = computed.attrs.get("reference_index")
        if reference_index is not None:
            with reference_pool(reference_index):
                computed = attach_aspect_percentiles(computed)
        else:
            computed = attach_aspect_percentiles(computed)
        for _, row in computed.iterrows():
            out[str(row["player_id"])] = _build_aspects(row, family_key)
    return out


def patch_championship(slug: str, label: str, level: str, file_base: str, history: bool) -> None:
    league = f"est-{slug}"
    root = DATA_DIR / league
    if not root.is_dir():
        print(f"  {league}: sem dados em disco, pulando")
        return
    aspects_by_pid = championship_aspects(slug, level, file_base, history)
    slug_index = _slug_index(aspects_by_pid, league)
    targets = sorted(root.glob("**/family-*.json"))
    updated = missing = 0
    missing_ids: list[str] = []
    for path in targets:
        payload = json.loads(path.read_text(encoding="utf-8"))
        players = payload["players"] if isinstance(payload, dict) and "players" in payload else [payload]
        changed = False
        for player in players:
            aspects = _lookup(aspects_by_pid, slug_index, player, league)
            if aspects is None:
                missing += 1
                missing_ids.append(str(player.get("player_id")))
                continue
            player["aspects"] = aspects
            updated += 1
            changed = True
        if changed:
            path.write_text(dumps_json(payload), encoding="utf-8")
    print(f"  {league} ({label}): {updated} linhas atualizadas, {missing} sem linha no pool")
    if missing_ids:
        print(f"    ids sem match: {sorted(set(missing_ids))[:10]}{'…' if len(set(missing_ids)) > 10 else ''}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--league", help="regera aspectos de uma liga só")
    parser.add_argument("--est", metavar="SLUG", help="regera um campeonato estadual (ex.: paulista-a1)")
    parser.add_argument("--est-all", action="store_true", help="regera todos os campeonatos estaduais")
    parser.add_argument("--hist", action="store_true", help="regera as temporadas arquivadas nacionais (seasons/)")
    parser.add_argument("--hist-filter", metavar="LEAGUE", help="com --hist, só uma liga (ex.: serie-c)")
    args = parser.parse_args()

    if args.hist:
        from build_historical_seasons import SNAPSHOTS, SOFASCORE_CSV

        for league_id, year, xlsx in SNAPSHOTS:
            if args.hist_filter and league_id != args.hist_filter:
                continue
            print(f"\n=== {league_id}/{year} ===")
            try:
                patch_hist_season(league_id, year, xlsx, SOFASCORE_CSV.get((league_id, year)))
            except Exception as exc:  # noqa: BLE001
                print(f"  {league_id}/{year}: FALHOU ({exc})")
        return

    if args.est or args.est_all:
        from build_est_championships import CHAMPIONSHIPS

        for slug, label, level, file_base, history in CHAMPIONSHIPS:
            if args.est and slug != args.est:
                continue
            print(f"\n=== est-{slug} ===")
            try:
                patch_championship(slug, label, level, file_base, history)
            except Exception as exc:  # noqa: BLE001
                print(f"  est-{slug}: FALHOU ({exc})")
        return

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
