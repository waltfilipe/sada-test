#!/usr/bin/env python3
"""Build static JSON data for all configured leagues."""

from __future__ import annotations

import json
import shutil
import sys
import tempfile
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from engine.json_util import dumps_json
from engine.leagues import LEAGUES
from engine.load_data import load_players_dataframe
from engine.measures import attach_base_measures
from engine.sofascore import attach_sofascore_metrics
from engine.sofascore_heatmap import (
    HEATMAP_DIR,
    PUBLIC_HEATMAP_DIR,
    attach_heatmaps_to_players,
    import_heatmaps_from_br26,
)
from engine.sofascore_run import attach_physical_run_to_players
from engine.transfermarkt import seed_cache_from_profiles
from engine.pool_reference import reference_pool
from engine.positions import (
    POSITION_FAMILIES,
    SCATTER_METRICS,
    attach_aspect_percentiles,
    build_player_payload,
    compute_family_metrics,
)
from engine.transfermarkt import enrich_players_with_transfermarkt

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
REFERENCE_DIR = ROOT / "reference"


def _run_competition_name(league: dict) -> str:
    label = str(league.get("label") or "")
    if label.startswith("Série"):
        return f"Brasileirão {label}"
    return label or "Brasileirão Série A"


def build_league(
    league_id: str,
    *,
    out_dir: Path | None = None,
    xlsx_override: list[Path] | None = None,
    season_label: str | None = None,
    skip_heatmaps: bool = False,
    skip_physical_run: bool = False,
    skip_transfermarkt: bool = False,
    skip_sofascore: bool = False,
    skip_profiles_dir: bool = False,
    prefer_period_club: bool = False,
    defensive_csv_override: Path | None = None,
    defensive_championship: str | None = None,
    heatmaps_source_dir: Path | None = None,
    age_reference_year: int = 2026,
) -> None:
    league = LEAGUES[league_id]
    out_dir = out_dir or (DATA_DIR / league_id)
    profiles_dir = out_dir / "profiles"
    season = season_label or league["season"]

    print(f"\n=== {league['label']} ({league_id}) season {season} ===")
    print("Loading player data…")
    raw_df = load_players_dataframe(
        league_id,
        xlsx_override=xlsx_override,
        prefer_period_club=prefer_period_club,
        age_reference_year=age_reference_year,
    )
    source = raw_df.attrs.get("source", "unknown")
    print(f"Source: {source} ({len(raw_df)} players)")

    df = attach_base_measures(raw_df)
    def_csv = defensive_csv_override or league["defensive_csv"]
    if not skip_sofascore:
        df = attach_sofascore_metrics(
            df,
            path=def_csv,
            require_club=league_id.startswith("est"),
            championship=defensive_championship,
        )
    df = df[df["Posição"] != "Goleiro"].copy()

    all_players: list[dict] = []
    family_payloads: dict[str, list[dict]] = {}
    clubs = sorted({str(c) for c in df["Equipe"].dropna().unique()})
    nationalities = sorted({str(n) for n in df["Naturalidade"].dropna().unique()})

    for family_key, family in POSITION_FAMILIES.items():
        computed = compute_family_metrics(df, family_key, publish_all=True)
        reference_index = computed.attrs.get("reference_index")
        if reference_index is not None:
            with reference_pool(reference_index):
                computed = attach_aspect_percentiles(computed)
        else:
            computed = attach_aspect_percentiles(computed)
        pool_size = len(computed)
        players = [build_player_payload(row, family_key, pool_size) for _, row in computed.iterrows()]
        family_payloads[family_key] = players
        all_players.extend(players)
        print(f"  {family['label']}: {pool_size} jogadores")

    if not skip_transfermarkt:
        print("Enriquecendo com Transfermarkt (foto, valor e contrato)…")
        all_players = enrich_players_with_transfermarkt(all_players)

    use_heatmaps = league["heatmaps"] and not skip_heatmaps
    if use_heatmaps and heatmaps_source_dir:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            imported = import_heatmaps_from_br26(
                raw_df,
                source_dir=heatmaps_source_dir,
                out_dir=tmp_dir,
                public_dir=tmp_dir,
                csv_path=def_csv,
            )
            print(f"  Heatmaps importados de {heatmaps_source_dir.name}: {imported}")
            attached = attach_heatmaps_to_players(all_players, out_dir=tmp_dir, public_dir=tmp_dir)
        print(f"  Heatmaps anexados: {attached}/{len(all_players)}")
    elif use_heatmaps:
        imported = import_heatmaps_from_br26(
            raw_df,
            source_dir=league["heatmaps_dir"],
            csv_path=def_csv,
        )
        print(f"  Heatmaps importados de {league['heatmaps_dir'].name if league['heatmaps_dir'] else 'HeatmapsBR26'}: {imported}")
        attached = attach_heatmaps_to_players(all_players)
        print(f"  Heatmaps anexados: {attached}/{len(all_players)}")
    else:
        print("  Heatmaps: omitido para esta liga")

    if not skip_physical_run and league.get("physical_run") and league.get("run_csv"):
        run_attached = attach_physical_run_to_players(
            all_players,
            raw_df,
            defensive_csv=def_csv,
            run_csv=league["run_csv"],
            competition=_run_competition_name(league),
        )
        print(f"  GPS/Run anexado: {run_attached}/{len(all_players)}")
    else:
        print("  GPS/Run: omitido para esta liga")

    family_payloads = {}
    for family_key in POSITION_FAMILIES:
        family_payloads[family_key] = [p for p in all_players if p["position_family"] == family_key]

    out_dir.mkdir(parents=True, exist_ok=True)
    if not skip_profiles_dir:
        profiles_dir.mkdir(parents=True, exist_ok=True)
        for stale in profiles_dir.glob("*.json"):
            stale.unlink()

    players_index = []
    for player in all_players:
        players_index.append(
            {
                "player_id": player["player_id"],
                "name": player["name"],
                "club": player["club"],
                "label": player["label"],
                "position": player["position"],
                "position_family": player["position_family"],
                "nationality": player["nationality"],
                "birth_year": player["birth_year"],
                "height": player["height"],
                "foot": player["foot"],
                "minutes": player["minutes"],
                "minutes_pct": player.get("minutes_pct"),
                "rating": player["rating"],
                "profile": player["profile"],
                "hybrid_lean": player.get("hybrid_lean"),
                "cluster": player.get("cluster"),
                "transfermarkt": player.get("transfermarkt"),
            }
        )
        if not skip_profiles_dir:
            (profiles_dir / f"{player['player_id']}.json").write_text(
                dumps_json(player),
                encoding="utf-8",
            )

    valid_heights = df["Altura"][df["Altura"] > 0]

    meta = {
        "league_id": league_id,
        "league": league["label"],
        "season": season,
        "source": source,
        "player_count": len(all_players),
        "families": [
            {
                "key": key,
                "label": POSITION_FAMILIES[key]["label"],
                "positions": POSITION_FAMILIES[key]["positions"],
                "profiles": POSITION_FAMILIES[key]["profiles"],
                "count": len(family_payloads.get(key, [])),
            }
            for key in POSITION_FAMILIES
        ],
        "clubs": clubs,
        "nationalities": nationalities,
        "filters": {
            "height": [int(valid_heights.min()), int(valid_heights.max())] if len(valid_heights) else [160, 200],
            "minutes": [0, int(df["Minutos jogados:"].max())],
            "birth_year": [int(df["Nascimento"].min()), int(df["Nascimento"].max())],
            "rating": [
                round(float(min(p["rating"] for p in all_players)), 1),
                round(float(max(p["rating"] for p in all_players)), 1),
            ],
        },
        "scatter_metrics": SCATTER_METRICS,
        "heatmaps_enabled": league["heatmaps"],
        "physical_run_enabled": league.get("physical_run", False),
    }

    (out_dir / "players.json").write_text(
        dumps_json({"players": players_index, "total": len(players_index)}),
        encoding="utf-8",
    )
    (out_dir / "meta.json").write_text(dumps_json(meta), encoding="utf-8")

    for family_key, players in family_payloads.items():
        (out_dir / f"family-{family_key}.json").write_text(
            dumps_json({"family": family_key, "players": players}),
            encoding="utf-8",
        )

    print(f"Wrote {len(all_players)} profiles -> {out_dir}")


