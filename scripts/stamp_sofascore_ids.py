#!/usr/bin/env python3
"""Carimba o id SofaScore (e nascimento completo) nas linhas do site.

Fonte: CSVs defensivos por jogo (player_id SofaScore de cada atleta em cada
partida) + perfis SofaScore (perfis/sofascore-players.json do
sofascore-download: data de nascimento, nome completo, altura).

Casamento por liga+temporada, um-para-um: clube (algum time do atleta no
CSV), nome (curto, nome SofaScore ou nome completo), minutos e ano de
nascimento. Nascimento divergente ≥2 anos veta o par; ambíguo (margem <3)
fica sem id. Segunda passada sem clube (o Wyscout grava o clube **atual**: quem
se transferiu depois da temporada aparece no clube novo — ex.: Miraíma, São
Bernardo na Série B 2026, "Vitória" na planilha): só linhas que sobraram contra
ids que sobraram, exigindo nome ≥90, mesmo ano de nascimento, minutos dentro de
80% e um único candidato nos dois sentidos. Grava em players.json, family-*.json e profiles/:
  sofascore_id   id SofaScore (âncora para a cadeia de identidade)
  birth_date     AAAA-MM-DD do perfil SofaScore (só se o ano bate ±1)
  full_name      nome completo do perfil (desempate de homônimos; não vai à tela)
  sofascore_rating  {avg, games}: nota média SofaScore na liga+temporada
                 (só CSVs com a coluna rating — coletas novas do coletar.py)

Rode após rebuilds de dados e antes da cadeia de identidade (build_people
lê sofascore_id das linhas do grafo como âncora SS). Idempotente.

  python scripts/stamp_sofascore_ids.py            # todas as ligas com CSV
  python scripts/stamp_sofascore_ids.py --only est-baiano --dry-run
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

import pandas as pd

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

from engine.json_util import dumps_json  # noqa: E402
from engine.sofascore import club_match_score, name_similarity  # noqa: E402

ROOT = SCRIPTS_DIR.parent
DATA = ROOT / "data"
SS_DIR = Path(os.environ.get("SOFASCORE_DIR") or ROOT.parent / "sofascore-download")
PROFILES = SS_DIR / "perfis" / "sofascore-players.json"

NATIONAL_PREFIX = {"BRA": "serie-a", "BRB": "serie-b", "BRC": "serie-c", "BRD": "serie-d"}
FIELDS = ("sofascore_id", "birth_date", "full_name", "sofascore_rating")
MIN_NAME = 82
MIN_MARGIN = 3
TRANSFER_MIN_NAME = 90
TRANSFER_MIN_RATIO = 0.8


def log(msg: str) -> None:
    print(msg.encode("ascii", "replace").decode("ascii"), flush=True)


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


# ------------------------------------------------------------------ fontes

def csv_sources() -> dict[tuple[str, str], list[Path]]:
    """(liga, temporada) -> CSVs defensivos, do mais específico ao mais geral."""
    out: dict[tuple[str, str], list[Path]] = defaultdict(list)
    # estaduais: coleta por campeonato (sofascore-download/estaduais/<slug>/<ano>)
    for csv in sorted((SS_DIR / "estaduais").glob("*/*/defensive.csv")):
        slug, year = csv.parent.parent.name, csv.parent.name
        out[(f"est-{slug}", year)].append(csv)
    # estaduais: pastas antigas por campeonato (competicoes.json → legado)
    cad = load_json(SS_DIR / "competicoes.json", {})
    for slug, comp in (cad.get("estaduais") or {}).items():
        for year, rel in (comp.get("legado") or {}).items():
            path = SS_DIR / rel
            if path.exists() and path not in out[(f"est-{slug}", year)]:
                out[(f"est-{slug}", year)].append(path)
    # estaduais 2026: merges por nível no sada-test (cobrem quem não tem coleta própria)
    try:
        sys.path.insert(0, str(SCRIPTS_DIR))
        from build_est_championships import DEFENSIVE_CSV  # noqa: WPS433
        for (slug, year), path in DEFENSIVE_CSV.items():
            if path.exists() and path not in out[(f"est-{slug}", year)]:
                out[(f"est-{slug}", year)].append(path)
    except Exception as exc:  # pragma: no cover
        log(f"  (sem DEFENSIVE_CSV do build_est_championships: {exc})")
    # nacionais: partidas por jogo (fetch_match_ratings.py — temporada completa, com nota)
    for jsonl in sorted((SS_DIR / "nacionais").glob("*/*/partidas.jsonl")):
        out[(jsonl.parent.parent.name, jsonl.parent.name)].append(jsonl)
    for jsonl in sorted((SS_DIR / "estaduais").glob("*/*/partidas.jsonl")):
        out[(f"est-{jsonl.parent.parent.name}", jsonl.parent.name)].append(jsonl)
    # nacionais: BRA22_defensive.csv ... no sada-test
    for csv in sorted(ROOT.glob("*_defensive.csv")):
        stem = csv.stem.split("_")[0]
        prefix = "".join(ch for ch in stem if not ch.isdigit())
        digits = "".join(ch for ch in stem if ch.isdigit())
        if prefix == "BR" and digits == "26":
            out[("serie-a", "2026")].append(csv)
        elif prefix in NATIONAL_PREFIX and len(digits) == 2:
            out[(NATIONAL_PREFIX[prefix], "20" + digits)].append(csv)
    return out


def partidas_frame(path: Path) -> pd.DataFrame:
    """partidas.jsonl (uma linha por jogo) → linhas no formato do CSV defensivo."""
    recs = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        ev = json.loads(line)
        for side in ("home", "away"):
            for p in ev[side]["players"]:
                recs.append({
                    "event_id": ev["event_id"], "player_id": p["id"], "player_name": p.get("n"),
                    "is_home": side == "home", "home_team": ev["home"]["name"], "away_team": ev["away"]["name"],
                    "minutes_played": p.get("min") or 0, "rating": p.get("r"),
                })
    return pd.DataFrame(recs)


def ss_players(paths: list[Path]) -> pd.DataFrame:
    frames = []
    # partidas.jsonl primeiro: traz a nota, e o drop_duplicates abaixo fica com a 1ª linha
    for path in sorted(paths, key=lambda p: p.suffix != ".jsonl"):
        if path.suffix == ".jsonl":
            frame = partidas_frame(path)
            # temporada pulada na coleta (sem escalações no SofaScore) deixa o jsonl vazio
            if not frame.empty:
                frames.append(frame)
            continue
        try:
            raw = pd.read_csv(path, usecols=lambda c: c in {
                "event_id", "player_id", "player_name", "is_home", "home_team", "away_team", "minutes_played",
                "rating"})
        except Exception:
            continue
        frames.append(raw)
    frames = [f for f in frames if not f.empty and "minutes_played" in f.columns]
    if not frames:
        return pd.DataFrame()
    raw = pd.concat(frames, ignore_index=True).drop_duplicates(["event_id", "player_id"])
    raw = raw[pd.to_numeric(raw["minutes_played"], errors="coerce").fillna(0) > 0].copy()
    home = raw["is_home"].astype(str).str.lower().isin(("true", "1"))
    raw["team"] = raw["home_team"].where(home, raw["away_team"])
    if "rating" not in raw.columns:
        raw["rating"] = float("nan")
    raw["rating"] = pd.to_numeric(raw["rating"], errors="coerce").where(lambda r: r > 0)
    agg = raw.groupby("player_id").agg(
        player_name=("player_name", "last"),
        minutes=("minutes_played", "sum"),
        teams=("team", lambda s: sorted(set(map(str, s)))),
        rating_avg=("rating", "mean"),
        rating_games=("rating", "count"),
    ).reset_index()
    agg["player_id"] = agg["player_id"].astype(str)
    return agg


# ------------------------------------------------------------------ casamento

def _birth_year(value) -> int | None:
    try:
        y = int(str(value)[:4])
        return y if 1950 < y < 2015 else None
    except (TypeError, ValueError):
        return None


def ratings_of(ss: pd.DataFrame) -> dict[str, dict]:
    """id SS -> nota média SofaScore na liga+temporada (jogos com nota)."""
    out: dict[str, dict] = {}
    for rec in ss.to_dict("records"):
        if rec.get("rating_games"):
            out[rec["player_id"]] = {"avg": round(float(rec["rating_avg"]), 2), "games": int(rec["rating_games"])}
    return out


def match_rows(rows: list[dict], ss: pd.DataFrame, profiles: dict) -> dict[str, str]:
    """player_id do site -> id SofaScore (um-para-um, com margem)."""
    pairs: list[tuple[float, str, str]] = []
    best_by_row: dict[str, list[float]] = defaultdict(list)
    ss_list = ss.to_dict("records")
    for row in rows:
        name, club = str(row.get("name") or ""), str(row.get("club") or "")
        if not name or not club:
            continue
        by = _birth_year(row.get("birth_year"))
        mins = float(row.get("minutes") or 0)
        for cand in ss_list:
            cs = max((club_match_score(club, t) for t in cand["teams"]), default=0)
            if cs < 50:
                continue
            prof = profiles.get(cand["player_id"]) or {}
            ns = max(
                name_similarity(name, cand["player_name"]),
                name_similarity(name, prof.get("short") or ""),
                name_similarity(name, prof.get("full_name") or ""),
            )
            if ns < MIN_NAME:
                continue
            score = 0.6 * ns + 0.4 * min(cs, 100)
            pby = _birth_year(prof.get("birth_date"))
            if by and pby:
                if abs(by - pby) >= 2:
                    continue
                score += 8 if by == pby else 2
            if mins > 0 and cand["minutes"] > 0:
                score += 6 * min(mins, cand["minutes"]) / max(mins, cand["minutes"])
            pairs.append((score, row["player_id"], cand["player_id"]))
            best_by_row[row["player_id"]].append(score)

    ambiguous = {
        pid for pid, scores in best_by_row.items()
        if len(scores) > 1 and sorted(scores)[-1] - sorted(scores)[-2] < MIN_MARGIN
    }
    out: dict[str, str] = {}
    used: set[str] = set()
    for score, pid, sid in sorted(pairs, reverse=True):
        if pid in out or sid in used or pid in ambiguous:
            continue
        out[pid] = sid
        used.add(sid)

    # 2ª passada: clube desatualizado (transferência depois da temporada)
    by_row: dict[str, list[str]] = defaultdict(list)
    by_sid: dict[str, list[str]] = defaultdict(list)
    for row in rows:
        pid = row.get("player_id")
        name = str(row.get("name") or "")
        by = _birth_year(row.get("birth_year"))
        mins = float(row.get("minutes") or 0)
        if pid in out or not name or not by or mins <= 0:
            continue
        for cand in ss_list:
            sid = cand["player_id"]
            if sid in used or cand["minutes"] <= 0:
                continue
            prof = profiles.get(sid) or {}
            if _birth_year(prof.get("birth_date")) != by:
                continue
            if min(mins, cand["minutes"]) / max(mins, cand["minutes"]) < TRANSFER_MIN_RATIO:
                continue
            ns = max(
                name_similarity(name, cand["player_name"]),
                name_similarity(name, prof.get("short") or ""),
                name_similarity(name, prof.get("full_name") or ""),
            )
            if ns >= TRANSFER_MIN_NAME:
                by_row[pid].append(sid)
                by_sid[sid].append(pid)
    for pid, sids in by_row.items():
        if len(sids) == 1 and len(by_sid[sids[0]]) == 1:
            out[pid] = sids[0]
            used.add(sids[0])
    return out


# ------------------------------------------------------------------ escrita

def season_dirs(league: str) -> dict[str, Path]:
    root = DATA / league
    if not root.is_dir():
        return {}
    meta = load_json(root / "meta.json", {})
    out = {str(meta.get("season") or "2026"): root}
    seasons = root / "seasons"
    if seasons.is_dir():
        for child in seasons.iterdir():
            if child.is_dir():
                out[child.name] = child
    return out


def stamp_row(row: dict, sid: str | None, profiles: dict, ratings: dict | None = None) -> bool:
    before = {k: row.get(k) for k in FIELDS}
    for k in FIELDS:
        row.pop(k, None)
    if sid:
        row["sofascore_id"] = sid
        prof = profiles.get(sid) or {}
        by, pby = _birth_year(row.get("birth_year")), _birth_year(prof.get("birth_date"))
        if prof.get("birth_date") and (not by or (pby and abs(by - pby) <= 1)):
            row["birth_date"] = prof["birth_date"]
        if prof.get("full_name"):
            row["full_name"] = prof["full_name"]
        if (ratings or {}).get(sid):
            row["sofascore_rating"] = ratings[sid]
    return before != {k: row.get(k) for k in FIELDS}


def apply_dir(directory: Path, mapping: dict[str, str], profiles: dict, dry: bool,
              ratings: dict | None = None) -> int:
    files = [directory / "players.json", *sorted(directory.glob("family-*.json"))]
    prof_dir = directory / "profiles"
    if prof_dir.is_dir():
        files += sorted(prof_dir.glob("*.json"))
    touched = 0
    for path in files:
        payload = load_json(path, None)
        if payload is None:
            continue
        rows = [payload] if path.parent.name == "profiles" else (payload.get("players") or [])
        dirty = False
        for row in rows:
            if isinstance(row, dict) and row.get("player_id"):
                dirty |= stamp_row(row, mapping.get(row["player_id"]), profiles, ratings)
        if dirty and not dry:
            path.write_text(dumps_json(payload), encoding="utf-8")
            touched += 1
    return touched


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", action="append", help="liga (ex.: est-baiano, serie-c)")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    profiles = load_json(PROFILES, {})
    log(f"perfis SofaScore: {len(profiles)} ({PROFILES})")
    sources = csv_sources()
    total = matched = with_dob = 0
    for (league, season), paths in sorted(sources.items()):
        if args.only and league not in args.only:
            continue
        directory = season_dirs(league).get(season)
        if directory is None:
            continue
        payload = load_json(directory / "players.json", {})
        rows = [r for r in payload.get("players") or [] if isinstance(r, dict) and r.get("player_id")]
        ss = ss_players(paths)
        if ss.empty or not rows:
            continue
        mapping = match_rows(rows, ss, profiles)
        dob = sum(1 for sid in mapping.values() if (profiles.get(sid) or {}).get("birth_date"))
        files = apply_dir(directory, mapping, profiles, args.dry_run, ratings_of(ss))
        total += len(rows)
        matched += len(mapping)
        with_dob += dob
        log(f"{league}/{season}: {len(mapping)}/{len(rows)} linhas com id SS "
            f"({len(mapping) / len(rows):.0%}), {dob} com nascimento · {files} arquivos")
    log(f"TOTAL: {matched}/{total} linhas com id SofaScore, {with_dob} com nascimento completo"
        + (" (dry-run)" if args.dry_run else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
