#!/usr/bin/env python3
"""Recalcula perfil (parcelas/rótulo) e rating nos JSONs do site sem rebuild.

Refaz só o cálculo das famílias (``compute_family_metrics`` +
``build_player_payload``) com as mesmas entradas dos builders e regrava, linha
a linha por ``player_id``, os campos de perfil/nota — o resto da linha
(identidade, heatmap, xProg, pass_value, aspectos reestruturados...) fica:

- family-*.json e profiles/: rating, ratings, ranks, profile, profile_shares,
  hybrid_lean, cluster (mescla — preserva ``cluster.hist``)
- players.json: rating, profile, hybrid_lean, cluster
- meta.json: filters.rating

Cobre: ligas correntes (``engine.leagues``), temporadas arquivadas A/B/C
(``build_historical_seasons.SNAPSHOTS``), estaduais por campeonato (pool
multi-ano, ``build_est_championships``) e a cópia legado da Série A na raiz
de ``data/``. Depois: ``apply_hist_profile_grades.py``.

``--compare out.csv`` grava antigo × novo (rating/perfil) sem escrever nada.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
sys.path.insert(0, str(ROOT / "scripts"))

import pandas as pd  # noqa: E402

from engine.json_util import dumps_json  # noqa: E402


def _read_json(path: Path):
    """(objeto, texto original) — o texto guarda o estilo para _write_like."""
    text = path.read_text(encoding="utf-8")
    return json.loads(text), text


def _write_like(path: Path, payload, original: str) -> None:
    """Grava no mesmo estilo do arquivo lido (compacto, compacto com espaços ou
    indentado; LF). Sem isso cada perfil compacto virava milhares de linhas no diff."""
    probe = original.lstrip("\ufeff")
    if probe[:2] in ("{\n", "[\n") or probe[:3] in ("{\r\n", "[\r\n"):
        text = dumps_json(payload, indent=2)
    else:
        text = json.dumps(json.loads(dumps_json(payload, indent=None)), ensure_ascii=False,
                          separators=(", ", ": ") if '": ' in probe[:400] else (",", ":"))
    if original.endswith("\n"):
        text += "\n"
    path.write_bytes(text.encode("utf-8"))
from engine.leagues import LEAGUES  # noqa: E402
from engine.load_data import load_players_dataframe  # noqa: E402
from engine.measures import attach_base_measures  # noqa: E402
from engine.pool_reference import reference_pool  # noqa: E402
from engine.positions import (  # noqa: E402
    POSITION_FAMILIES,
    attach_aspect_percentiles,
    build_player_payload,
    compute_family_metrics,
)
from engine.sofascore import attach_sofascore_metrics  # noqa: E402

ROW_KEYS = ("rating", "ratings", "ranks", "profile", "profile_shares", "hybrid_lean")
INDEX_KEYS = ("rating", "profile", "hybrid_lean")


def family_payloads(df: pd.DataFrame) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for family_key in POSITION_FAMILIES:
        computed = compute_family_metrics(df, family_key, publish_all=True)
        if computed.empty:
            continue
        reference_index = computed.attrs.get("reference_index")
        if reference_index is not None:
            with reference_pool(reference_index):
                computed = attach_aspect_percentiles(computed)
        else:
            computed = attach_aspect_percentiles(computed)
        for _, row in computed.iterrows():
            payload = build_player_payload(row, family_key, len(computed))
            out[str(payload["player_id"])] = payload
    return out


def league_df(league_id: str, *, xlsx_override=None, defensive_csv=None, skip_sofascore=False, prefer_period_club=False) -> pd.DataFrame:
    league = LEAGUES[league_id]
    raw = load_players_dataframe(league_id, xlsx_override=xlsx_override, prefer_period_club=prefer_period_club)
    df = attach_base_measures(raw)
    if not skip_sofascore:
        df = attach_sofascore_metrics(df, path=defensive_csv or league["defensive_csv"], require_club=league_id.startswith("est"))
    return df[df["Posição"] != "Goleiro"].copy()


def _merge_cluster(old, new):
    if not isinstance(new, dict):
        return old if not isinstance(old, dict) else None
    merged = dict(old) if isinstance(old, dict) else {}
    for key in ("family", "archetype", "archetype_label", "hybrid_badge", "hybrid_badge_short", "construtor_badge", "construtor_badge_short", "shares", "ratings"):
        if key in new:
            merged[key] = new[key]
    return merged


def _season_tag(player_id) -> str | None:
    """Ano no fim do id dos estaduais multi-ano (est-baiano-...-2024)."""
    tail = str(player_id).rsplit("-", 1)[-1]
    return tail if len(tail) == 4 and tail.startswith("20") else None


def _same_player(row: dict, payload: dict) -> bool:
    raw = row.get("name_raw") or row.get("name")
    return raw == payload["name"] and row.get("club") == payload["club"]


class Patcher:
    def __init__(self, compare: list[dict] | None):
        self.compare = compare
        self.stats = defaultdict(int)

    def _record(self, scope: str, row: dict, payload: dict) -> None:
        if self.compare is None:
            return
        ss = row.get("sofascore_rating")
        self.compare.append(
            {
                "scope": scope,
                "player_id": row.get("player_id"),
                "athlete_id": row.get("athlete_id"),
                "name": row.get("name"),
                "family": row.get("position_family"),
                "minutes": row.get("minutes"),
                "minutes_pct": row.get("minutes_pct"),
                "old_rating": row.get("rating"),
                "new_rating": payload["rating"],
                "old_profile": row.get("profile"),
                "new_profile": payload["profile"],
                "old_shares": json.dumps(row.get("profile_shares"), ensure_ascii=False),
                "new_shares": json.dumps(payload.get("profile_shares"), ensure_ascii=False),
                "ss_rating": ss.get("avg") if isinstance(ss, dict) else ss,
                "ss_games": ss.get("games") if isinstance(ss, dict) else None,
            }
        )

    def _patch_row(self, row: dict, payload: dict, keys) -> None:
        for key in keys:
            if key in payload:
                row[key] = payload[key]
        cluster = _merge_cluster(row.get("cluster"), payload.get("cluster"))
        if cluster is not None or "cluster" in row:
            row["cluster"] = cluster

    def patch_dir(self, scope: str, out_dir: Path, payloads: dict[str, dict]) -> None:
        if not out_dir.is_dir():
            return
        # player_id é posicional: se o xlsx mudou de ordem desde o build, casa
        # por nome + clube (só par único na temporada)
        by_name: dict[tuple, list[dict]] = defaultdict(list)
        for payload in payloads.values():
            by_name[(payload["name"], payload["club"])].append(payload)
        matched: dict[str, dict] = {}
        changed_ids: set[str] = set()
        for path in sorted(out_dir.glob("family-*.json")):
            doc, original = _read_json(path)
            for row in doc.get("players", []):
                payload = payloads.get(str(row.get("player_id")))
                if payload is None or not _same_player(row, payload):
                    candidates = [
                        item
                        for item in by_name.get((row.get("name_raw") or row.get("name"), row.get("club")), [])
                        if item["position_family"] == row.get("position_family")
                        and _season_tag(item["player_id"]) == _season_tag(row.get("player_id"))
                    ]
                    payload = candidates[0] if len(candidates) == 1 else None
                if payload is None:
                    self.stats["sem_par"] += 1
                    continue
                matched[str(row["player_id"])] = payload
                self._record(scope, row, payload)
                self._patch_row(row, payload, ROW_KEYS)
                changed_ids.add(str(row["player_id"]))
            if self.compare is None:
                _write_like(path, doc, original)
        self.stats["linhas"] += len(changed_ids)
        if self.compare is not None:
            return
        players_path = out_dir / "players.json"
        if players_path.is_file():
            doc, players_original = _read_json(players_path)
            for row in doc.get("players", []):
                payload = matched.get(str(row.get("player_id")))
                if payload is not None:
                    self._patch_row(row, payload, INDEX_KEYS)
            _write_like(players_path, doc, players_original)
            ratings = [p["rating"] for p in doc.get("players", []) if isinstance(p.get("rating"), (int, float))]
            meta_path = out_dir / "meta.json"
            if ratings and meta_path.is_file():
                meta, meta_original = _read_json(meta_path)
                meta.setdefault("filters", {})["rating"] = [round(min(ratings), 1), round(max(ratings), 1)]
                _write_like(meta_path, meta, meta_original)
        profiles = out_dir / "profiles"
        if profiles.is_dir():
            for pid in changed_ids:
                path = profiles / f"{pid}.json"
                if not path.is_file():
                    continue
                row, original = _read_json(path)
                self._patch_row(row, matched[pid], ROW_KEYS)
                _write_like(path, row, original)


def run_current(patcher: Patcher, only: set[str] | None) -> None:
    for league_id in LEAGUES:
        out_dir = DATA / league_id
        if only and league_id not in only:
            continue
        if not (out_dir / "players.json").is_file():
            continue
        try:
            payloads = family_payloads(league_df(league_id))
        except Exception as exc:  # noqa: BLE001
            print(f"{league_id}: pulado ({exc})")
            continue
        patcher.patch_dir(league_id, out_dir, payloads)
        if league_id == "serie-a":
            patcher.patch_dir("serie-a(legado)", DATA, payloads)
        print(f"{league_id}: {len(payloads)} calculados")


def run_history(patcher: Patcher, only: set[str] | None) -> None:
    from build_historical_seasons import SNAPSHOTS, SOFASCORE_CSV

    for league_id, year, xlsx in SNAPSHOTS:
        if only and league_id not in only:
            continue
        out_dir = DATA / league_id / "seasons" / year
        if not xlsx.is_file() or not out_dir.is_dir():
            continue
        csv_path = SOFASCORE_CSV.get((league_id, year))
        df = league_df(league_id, xlsx_override=[xlsx], defensive_csv=csv_path, skip_sofascore=csv_path is None, prefer_period_club=True)
        payloads = family_payloads(df)
        patcher.patch_dir(f"{league_id}/{year}", out_dir, payloads)
        print(f"{league_id}/{year}: {len(payloads)} calculados")


def run_estaduais(patcher: Patcher, only: set[str] | None) -> None:
    from build_est_championships import CHAMPIONSHIPS, attach_defensive, sources_for

    for slug, _label, level, file_base, history in CHAMPIONSHIPS:
        league = f"est-{slug}"
        if only and league not in only:
            continue
        years = sources_for(slug, file_base, history)
        if not years:
            continue
        latest = max(years)
        frames = []
        for year, xlsx in sorted(years.items()):
            df = load_players_dataframe(level, xlsx_override=[xlsx], prefer_period_club=True)
            df = attach_base_measures(df)
            df = attach_defensive(df, slug, year)
            df["Temporada"] = year
            df["player_id"] = [f"{league}-{s.removeprefix(level + '-')}-{year}" for s in df["player_id"].astype(str)]
            frames.append(df[df["Posição"] != "Goleiro"].copy())
        merged = pd.concat(frames, ignore_index=True)
        num_cols = [c for c in merged.columns if pd.api.types.is_numeric_dtype(merged[c])]
        if num_cols:
            merged[num_cols] = merged[num_cols].fillna(0)
        payloads = family_payloads(merged)
        for year in sorted(years):
            dirs = [DATA / league if year == latest else DATA / league / "seasons" / year]
            if year == latest and latest != "2026":
                dirs.append(DATA / league / "seasons" / year)
            for out_dir in dirs:
                patcher.patch_dir(f"{league}/{year}", out_dir, payloads)
        print(f"{league}: {len(payloads)} calculados")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--compare", type=Path, help="grava antigo × novo em CSV, sem escrever")
    parser.add_argument("--only", action="append", help="liga (serie-a, est-baiano...)")
    parser.add_argument("--skip", action="append", default=[], choices=["current", "history", "estaduais"])
    args = parser.parse_args()
    rows: list[dict] | None = [] if args.compare else None
    patcher = Patcher(rows)
    only = set(args.only) if args.only else None
    if "current" not in args.skip:
        run_current(patcher, only)
    if "history" not in args.skip:
        run_history(patcher, only)
    if "estaduais" not in args.skip:
        run_estaduais(patcher, only)
    print(dict(patcher.stats))
    if args.compare and rows:
        with args.compare.open("w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
        print(f"comparação: {len(rows)} linhas -> {args.compare}")


if __name__ == "__main__":
    main()