def _sync_serie_a_legacy() -> None:
    """Older scripts still read Série A from data/ root."""
    serie_a = DATA_DIR / "serie-a"
    for name in ("meta.json", "players.json"):
        src = serie_a / name
        if src.is_file():
            shutil.copy2(src, DATA_DIR / name)
    for family in serie_a.glob("family-*.json"):
        shutil.copy2(family, DATA_DIR / family.name)

    legacy_profiles = DATA_DIR / "profiles"
    legacy_profiles.mkdir(parents=True, exist_ok=True)
    live = {path.name for path in (serie_a / "profiles").glob("*.json")}
    for stale in legacy_profiles.glob("*.json"):
        if stale.name not in live:
            stale.unlink()
    for profile in (serie_a / "profiles").glob("*.json"):
        shutil.copy2(profile, legacy_profiles / profile.name)


def _prune_orphan_heatmaps() -> None:
    live_ids: set[str] = set()
    for league_id in LEAGUES:
        path = DATA_DIR / league_id / "players.json"
        if not path.is_file():
            continue
        payload = json.loads(path.read_text(encoding="utf-8"))
        live_ids.update(player["player_id"] for player in payload.get("players", []))
    for folder in (HEATMAP_DIR, PUBLIC_HEATMAP_DIR):
        if not folder.exists():
            continue
        for path in folder.iterdir():
            if path.name == "index.json" or path.is_dir():
                continue
            if path.stem not in live_ids:
                path.unlink()


def main() -> None:
    seeded = seed_cache_from_profiles(DATA_DIR)
    if seeded:
        print(f"Transfermarkt cache seeded from profiles: {seeded}")

    skip_site = {"mls-next-pro"}
    for league_id in LEAGUES:
        if league_id in skip_site:
            print(f"\n=== skip {league_id} (dados só no repositório) ===")
            continue
        build_league(league_id)

    # est-nv1..4 are first-class leagues: build_league refits percentiles inside
    # each level. Do not republish the old per-championship split of the global pool.

    _sync_serie_a_legacy()
    _prune_orphan_heatmaps()

    REFERENCE_DIR.mkdir(parents=True, exist_ok=True)
    dax_src = Path("/tmp/all_dax.json")
    if dax_src.exists():
        shutil.copy2(dax_src, REFERENCE_DIR / "dax-measures.json")


if __name__ == "__main__":
    main()
