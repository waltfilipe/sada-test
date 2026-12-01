#!/usr/bin/env python3
"""Match logs por atleta (Transfermarkt performance-game).

Para cada tm_id presente nas linhas do site (bloco transfermarkt.id dos
family-*.json de todas as ligas/temporadas), baixa o histórico completo de
partidas em `GET tmapi-alpha.../player/{id}/performance-game` e grava um JSON
compacto em `data/match-logs/{tm_id}.json` — consumido pela rota
`/api/match-log?tm=` e exibido no popup "Histórico da Temporada" do hero.

Formato compacto por jogo (chaves curtas para manter o arquivo leve):
  d    data ISO (yyyy-mm-dd)
  cid  competitionId TM (BRA1, BCP1...)
  comp nome da competição (resolvido via /competition/{cid})
  rd   rodada (gameDay) ou null
  min  minutos jogados (null = dado ausente)
  xi   1 titular / 0 banco
  in   minuto em que entrou (ou null)
  out  minuto em que saiu (ou null)
  g/a  gols / assistências
  yc   amarelos (gross)
  rc   1 se expulso direto / yrc 1 se segundo amarelo
  opp  nome do adversário (resolvido via /clubs?ids[]=)
  sc   placar "x-y" na perspectiva do clube do atleta
  v    "h" home / "a" away
  st   participationState ("played", "in squad", "not in squad")

Incremental: cache em data/match-logs/ + competitions.json + clubs.json.
Re-rodar com --refresh atualiza atletas cujo cache tem mais de N dias
(default 5 — temporada em andamento muda toda semana).
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
LOGS_DIR = DATA_DIR / "match-logs"
RAW_DIR = LOGS_DIR / "raw"
COMPS_FILE = LOGS_DIR / "competitions.json"
CLUBS_FILE = LOGS_DIR / "clubs.json"

API = "https://tmapi-alpha.transfermarkt.technology"
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}


def api_get(path: str, tries: int = 3) -> dict | None:
    for attempt in range(tries):
        try:
            r = requests.get(f"{API}{path}", headers=HEADERS, timeout=15)
            if r.status_code == 404:
                return None
            if r.ok:
                payload = r.json()
                if payload.get("success") is False:
                    return None
                return payload.get("data")
        except requests.RequestException:
            pass
        time.sleep(0.8 * (attempt + 1))
    return None


def collect_tm_ids() -> dict[str, str]:
    """tm_id -> player name (amostra) varrendo todas as family-*.json."""
    ids: dict[str, str] = {}
    for path in sorted(DATA_DIR.glob("*/family-*.json")) + sorted(DATA_DIR.glob("*/seasons/*/family-*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        for player in data.get("players", []):
            tm = player.get("transfermarkt") or {}
            tid = tm.get("id")
            if tid:
                ids.setdefault(str(tid), player.get("name") or "")
    return ids


def fetch_performance(tm_id: str) -> list[dict] | None:
    data = api_get(f"/player/{tm_id}/performance-game")
    if not data:
        return None
    return data.get("performance") or []


def fetch_injuries(tm_id: str) -> list[dict] | None:
    data = api_get(f"/player/{tm_id}/injury")
    if data is None:
        return None
    return data.get("injuries") or []


def compact_injury(entry: dict) -> dict | None:
    start = (entry.get("start") or "")[:10]
    end = (entry.get("end") or "")[:10]
    if not start:
        return None
    out = {
        "s": start,
        "e": end or None,
        "n": entry.get("name"),
        "mg": entry.get("missedGamesCount") or 0,
        "d": ((entry.get("durationDetails") or {}).get("days")) or 0,
    }
    return {key: value for key, value in out.items() if value not in (None, 0)}


def compact_game(entry: dict) -> dict | None:
    gi = entry.get("gameInformation") or {}
    st = entry.get("statistics") or {}
    clubs = entry.get("clubsInformation") or {}
    date = ((gi.get("date") or {}).get("dateTimeUTC") or "")[:10]
    if not date:
        return None
    playing = st.get("playingTimeStatistics") or {}
    goals = st.get("goalStatistics") or {}
    cards = st.get("cardStatistics") or {}
    general = st.get("generalStatistics") or {}
    club = clubs.get("club") or {}
    opp = clubs.get("opponent") or {}

    sub_in = playing.get("substitutedIn") or {}
    sub_out = playing.get("substitutedOut") or {}
    venue = club.get("venue")
    gf, ga = club.get("goalsTotal"), club.get("opponentGoalsTotal")

    return {
        "d": date,
        "cid": gi.get("competitionId"),
        "rd": gi.get("gameDay"),
        "min": playing.get("playedMinutes"),
        "xi": 1 if playing.get("isStarting") else 0,
        "in": sub_in.get("minute"),
        "out": sub_out.get("minute"),
        "g": goals.get("goalsScoredTotal") or 0,
        "a": goals.get("assists") or 0,
        "yc": cards.get("yellowCardGross") or 0,
        "rc": 1 if cards.get("redCard") else 0,
        "yrc": 1 if cards.get("yellowRedCard") else 0,
        "oid": str(opp.get("clubId") or "") or None,
        "sc": f"{gf}-{ga}" if gf is not None and ga is not None else None,
        "v": "h" if venue == "home" else "a",
        "st": general.get("participationState"),
        "season": gi.get("seasonId"),
    }


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def save_json(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh-days", type=int, default=5, help="re-baixa caches mais velhos que N dias")
    parser.add_argument("--limit", type=int, default=None, help="máximo de atletas (debug)")
    parser.add_argument("--tm", action="append", default=None, help="tm_id específico (debug)")
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()

    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    tm_ids = collect_tm_ids()
    if args.tm:
        tm_ids = {tid: tm_ids.get(tid, "") for tid in args.tm}
    print(f"{len(tm_ids)} tm_ids distintos nas linhas do site")

    # ---- passo 1: baixar performance-game crua (cache raw) ----
    now = time.time()
    todo: list[str] = []
    for tid in tm_ids:
        raw_path = RAW_DIR / f"{tid}.json"
        if raw_path.is_file() and (now - raw_path.stat().st_mtime) < args.refresh_days * 86400:
            continue
        todo.append(tid)
    if args.limit:
        todo = todo[: args.limit]
    print(f"{len(todo)} atletas para baixar (resto em cache fresco)")

    done = 0
    failures: list[str] = []

    def fetch_one(tid: str):
        perf = fetch_performance(tid)
        return tid, perf

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(fetch_one, tid): tid for tid in todo}
        for fut in as_completed(futures):
            tid, perf = fut.result()
            if perf is None:
                failures.append(tid)
            else:
                save_json(RAW_DIR / f"{tid}.json", perf)
            done += 1
            if done % 100 == 0:
                print(f"  {done}/{len(todo)} baixados")

    print(f"download ok; {len(failures)} falhas")

    # ---- passo 1b: baixar histórico de lesões (cache raw separado) ----
    inj_todo: list[str] = []
    for tid in tm_ids:
        raw_path = RAW_DIR / f"{tid}.injuries.json"
        if raw_path.is_file() and (now - raw_path.stat().st_mtime) < args.refresh_days * 86400:
            continue
        inj_todo.append(tid)
    print(f"{len(inj_todo)} históricos de lesão para baixar")

    inj_done = 0
    inj_failures = 0

    def fetch_inj_one(tid: str):
        return tid, fetch_injuries(tid)

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(fetch_inj_one, tid): tid for tid in inj_todo}
        for fut in as_completed(futures):
            tid, injuries = fut.result()
            if injuries is None:
                inj_failures += 1
            else:
                save_json(RAW_DIR / f"{tid}.injuries.json", injuries)
            inj_done += 1
            if inj_done % 200 == 0:
                print(f"  {inj_done}/{len(inj_todo)} lesões")

    print(f"lesões ok; {inj_failures} falhas")

    # ---- passo 2: compactar e coletar ids de competição/clube ----
    # Recortes para manter os arquivos leves o bastante para o repo/deploy:
    # - só 2022+ (o slicer de temporadas do site cobre 2022-2026)
    # - "not in squad" fora (ruído — não mede participação)
    # - chaves com default (0/null) omitidas no arquivo final
    compacted: dict[str, list[dict]] = {}
    comp_ids: set[str] = set()
    club_ids: set[str] = set()
    for tid in tm_ids:
        raw_path = RAW_DIR / f"{tid}.json"
        if not raw_path.is_file():
            continue
        perf = load_json(raw_path, [])
        games = [
            g
            for g in (compact_game(entry) for entry in perf)
            if g and g["d"] >= "2022-01-01" and g.get("st") in ("played", "in squad")
        ]
        games.sort(key=lambda g: g["d"])
        compacted[tid] = games
        for g in games:
            if g.get("cid"):
                comp_ids.add(g["cid"])
            if g.get("oid"):
                club_ids.add(g["oid"])

    # ---- passo 3: resolver nomes de competição (paralelo, cache incremental) ----
    comps: dict[str, str] = load_json(COMPS_FILE, {})
    missing_comps = sorted(cid for cid in comp_ids if cid not in comps)
    print(f"{len(missing_comps)} competições novas para resolver")

    def resolve_comp(cid: str):
        data = api_get(f"/competition/{cid}")
        name = (data or {}).get("shortName") or (data or {}).get("name")
        return cid, name or cid

    if missing_comps:
        done_comps = 0
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            for cid, name in pool.map(resolve_comp, missing_comps):
                comps[cid] = name
                done_comps += 1
                if done_comps % 100 == 0:
                    save_json(COMPS_FILE, comps)
                    print(f"  {done_comps}/{len(missing_comps)} competições")
    save_json(COMPS_FILE, comps)

    # ---- passo 4: resolver nomes de clubes (batch, paralelo) ----
    clubs: dict[str, str] = load_json(CLUBS_FILE, {})
    missing_clubs = sorted(cid for cid in club_ids if cid not in clubs)
    print(f"{len(missing_clubs)} clubes novos para resolver")

    def resolve_club_chunk(chunk: list[str]):
        query = "&".join(f"ids[]={cid}" for cid in chunk)
        data = api_get(f"/clubs?{query}")
        out = {}
        for item in data or []:
            base = item.get("baseDetails") or {}
            out[str(item.get("id"))] = base.get("shortName") or item.get("name") or ""
        return out

    if missing_clubs:
        chunks = [missing_clubs[i : i + 25] for i in range(0, len(missing_clubs), 25)]
        done_clubs = 0
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            for resolved in pool.map(resolve_club_chunk, chunks):
                clubs.update(resolved)
                done_clubs += 1
                if done_clubs % 20 == 0:
                    save_json(CLUBS_FILE, clubs)
                    print(f"  {done_clubs}/{len(chunks)} lotes de clubes")
    save_json(CLUBS_FILE, clubs)

    # ---- passo 5: escrever arquivos compactos por atleta ----
    def slim(game: dict) -> dict:
        game.pop("season", None)
        # chaves falsy (null/0) saem: o cliente trata ausência como default
        return {key: value for key, value in game.items() if value not in (None, 0)}

    written = 0
    for tid, games in compacted.items():
        slimmed = []
        for g in games:
            g["comp"] = comps.get(g.get("cid"), g.get("cid"))
            g["opp"] = clubs.get(g.get("oid") or "", None)
            g.pop("oid", None)
            slimmed.append(slim(g))
        injuries = [
            inj
            for inj in (compact_injury(e) for e in load_json(RAW_DIR / f"{tid}.injuries.json", []))
            if inj and inj["s"] >= "2022-01-01"
        ]
        injuries.sort(key=lambda i: i["s"], reverse=True)
        payload = {"tm_id": tid, "fetched_at": int(now), "games": slimmed}
        if injuries:
            payload["inj"] = injuries
        save_json(LOGS_DIR / f"{tid}.json", payload)
        written += 1
    print(f"{written} match-logs escritos em {LOGS_DIR}")


if __name__ == "__main__":
    sys.exit(main())
