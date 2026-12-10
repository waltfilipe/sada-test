#!/usr/bin/env python3
"""Notas SofaScore por jogo + onde o atleta jogou (posição por partida).

Fonte: {SOFASCORE_DIR}/nacionais/<liga>/<ano>/partidas.jsonl
(sofascore-download/allmatch/fetch_match_ratings.py — lineups + average-positions).

Saídas:
  data/match-ratings/{ss_id}.json — jogo a jogo (data, adversário, nota, função,
      posição média) para o popup "Histórico da Temporada" (/api/match-log
      junta com o match log do Transfermarkt pela data).
  data/match-ratings/by-tm.json   — tm_id → ids SofaScore (vindos das linhas).
  bloco `match_positions` nas linhas da liga/temporada (players, family-*,
      profiles): funções jogadas (jogos, minutos, nota, posição média,
      formação mais comum) + pontos por jogo — alimenta "Onde jogou" no PDF.

Casa só pelo `sofascore_id` carimbado (rode stamp_sofascore_ids.py antes).

  python scripts/apply_match_ratings.py --liga serie-a
  python scripts/apply_match_ratings.py --liga est-paulista-a3   # estaduais/<slug>/<ano>/partidas.jsonl
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from engine.json_util import dumps_json  # noqa: E402
from engine.match_roles import ROLE_LABELS, slot_info, team_roles, team_slots  # noqa: E402

DATA = ROOT / "data"
SS_DIR = Path(os.environ.get("SOFASCORE_DIR") or ROOT.parent / "sofascore-download")
OUT = DATA / "match-ratings"
BRT = timezone(timedelta(hours=-3))
LEAGUE_NAMES = {"serie-a": "Série A", "serie-b": "Série B", "serie-c": "Série C", "serie-d": "Série D"}
# jogo sem posição média confiável não entra no mapa (entrou nos acréscimos etc.)
MIN_POINTS_POS = 5
# vagas no esquema (formação + vaga no XI) que ganham desenho do time no PDF
MAX_SHAPES = 3

# (event_id, time) → {"form": formação, "pts": {vaga: (x, y)}} dos titulares
TeamShapes = dict[tuple[int, str], dict]


def log(msg: str) -> None:
    print(msg, flush=True)


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def partidas_path(league: str, year: str) -> Path:
    """nacionais/<liga>/<ano> ou, para est-<slug>, estaduais/<slug>/<ano>."""
    if league.startswith("est-"):
        return SS_DIR / "estaduais" / league[4:] / year / "partidas.jsonl"
    return SS_DIR / "nacionais" / league / year / "partidas.jsonl"


def league_name(league: str) -> str:
    if league in LEAGUE_NAMES:
        return LEAGUE_NAMES[league]
    meta = load_json(DATA / league / "meta.json", {})
    return str(meta.get("league") or league)


def season_dirs(league: str) -> dict[str, Path]:
    root = DATA / league
    meta = load_json(root / "meta.json", {})
    out = {str(meta.get("season") or "2026"): root}
    if (root / "seasons").is_dir():
        for child in (root / "seasons").iterdir():
            if child.is_dir():
                out[child.name] = child
    return out


def read_games(league: str, year: str) -> tuple[dict[str, list[dict]], TeamShapes]:
    """ss id → jogos do atleta na liga/temporada; e o desenho de cada time em cada jogo."""
    path = partidas_path(league, year)
    out: dict[str, list[dict]] = defaultdict(list)
    shapes: TeamShapes = {}
    if not path.exists():
        return out, shapes
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        ev = json.loads(line)
        date = datetime.fromtimestamp(int(ev["ts"]), BRT).date().isoformat() if ev.get("ts") else None
        hs, as_ = (ev.get("score") or [None, None])[:2]
        for side, other in (("home", "away"), ("away", "home")):
            team = ev[side]
            roles = team_roles(team)
            slots = team_slots(team)
            pts = {
                int(p["s"]): (p["x"], p["y"])
                for p in team["players"]
                if p.get("s") is not None and "x" in p and (p.get("pc") or 0) >= MIN_POINTS_POS
            }
            shapes[(ev["event_id"], team.get("name"))] = {"form": team.get("formation"), "pts": pts}
            for p in team["players"]:
                if p.get("bench"):
                    # no banco sem entrar: só para o histórico da temporada (sem função/nota)
                    out[str(p["id"])].append({k: v for k, v in {
                        "d": date, "ev": ev["event_id"], "lg": league, "season": year,
                        "rd": ev.get("round"), "team": team.get("name"), "opp": ev[other].get("name"),
                        "v": "h" if side == "home" else "a",
                        "sc": f"{hs}-{as_}" if hs is not None and as_ is not None else None,
                        "bench": 1,
                    }.items() if v is not None})
                    continue
                if not p.get("min"):
                    continue
                g = {
                    "d": date,
                    "ev": ev["event_id"],
                    "lg": league,
                    "season": year,
                    "rd": ev.get("round"),
                    "team": team.get("name"),
                    "opp": ev[other].get("name"),
                    "v": "h" if side == "home" else "a",
                    "sc": f"{hs}-{as_}" if hs is not None and as_ is not None else None,
                    "min": p.get("min"),
                    "r": p.get("r"),
                    "sub": 1 if p.get("sub") else None,
                    "role": roles.get(int(p["id"])),
                    "form": team.get("formation"),
                    "slot": slots.get(int(p["id"])),
                    # coleta v2: gols, assistências, cartões e minuto de entrada/saída
                    "g": p.get("g"),
                    "a": p.get("a"),
                    "yc": p.get("yc"),
                    "rc": p.get("rc"),
                    "yrc": p.get("yrc"),
                    "in": p.get("in"),
                    "out": p.get("out"),
                }
                if "x" in p and (p.get("pc") or 0) >= MIN_POINTS_POS:
                    g["x"], g["y"] = p["x"], p["y"]
                out[str(p["id"])].append({k: v for k, v in g.items() if v is not None})
    return out, shapes


def summarize_shapes(played: list[dict], shapes: TeamShapes, total_min: int) -> list[dict]:
    """Vagas no esquema (formação + vaga no XI) com o desenho médio do time.

    O desenho é a posição média de cada vaga do XI nos jogos em que o time usou
    aquela formação com o atleta naquela vaga — os colegas dão o contexto
    ("volante pela direita no 4-2-3-1"). Reserva conta na vaga de quem substituiu.
    """
    groups: dict[tuple[str, int], list[dict]] = defaultdict(list)
    for g in played:
        if g.get("form") and g.get("slot") is not None:
            groups[(g["form"], g["slot"])].append(g)
    out = []
    for (form, slot), items in groups.items():
        info = slot_info(form, slot)
        if not info:
            continue
        acc: dict[int, list[tuple[float, float]]] = defaultdict(list)
        for g in items:
            team = shapes.get((g.get("ev"), g.get("team")))
            if not team or team.get("form") != form:
                continue
            for s, xy in team["pts"].items():
                acc[s].append(xy)
        if not acc.get(slot):
            continue
        pts = [
            [round(sum(x for x, _ in acc[s]) / len(acc[s]), 1), round(sum(y for _, y in acc[s]) / len(acc[s]), 1)]
            if acc.get(s)
            else None
            for s in range(11)
        ]
        mins = sum(g.get("min") or 0 for g in items)
        rated = [g["r"] for g in items if g.get("r")]
        out.append({
            "formation": form,
            "slot": slot,
            "code": info["code"],
            "side": info["side"],
            "label": info["label"],
            "games": len(items),
            "starts": sum(1 for g in items if not g.get("sub")),
            "minutes": mins,
            "share": round(100 * mins / total_min, 1),
            "rating": round(sum(rated) / len(rated), 2) if rated else None,
            "pts": pts,
        })
    out.sort(key=lambda r: (-r["minutes"], -r["games"]))
    return out[:MAX_SHAPES]


def summarize(games: list[dict], shapes: TeamShapes | None = None) -> dict | None:
    """Bloco `match_positions` de uma linha (uma liga+temporada)."""
    played = [g for g in games if g.get("role")]
    if not played:
        return None
    by_role: dict[str, list[dict]] = defaultdict(list)
    for g in played:
        by_role[g["role"]].append(g)
    total_min = sum(g.get("min") or 0 for g in played) or 1
    roles = []
    for code, items in by_role.items():
        mins = sum(g.get("min") or 0 for g in items)
        pos = [g for g in items if "x" in g]
        w = sum(g.get("min") or 0 for g in pos) or 1
        rated = [g["r"] for g in items if g.get("r")]
        forms = Counter(g.get("form") for g in items if g.get("form") and not g.get("sub"))
        roles.append({
            "code": code,
            "label": ROLE_LABELS.get(code, code),
            "games": len(items),
            "starts": sum(1 for g in items if not g.get("sub")),
            "minutes": mins,
            "share": round(100 * mins / total_min, 1),
            "x": round(sum(g["x"] * (g.get("min") or 0) for g in pos) / w, 1) if pos else None,
            "y": round(sum(g["y"] * (g.get("min") or 0) for g in pos) / w, 1) if pos else None,
            "rating": round(sum(rated) / len(rated), 2) if rated else None,
            "formation": forms.most_common(1)[0][0] if forms else None,
        })
    roles.sort(key=lambda r: (-r["minutes"], -r["games"]))
    codes = [r["code"] for r in roles]
    rated = [g["r"] for g in played if g.get("r")]
    return {
        "source": "SofaScore",
        "games": len(played),
        "starts": sum(1 for g in played if not g.get("sub")),
        "minutes": sum(g.get("min") or 0 for g in played),
        "rating": round(sum(rated) / len(rated), 2) if rated else None,
        "rating_games": len(rated),
        "roles": roles,
        "shapes": summarize_shapes(played, shapes or {}, total_min),
        # um ponto por jogo: [x, y, índice da função em roles, minutos]
        "points": [[g["x"], g["y"], codes.index(g["role"]), g.get("min") or 0] for g in played if "x" in g],
    }


def iter_rows(directory: Path):
    """(arquivo, blob, lista de linhas) de players, family-* e profiles."""
    files = [directory / "players.json", *sorted(directory.glob("family-*.json"))]
    if (directory / "profiles").is_dir():
        files += sorted((directory / "profiles").glob("*.json"))
    for path in files:
        blob = load_json(path, None)
        if blob is None:
            continue
        if isinstance(blob, list):
            rows = blob
        elif isinstance(blob.get("players"), list):
            rows = blob["players"]
        elif blob.get("player_id"):
            rows = [blob]
        else:
            continue
        yield path, blob, rows


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--liga", action="append", default=None)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    leagues = args.liga or ["serie-a"]

    OUT.mkdir(parents=True, exist_ok=True)
    per_ss: dict[str, list[dict]] = defaultdict(list)
    # mantém jogos de ligas que não estão sendo reprocessadas
    for f in OUT.glob("*.json"):
        if f.stem.isdigit():
            blob = load_json(f, {})
            per_ss[f.stem] = [g for g in blob.get("games", []) if g.get("lg") not in leagues]

    for league in leagues:
        for year, directory in sorted(season_dirs(league).items()):
            games, shapes = read_games(league, year)
            if not games:
                log(f"[{league} {year}] sem partidas.jsonl — pulando")
                continue
            for sid, items in games.items():
                per_ss[sid].extend(items)
            stamped = changed = 0
            for path, blob, rows in iter_rows(directory):
                dirty = False
                for row in rows:
                    sid = str(row.get("sofascore_id") or "")
                    block = summarize(games.get(sid, []), shapes) if sid else None
                    if block:
                        block["league"] = league_name(league)
                        if path.name == "players.json":
                            stamped += 1
                    if row.get("match_positions") != block:
                        if block:
                            row["match_positions"] = block
                        else:
                            row.pop("match_positions", None)
                        dirty = True
                if dirty:
                    changed += 1
                    if not args.dry_run:
                        path.write_text(dumps_json(blob), encoding="utf-8")
            total = len(load_json(directory / "players.json", {}).get("players", []))
            log(f"[{league} {year}] {sum(len(v) for v in games.values())} atuações · "
                f"{stamped}/{total} linhas com posição por jogo · {changed} arquivos")

    # tm → ids SofaScore, só do atleta dono do tm: uma âncora tm errada (homônimo de
    # outro clube) não pode juntar a nota de um atleta ao match log de outro.
    tm_owners: dict[str, dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))
    tm_rows: dict[str, Counter] = defaultdict(Counter)
    for league_dir in DATA.iterdir():
        if not (league_dir / "meta.json").exists():
            continue
        for directory in season_dirs(league_dir.name).values():
            blob = load_json(directory / "players.json", {})
            for row in blob.get("players", []) if isinstance(blob, dict) else []:
                tm = str((row.get("transfermarkt") or {}).get("id") or "")
                if not tm:
                    continue
                owner = str(row.get("athlete_id") or row.get("person_key") or row.get("player_id"))
                tm_rows[tm][owner] += 1
                sid = str(row.get("sofascore_id") or "")
                if sid and per_ss.get(sid):
                    tm_owners[tm][owner].add(sid)
    by_tm: dict[str, set[str]] = {}
    shared = 0
    for tm, owners in tm_owners.items():
        ranking = tm_rows[tm].most_common()
        if len(ranking) > 1:
            shared += 1
            if ranking[0][1] == ranking[1][1]:
                continue  # empate: dono incerto, sem nota no match log
        ids = owners.get(ranking[0][0])
        if ids:
            by_tm[tm] = ids
    log(f"tm_ids com 2+ atletas (âncora tm a revisar): {shared}")

    if not args.dry_run:
        for sid, items in per_ss.items():
            if not items:
                (OUT / f"{sid}.json").unlink(missing_ok=True)  # atleta sem jogo nas ligas atuais
                continue
            items.sort(key=lambda g: (g.get("d") or "", g.get("ev") or 0))
            (OUT / f"{sid}.json").write_text(
                dumps_json({"ss_id": sid, "games": items}, indent=None), encoding="utf-8")
        (OUT / "by-tm.json").write_text(
            dumps_json({tm: sorted(s) for tm, s in sorted(by_tm.items())}, indent=None), encoding="utf-8")
    log(f"match-ratings: {sum(1 for v in per_ss.values() if v)} atletas SofaScore · {len(by_tm)} tm_ids ligados")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
