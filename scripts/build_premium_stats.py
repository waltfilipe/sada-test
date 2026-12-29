#!/usr/bin/env python3
"""Stats premium guardadas (só dados: o site ainda não lê estes arquivos).

Por liga+temporada do site, a partir das coletas SofaScore (``SOFASCORE_DIR``, padrão
../sofascore-download) e, onde existe, do mapa de ações (data/action-maps/{liga}-{ano}):

  2  qualidade do chute     xGOT − xG por chute sem pênalti (xGOT ausente = 0: fora/bloqueado),
                            também só nos chutes no gol (colocação).
  3  xA pelas coordenadas   xG do chute que o passe-chave gerou: por jogo e time, passe-chave
                            (bit 2) casado 1-para-1 com um chute do companheiro pelo fim do passe
                            (no ponto do chute ou no início da condução que terminou nele);
                            assistências vão primeiro para os chutes que viraram gol. Sem casar
                            nada à força: 90–91% das assistências caem num gol antes da regra.
                            + passes para trás da linha de fundo (certos; x ≥ 92 fora do meio,
                            voltam 3+ un. e terminam dentro da área por dentro).
  4  valor com bola         ganho = ΔxT dos passes certos de bola rolando + xT ganho nas conduções;
                            custo = xT do adversário no ponto da perda (passe/cruzamento errado →
                            fim; drible errado → local), espelhado (100 − x, 100 − y); líquido.
  5  perdas perigosas       perdas no próprio terço (x < 33,3) + custo das perdas (/90).
  6  valor defensivo        xT do adversário (espelhado) no ponto dos desarmes certos,
                            interceptações, bloqueios, cortes certos e recuperações.
  7  pressão alta           desarme certo/interceptação/recuperação com x ≥ 60 e quantas viraram
                            chute (condução do ponto que terminou em chute, ou passe-chave saindo
                            do ponto ou do fim dessa condução).
  8  ações que geram chute  passes-chave + conduções que terminaram em chute + dribles nelas +
                            bolas altas recuperadas que viraram chute; xG criado = xA + xG dos
                            chutes depois das conduções.
  9  perfil de progressão   metros para frente/90 com passes certos (sem escanteio/saída) e com
                            conduções; parcela da condução.
 10  onde tem a bola        xT médio dos pontos onde o atleta tem a bola (início de passe,
                            condução e drible, ponto único por jogo) + % no terço final por
                            dentro (21 ≤ y ≤ 79), na zona 14 e nos meios-espaços.
 11  contexto de jogo       nota média (jogos de 45+ min) contra os 6 primeiros da tabela da
                            temporada × o resto; minutos, xG sem pênalti e gols perdendo,
                            empatando e ganhando (placar refeito chute a chute, minutos pela
                            janela em campo — mesma regra do build_shot_context.py).

Itens 3–10 só onde há mapa de ações (jogos v2, que separam certo/errado; minutos desses jogos).
Item 2 e a parte de placar do 11 precisam de finalizacoes.csv; a nota do 11 só do partidas.jsonl
(estaduais e Série C entram só com ela).

Saída: data/premium-stats/{liga}-{ano}.json (compacto)::

    {"meta": {...definições, fontes, top6...},
     "p": {ss: {"ath", "pid", "name", "club", "fam", "min", "map_min",
                "shot", "xa", "val", "loss", "def", "press", "sca", "prog", "recv", "ctx",
                "pct": {chave: 0–100}}}}

Percentil na família do site (linha com sofascore_id; sem linha, família pela posição SofaScore),
contra quem tem 450+ min (minutos do mapa para os itens 3–10). pct maior = melhor (perdas
invertidas).

    python scripts/build_premium_stats.py                 # todas as ligas+temporadas possíveis
    python scripts/build_premium_stats.py --league serie-a --season 2026
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_action_links import link_game  # noqa: E402

DATA = ROOT / "data"
MAPS = DATA / "action-maps"
OUT = DATA / "premium-stats"
SOFASCORE_DIR = Path(os.environ.get("SOFASCORE_DIR", ROOT.parent / "sofascore-download"))
XT_GRID = DATA / "pass-value" / "models" / "xt-top5-16x12.json"

REF_MINUTES = 450
GAME_MIN = 90.0
MIN_SHOTS = 20          # percentil da qualidade do chute (oscila muito com poucos chutes)
MIN_KP = 10             # percentil do xA por passe-chave
MIN_POINTS = 100        # percentil do "onde tem a bola"
MIN_GAMES_SPLIT = 3     # nota contra top-6 × resto
FAR_M = 8.0             # passe-chave casado além disso = casamento duvidoso (contado à parte)

# liga do site → pastas da coleta (a primeira é a principal; as outras são recortes do mesmo
# campeonato, unidos sem repetir jogo nem chute)
NATIONAL = {
    "serie-a": ["serie-a"], "serie-b": ["serie-b"], "serie-c": ["serie-c"],
    "arg-primera": ["arg-primera", "arg-apertura", "arg-copa-liga"],
    "arg-nacional": ["arg-nacional"],
    "bol-primera": ["bol-primera"],
    "chi-primera": ["chi-primera"], "chi-ascenso": ["chi-ascenso"],
    "col-primera": ["col-primera", "col-finalizacao"], "col-segunda": ["col-segunda"],
    "ecu-primera": ["ecu-primera"], "ecu-segunda": ["ecu-segunda"],
    "par-primera": ["par-primera", "pry-apertura", "pry-clausura"],
    "par-segunda": ["par-segunda", "pry-intermedia"],
    "per-primera": ["per-primera"],
    "uru-primera": ["uru-primera", "ury-primera"], "uru-segunda": ["uru-segunda", "ury-segunda"],
    "ven-primera": ["ven-primera"],
}
POS_FAM = {"G": "goleiros", "D": "zagueiros", "M": "meio-campistas", "F": "atacantes"}
XP_FAM = {"gk": "goleiros", "cb": "zagueiros", "fb": "laterais", "mf": "meio-campistas", "fw": "atacantes"}

BOX_X = 100 - 16.5 / 105 * 100
BOX_Y0, BOX_Y1 = 50 - 40.3 / 68 * 50, 50 + 40.3 / 68 * 50
FINAL_THIRD = 100 * 2 / 3
OWN_THIRD = 100 / 3
HIGH_X = 60.0

# pct com leitura invertida (menos = melhor)
LOWER_BETTER = {"loss.cost_p90", "loss.danger_p90", "loss.n_p90"}


# ------------------------------------------------------------------ util
def fnum(v) -> float | None:
    try:
        return float(v) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def rnd(v: float | None, d: int = 3) -> float | None:
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else round(v, d)


def dist(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 1.05, (a[1] - b[1]) * 0.68)


def is_corner(x, y) -> bool:
    return x >= 99 and (y <= 1 or y >= 99)


def is_kickoff(x, y) -> bool:
    return abs(x - 50) < 1.2 and abs(y - 50) < 1.2


def in_box(x, y) -> bool:
    return x >= BOX_X and BOX_Y0 <= y <= BOX_Y1


_GRID: np.ndarray | None = None


def xt(x: float, y: float) -> float:
    """xT interpolado (mesma conta de engine/action_insights.xt_at, sem as dependências dela)."""
    global _GRID
    if _GRID is None:
        _GRID = np.array(json.loads(XT_GRID.read_text(encoding="utf-8"))["grid"], dtype=float)
    rows, cols = _GRID.shape
    x = min(max(float(x), 0.0), 100.0)
    ysb = 80 - min(max(float(y), 0.0), 100.0) * 0.8
    cx = min(max(x / 100 * cols - 0.5, 0), cols - 1)
    cy = min(max(ysb / 80 * rows - 0.5, 0), rows - 1)
    x0, y0 = int(cx), int(cy)
    x1, y1 = min(x0 + 1, cols - 1), min(y0 + 1, rows - 1)
    fx, fy = cx - x0, cy - y0
    top = _GRID[y0, x0] * (1 - fx) + _GRID[y0, x1] * fx
    bot = _GRID[y1, x0] * (1 - fx) + _GRID[y1, x1] * fx
    return float(top * (1 - fy) + bot * fy)


def opp_xt(x: float, y: float) -> float:
    return xt(100 - x, 100 - y)


def pct_rank(values: list[float], v: float) -> int:
    if not values:
        return 50
    below = sum(1 for x in values if x < v)
    ties = sum(1 for x in values if x == v)
    return int(round((below + 0.5 * ties) / len(values) * 100))


def per90(v: float, minutes: float) -> float | None:
    return rnd(v * 90 / minutes) if minutes else None


# ------------------------------------------------------------------ fontes
def raw_dirs(league: str, season: str) -> list[Path]:
    if league.startswith("est-"):
        d = SOFASCORE_DIR / "estaduais" / league[4:] / season
        return [d] if d.is_dir() else []
    return [d for f in NATIONAL.get(league, []) if (d := SOFASCORE_DIR / "nacionais" / f / season).is_dir()]


def load_raw(dirs: list[Path]) -> tuple[dict[int, dict], list[dict]]:
    games: dict[int, dict] = {}
    shots: dict[str, dict] = {}
    for d in dirs:
        p = d / "partidas.jsonl"
        if p.is_file():
            for line in p.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    g = json.loads(line)
                    games.setdefault(int(g["event_id"]), g)
        f = d / "finalizacoes.csv"
        if f.is_file():
            with f.open(encoding="utf-8-sig") as fh:
                for r in csv.DictReader(fh):
                    shots.setdefault(r["shot_id"] or f'{r["event_id"]}-{len(shots)}', r)
    return games, list(shots.values())


def site_rows(league: str, season: str) -> dict[str, dict]:
    """ss → {fam, ath, pid, name, club} das linhas do site (raiz = temporada corrente)."""
    base = DATA / league
    meta = base / "meta.json"
    root_season = str(json.loads(meta.read_text(encoding="utf-8")).get("season")) if meta.is_file() else None
    folder = base if season == root_season else base / "seasons" / season
    out: dict[str, dict] = {}
    for path in sorted(folder.glob("family-*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        rows = data["players"] if isinstance(data, dict) else data
        fam = path.stem[len("family-"):]
        for r in rows:
            ss = str(r.get("sofascore_id") or "")
            if not ss:
                continue
            prev = out.get(ss)
            if prev and (prev["min"] or 0) >= (r.get("minutes") or 0):
                continue
            out[ss] = {"fam": r.get("position_family") or fam, "ath": r.get("athlete_id"), "pid": r.get("player_id"),
                       "name": r.get("name_display") or r.get("name"), "club": r.get("club") or r.get("team"),
                       "min": r.get("minutes") or 0}
    return out


def league_seasons(league: str) -> list[str]:
    base = DATA / league
    if not base.is_dir():
        return []
    out = []
    meta = base / "meta.json"
    if meta.is_file():
        s = json.loads(meta.read_text(encoding="utf-8")).get("season")
        if s:
            out.append(str(s))
    seasons = base / "seasons"
    if seasons.is_dir():
        out += [p.name for p in seasons.iterdir() if p.is_dir() and p.name.isdigit()]
    return sorted(set(out))


# ------------------------------------------------------------------ partidas / placar
def player_windows(game: dict) -> dict[int, tuple[float, float, str]]:
    """id → (entrou, saiu, lado) — mesma regra aproximada do build_shot_context.py."""
    out: dict[int, tuple[float, float, str]] = {}
    for side in ("home", "away"):
        for p in (game.get(side) or {}).get("players") or []:
            mins = p.get("min") or 0
            if not mins:
                continue
            if p.get("sub"):
                start = float(p["in"]) if p.get("in") is not None else max(0.0, GAME_MIN - mins)
                end = float(p["out"]) if p.get("out") is not None else GAME_MIN
            else:
                start = 0.0
                end = float(p["out"]) if p.get("out") is not None else min(GAME_MIN, float(mins))
            out[int(p["id"])] = (start, min(end, GAME_MIN), side)
    return out


def standings(games: dict[int, dict]) -> list[str]:
    pts: Counter = Counter()
    gd: Counter = Counter()
    gf: Counter = Counter()
    for g in games.values():
        sc = g.get("score")
        h, a = (g.get("home") or {}).get("name"), (g.get("away") or {}).get("name")
        if not sc or sc[0] is None or sc[1] is None or not h or not a:
            continue
        hs, as_ = int(sc[0]), int(sc[1])
        pts[h] += 3 if hs > as_ else 1 if hs == as_ else 0
        pts[a] += 3 if as_ > hs else 1 if hs == as_ else 0
        gd[h] += hs - as_
        gd[a] += as_ - hs
        gf[h] += hs
        gf[a] += as_
    return sorted(pts, key=lambda t: (-pts[t], -gd[t], -gf[t], t))


def context_items(games: dict[int, dict], shots: list[dict], top6: set[str], has_xg: bool) -> dict[int, dict]:
    P: dict[int, dict] = defaultdict(lambda: defaultdict(float))
    # nota contra top-6 × resto
    for g in games.values():
        for side, other in (("home", "away"), ("away", "home")):
            opp = (g.get(other) or {}).get("name")
            for p in (g.get(side) or {}).get("players") or []:
                if (p.get("min") or 0) >= 45 and p.get("r") is not None:
                    k = "top" if opp in top6 else "rest"
                    P[int(p["id"])][f"r_{k}_sum"] += float(p["r"])
                    P[int(p["id"])][f"n_{k}"] += 1
    # placar chute a chute
    by_game: dict[int, list[dict]] = defaultdict(list)
    for r in shots:
        by_game[int(r["event_id"])].append(r)
    for eid, rows in by_game.items():
        g = games.get(eid)
        if not g:
            continue
        rows.sort(key=lambda r: (int(r["time_seconds"] or 0), int(r["shot_id"] or 0)))
        game_xg = has_xg and any(fnum(r["xg"]) is not None for r in rows)
        score = {"home": 0, "away": 0}
        marks: list[tuple[float, int, int]] = [(0.0, 0, 0)]  # (minuto, gols casa, gols fora) a partir dali
        for r in rows:
            side = "home" if r["is_home"] in ("1", "True", "true") else "away"
            other = "away" if side == "home" else "home"
            own = r["own_goal"] == "1"
            pid = int(r["player_id"]) if r["player_id"] else None
            diff = score[side] - score[other]
            state = "l" if diff < 0 else "w" if diff > 0 else "d"
            if pid is not None and not own:
                if r["situation"] != "penalty" and game_xg:
                    P[pid][f"npxg_{state}"] += fnum(r["xg"]) or 0.0
                if r["is_goal"] == "1":
                    P[pid][f"g_{state}"] += 1
            if r["is_goal"] == "1" or own:
                ben = side if r["is_goal"] == "1" else other
                score[ben] += 1
                marks.append((min(GAME_MIN, int(r["time_seconds"] or 0) / 60.0), score["home"], score["away"]))
        for pid, (start, end, side) in player_windows(g).items():
            for i, (t0, hg, ag) in enumerate(marks):
                t1 = marks[i + 1][0] if i + 1 < len(marks) else GAME_MIN
                overlap = max(0.0, min(end, t1) - max(start, t0))
                if overlap <= 0:
                    continue
                diff = (hg - ag) if side == "home" else (ag - hg)
                st = "l" if diff < 0 else "w" if diff > 0 else "d"
                P[pid][f"min_{st}"] += overlap
                if game_xg:
                    P[pid][f"xmin_{st}"] += overlap
    out: dict[int, dict] = {}
    for pid, v in P.items():
        o: dict = {}
        for k in ("top", "rest"):
            n = int(v.get(f"n_{k}", 0))
            if n:
                o[f"r_{k}"] = rnd(v[f"r_{k}_sum"] / n, 2)
                o[f"n_{k}"] = n
        if o.get("n_top", 0) >= MIN_GAMES_SPLIT and o.get("n_rest", 0) >= MIN_GAMES_SPLIT:
            o["r_delta"] = rnd(o["r_top"] - o["r_rest"], 2)
        if any(k.startswith("min_") for k in v):
            for s in ("l", "d", "w"):
                m = v.get(f"min_{s}", 0.0)
                o[f"min_{s}"] = round(m)
                o[f"g_{s}"] = int(v.get(f"g_{s}", 0))
                xm = v.get(f"xmin_{s}", 0.0)
                if has_xg and xm:
                    o[f"npxg_{s}"] = rnd(v.get(f"npxg_{s}", 0.0))
                    if xm >= 90:  # minutos só dos jogos com xG (cobertura parcial em algumas ligas)
                        o[f"npxg90_{s}"] = per90(v.get(f"npxg_{s}", 0.0), xm)
        if o:
            out[pid] = o
    return out


def shot_items(shots: list[dict]) -> dict[int, dict]:
    P: dict[int, dict] = defaultdict(lambda: defaultdict(float))
    for r in shots:
        if r["own_goal"] == "1" or r["situation"] == "penalty" or not r["player_id"]:
            continue
        xg = fnum(r["xg"])
        if xg is None:
            continue
        xgot = fnum(r["xgot"]) or 0.0
        v = P[int(r["player_id"])]
        v["n"] += 1
        v["xg"] += xg
        v["xgot"] += xgot
        v["g"] += r["is_goal"] == "1"
        if r["on_target"] in ("1", "True", "true") or (fnum(r["xgot"]) or 0) > 0:
            v["n_ot"] += 1
            v["xg_ot"] += xg
            v["xgot_ot"] += xgot
    out = {}
    for pid, v in P.items():
        n, n_ot = int(v["n"]), int(v["n_ot"])
        o = {"n": n, "n_ot": n_ot, "g": int(v["g"]), "xg": rnd(v["xg"]), "xgot": rnd(v["xgot"]),
             "gx": rnd(v["xgot"] - v["xg"]), "sq": rnd((v["xgot"] - v["xg"]) / n)}
        if n_ot:
            o["sq_ot"] = rnd((v["xgot_ot"] - v["xg_ot"]) / n_ot)
        out[pid] = o
    return out


# ------------------------------------------------------------------ mapa de ações
def open_play_pass(a) -> bool:
    return a[0] in ("p", "c") and not is_corner(a[1], a[2]) and not is_kickoff(a[1], a[2])


def is_cutback(a) -> bool:
    x, y, ex, ey = a[1], a[2], a[3], a[4]
    return (ex is not None and x >= 92 and abs(y - 50) >= 10 and ex <= x - 3 and ex >= BOX_X
            and abs(ey - 50) <= 18)


def map_items(folder: Path, shots: list[dict]) -> tuple[dict[str, dict], dict]:
    xg_games = {int(r["event_id"]) for r in shots if fnum(r["xg"]) is not None}
    maps: dict[str, dict[int, dict]] = {}
    fam_xp: dict[str, str] = {}
    for path in sorted(folder.glob("[0-9]*.json")):
        blob = json.loads(path.read_text(encoding="utf-8"))
        ss = str(blob["ss"])
        maps[ss] = {g["e"]: g for g in blob["games"] if not g.get("no_outcome")}
        fam_xp[ss] = (blob.get("ins") or {}).get("fam")

    # chutes no referencial do mapa, por jogo e lado
    team_shots: dict[tuple[int, str], list[dict]] = defaultdict(list)
    own_shots: dict[tuple[str, int], list[tuple[int, tuple[float, float]]]] = defaultdict(list)
    for r in shots:
        if r["own_goal"] == "1" or r["situation"] in ("penalty", "free-kick") or not r["player_id"]:
            continue
        eid = int(r["event_id"])
        side = "h" if r["is_home"] in ("1", "True", "true") else "a"
        s = {"pid": r["player_id"], "pt": (100 - float(r["x"]), 100 - float(r["y"])),
             "xg": fnum(r["xg"]) or 0.0, "goal": r["is_goal"] == "1"}
        idx = len(team_shots[(eid, side)])
        team_shots[(eid, side)].append(s)
        own_shots[(r["player_id"], eid)].append((idx, s["pt"]))

    acc: dict[str, dict] = defaultdict(lambda: defaultdict(float))
    kp_by_side: dict[tuple[int, str], list[tuple[str, int, tuple[float, float], int]]] = defaultdict(list)
    far = matched_assist_goal = assists = 0

    for ss, games in maps.items():
        v = acc[ss]
        for e, g in games.items():
            side = g["v"]
            v["map_min"] += g.get("min") or 0
            if e in xg_games:
                v["xg_min"] += g.get("min") or 0
            acts = g["a"]
            # passe-chave para o xA
            for i, a in enumerate(acts):
                if a[5] & 2:
                    pt = (a[3], a[4]) if a[3] is not None else (a[1], a[2])
                    kp_by_side[(e, side)].append((ss, i, pt, a[5]))
                    v["kp_n"] += 1
            # 4/5/9: ganho, perdas, metros
            for a in acts:
                t = a[0]
                if open_play_pass(a) and a[3] is not None:
                    if a[5] & 1:
                        v["gain_pass"] += xt(a[3], a[4]) - xt(a[1], a[2])
                        v["pass_m"] += max(0.0, a[3] - a[1]) * 1.05
                        if is_cutback(a):
                            v["cb_n"] += 1
                            v["cb_kp"] += bool(a[5] & 2)
                    else:
                        px, py = a[3], a[4]
                        v["loss_n"] += 1
                        v["loss_cost"] += opp_xt(px, py)
                        v["loss_danger"] += px < OWN_THIRD
                elif t == "bc" and a[3] is not None:
                    v["gain_carry"] += a[6] if len(a) > 6 and a[6] is not None else xt(a[3], a[4]) - xt(a[1], a[2])
                    v["carry_m"] += max(0.0, a[3] - a[1]) * 1.05
                elif t == "dr" and not a[5] & 1:
                    v["loss_n"] += 1
                    v["loss_cost"] += opp_xt(a[1], a[2])
                    v["loss_danger"] += a[1] < OWN_THIRD
                # 6: valor defensivo
                if (t in ("int", "blk", "rec")) or (t in ("tk", "clr") and a[5] & 1):
                    v["def_n"] += 1
                    v["def_val"] += opp_xt(a[1], a[2])
            # 10: onde tem a bola
            pts = set()
            for a in acts:
                if a[0] in ("bc", "dr") or open_play_pass(a):
                    pts.add((round(a[1], 1), round(a[2], 1)))
            for x, y in pts:
                v["pts_n"] += 1
                v["pts_xt"] += xt(x, y)
                if x >= FINAL_THIRD and 21 <= y <= 79:
                    v["pts_ft_in"] += 1
                    if x < BOX_X and 37 <= y <= 63:
                        v["pts_z14"] += 1
                    elif not 37 <= y <= 63:
                        v["pts_hs"] += 1
            # 8: condução → chute (mesma regra do build_action_links.py)
            mine = own_shots.get((ss, e), [])
            cs, _rp, _w = link_game(acts, mine)
            cs_carry = {row[0] for row in cs}
            for ci, si, di in cs:
                v["cs_n"] += 1
                v["cs_xg"] += team_shots[(e, side)][si]["xg"] if si < len(team_shots[(e, side)]) else 0.0
                v["ds_n"] += di >= 0
            # 7: pressão alta
            carry_from = {}
            for i, a in enumerate(acts):
                if a[0] == "bc" and a[3] is not None:
                    carry_from.setdefault((a[1], a[2]), i)
            kp_from = [(a[1], a[2]) for a in acts if a[0] in ("p", "c") and a[5] & 2]
            wins = {}
            for i, a in enumerate(acts):
                if a[1] >= HIGH_X and (a[0] in ("int", "rec") or (a[0] == "tk" and a[5] & 1)):
                    wins.setdefault((a[1], a[2]), i)
            for xy in wins:
                v["hp_n"] += 1
                shot = False
                ci = carry_from.get(xy)
                if ci is not None:
                    c = acts[ci]
                    shot = ci in cs_carry or any(dist((c[3], c[4]), k) <= 0.5 for k in kp_from)
                if not shot:
                    shot = any(dist(xy, k) <= 0.5 for k in kp_from)
                v["hp_shot"] += shot

    # 3: xA — passe-chave → chute do companheiro
    for (e, side), ks in kp_by_side.items():
        ss_ = team_shots.get((e, side), [])
        if not ss_:
            continue
        recv = []
        for s in ss_:
            pts = [s["pt"]]
            sg = maps.get(s["pid"], {}).get(e)
            if sg:
                pts += [(a[1], a[2]) for a in sg["a"]
                        if a[0] == "bc" and a[3] is not None and dist((a[3], a[4]), s["pt"]) <= 1.5]
            recv.append(pts)
        cand = [(min(dist(k[2], p) for p in recv[si]), ki, si)
                for ki, k in enumerate(ks) for si, s in enumerate(ss_) if s["pid"] != k[0]]
        cand.sort()
        uk: set[int] = set()
        us: set[int] = set()
        # 1º assistências ↔ gols, depois o resto
        for stage in (True, False):
            for m, ki, si in cand:
                if ki in uk or si in us:
                    continue
                if stage and not (ks[ki][3] & 8 and ss_[si]["goal"]):
                    continue
                uk.add(ki)
                us.add(si)
                v = acc[ks[ki][0]]
                v["kp_matched"] += 1
                if e in xg_games:
                    v["kp_xg"] += 1
                    v["xa"] += ss_[si]["xg"]
                if m > FAR_M:
                    v["kp_far"] += 1
                    far += 1
        assists += sum(1 for k in ks if k[3] & 8)
    stats = {"kp_far": far, "assists": assists, "xg_games": len(xg_games)}

    out: dict[str, dict] = {}
    for ss, v in acc.items():
        m = v["map_min"]
        if not m:
            continue
        gain = v["gain_pass"] + v["gain_carry"]
        o = {"map_min": round(m), "fam_xp": fam_xp.get(ss)}
        kp = int(v["kp_n"])
        xm = v["xg_min"]  # xA e xG criado: só jogos com xG (minutos desses jogos)
        o["xa"] = {"kp": kp, "matched": int(v["kp_matched"]), "far": int(v["kp_far"]),
                   "xa": rnd(v["xa"]) if xm else None, "xg_min": round(xm),
                   "xa_p90": per90(v["xa"], xm) if xm else None,
                   "xa_kp": rnd(v["xa"] / v["kp_xg"]) if v["kp_xg"] else None,
                   "cb": int(v["cb_n"]), "cb_kp": int(v["cb_kp"]), "cb_p90": per90(v["cb_n"], m)}
        o["val"] = {"gain_pass_p90": per90(v["gain_pass"], m), "gain_carry_p90": per90(v["gain_carry"], m),
                    "gain_p90": per90(gain, m), "cost_p90": per90(v["loss_cost"], m),
                    "net_p90": per90(gain - v["loss_cost"], m)}
        o["loss"] = {"n": int(v["loss_n"]), "n_p90": per90(v["loss_n"], m), "danger": int(v["loss_danger"]),
                     "danger_p90": per90(v["loss_danger"], m), "cost_p90": per90(v["loss_cost"], m),
                     "cost_per_loss": rnd(v["loss_cost"] / v["loss_n"]) if v["loss_n"] else None}
        o["def"] = {"n": int(v["def_n"]), "val_p90": per90(v["def_val"], m),
                    "val_per_action": rnd(v["def_val"] / v["def_n"]) if v["def_n"] else None}
        o["press"] = {"n": int(v["hp_n"]), "shot": int(v["hp_shot"]), "p90": per90(v["hp_n"], m),
                      "shot_p90": per90(v["hp_shot"], m)}
        sca = kp + v["cs_n"] + v["ds_n"] + v["hp_shot"]
        o["sca"] = {"n": int(sca), "kp": kp, "carry_shot": int(v["cs_n"]), "drib_shot": int(v["ds_n"]),
                    "press_shot": int(v["hp_shot"]), "p90": per90(sca, m),
                    "xg_created": rnd(v["xa"] + v["cs_xg"]) if xm else None,
                    "xgc_p90": per90(v["xa"] + v["cs_xg"], xm) if xm else None}
        tot = v["pass_m"] + v["carry_m"]
        o["prog"] = {"pass_m_p90": per90(v["pass_m"], m), "carry_m_p90": per90(v["carry_m"], m),
                     "total_m_p90": per90(tot, m), "carry_share": rnd(100 * v["carry_m"] / tot, 1) if tot else None}
        n = v["pts_n"]
        o["recv"] = {"n": int(n), "xt_mean": rnd(v["pts_xt"] / n, 4) if n else None,
                     "ft_in_pct": rnd(100 * v["pts_ft_in"] / n, 1) if n else None,
                     "z14_pct": rnd(100 * v["pts_z14"] / n, 1) if n else None,
                     "hs_pct": rnd(100 * v["pts_hs"] / n, 1) if n else None}
        out[ss] = o
    return out, stats


# ------------------------------------------------------------------ percentis e saída
PCT_KEYS = {
    "shot.sq": ("min", lambda r: (r.get("shot") or {}).get("n", 0) >= MIN_SHOTS),
    "shot.sq_ot": ("min", lambda r: (r.get("shot") or {}).get("n_ot", 0) >= MIN_SHOTS // 2),
    "xa.xa_p90": ("xg", None), "xa.xa_kp": ("xg", lambda r: (r.get("xa") or {}).get("matched", 0) >= MIN_KP),
    "xa.cb_p90": ("map", None),
    "val.net_p90": ("map", None), "val.gain_p90": ("map", None),
    "loss.cost_p90": ("map", None), "loss.danger_p90": ("map", None), "loss.n_p90": ("map", None),
    "def.val_p90": ("map", None),
    "press.p90": ("map", None), "press.shot_p90": ("map", None),
    "sca.p90": ("map", None), "sca.xgc_p90": ("xg", None),
    "prog.total_m_p90": ("map", None), "prog.pass_m_p90": ("map", None), "prog.carry_m_p90": ("map", None),
    "recv.xt_mean": ("map", lambda r: (r.get("recv") or {}).get("n", 0) >= MIN_POINTS),
    "recv.ft_in_pct": ("map", lambda r: (r.get("recv") or {}).get("n", 0) >= MIN_POINTS),
    "ctx.r_top": ("min", lambda r: (r.get("ctx") or {}).get("n_top", 0) >= MIN_GAMES_SPLIT),
    "ctx.r_delta": ("min", lambda r: "r_delta" in (r.get("ctx") or {})),
}


def get_path(r: dict, key: str):
    block, field = key.split(".")
    return (r.get(block) or {}).get(field)


def add_percentiles(players: dict[str, dict]) -> None:
    for key, (basis, extra) in PCT_KEYS.items():
        by_fam: dict[str, list[float]] = defaultdict(list)
        ok = {}
        for ss, r in players.items():
            val = get_path(r, key)
            minutes = (r.get("map_min") if basis == "map" else (r.get("xa") or {}).get("xg_min") if basis == "xg"
                       else r.get("min")) or 0
            if val is None or (extra and not extra(r)):
                continue
            ok[ss] = val
            if minutes >= REF_MINUTES:
                by_fam[r["fam"]].append(val)
        for ss, val in ok.items():
            ref = by_fam.get(players[ss]["fam"], [])
            if len(ref) < 8:
                continue
            p = pct_rank(ref, val)
            players[ss].setdefault("pct", {})[key] = 100 - p if key in LOWER_BETTER else p


def build(league: str, season: str) -> dict | None:
    dirs = raw_dirs(league, season)
    if not dirs:
        return None
    games, shots = load_raw(dirs)
    if not games:
        return None
    has_xg = any(fnum(r.get("xg")) for r in shots)
    table = standings(games)
    top6 = set(table[:6])
    site = site_rows(league, season)
    map_dir = MAPS / f"{league}-{season}"
    has_map = map_dir.is_dir() and any(map_dir.glob("[0-9]*.json"))

    ath_by_ss = {}
    if has_map and (map_dir / "index.json").is_file():
        for ath, ss in json.loads((map_dir / "index.json").read_text(encoding="utf-8")).get("ath", {}).items():
            ath_by_ss.setdefault(str(ss), ath)

    base: dict[str, dict] = {}
    for g in games.values():
        for side in ("home", "away"):
            team = (g.get(side) or {}).get("name")
            for p in (g.get(side) or {}).get("players") or []:
                if not p.get("min"):
                    continue
                ss = str(p["id"])
                b = base.setdefault(ss, {"name": p.get("n"), "pos": Counter(), "club": Counter(), "min": 0})
                b["min"] += p["min"]
                b["pos"][p.get("p")] += p["min"]
                b["club"][team] += p["min"]

    ctx = context_items(games, shots, top6, has_xg)
    shot = shot_items(shots) if has_xg else {}
    mapped, mstats = map_items(map_dir, shots) if has_map else ({}, {})

    players: dict[str, dict] = {}
    for ss, b in base.items():
        row = site.get(ss)
        pos = b["pos"].most_common(1)[0][0] if b["pos"] else None
        fam = (row or {}).get("fam") or XP_FAM.get((mapped.get(ss) or {}).get("fam_xp") or "") or POS_FAM.get(pos or "", "outros")
        r: dict = {"ath": (row or {}).get("ath") or ath_by_ss.get(ss), "pid": (row or {}).get("pid"),
                   "name": (row or {}).get("name") or b["name"],
                   "club": (row or {}).get("club") or b["club"].most_common(1)[0][0], "fam": fam, "min": round(b["min"])}
        pid = int(ss)
        if pid in shot:
            r["shot"] = shot[pid]
        if ss in mapped:
            mp = dict(mapped[ss])
            mp.pop("fam_xp", None)
            r.update(mp)
        if pid in ctx:
            r["ctx"] = ctx[pid]
        players[ss] = {k: v for k, v in r.items() if v is not None}
    if not players:  # coleta só com escalação (Série C 2022): nada a guardar
        return None
    add_percentiles(players)

    items = (["2"] if has_xg else []) + (["3", "4", "5", "6", "7", "8", "9", "10"] if has_map else []) \
        + ["11-nota"] + (["11-placar"] if shots else [])
    meta = {
        "league": league, "season": season, "sources": [str(d.relative_to(SOFASCORE_DIR)).replace("\\", "/") for d in dirs],
        "games": len(games), "shots": len(shots), "has_xg": has_xg, "has_map": has_map, "items": items,
        "top6": table[:6], "ref_minutes": REF_MINUTES, "pct": "maior = melhor (perdas invertidas), na família, 450+ min",
        "xg_games": len({r["event_id"] for r in shots if fnum(r.get("xg")) is not None}),
        **({"xa_far": mstats.get("kp_far"), "assists": mstats.get("assists")} if has_map else {}),
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{league}-{season}.json").write_text(
        json.dumps({"meta": meta, "p": players}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return meta


def all_leagues() -> list[str]:
    out = [lg for lg in NATIONAL if (DATA / lg).is_dir()]
    out += sorted(p.name for p in DATA.glob("est-*") if p.is_dir() and (SOFASCORE_DIR / "estaduais" / p.name[4:]).is_dir())
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--league", action="append", help="liga do site (repetível); padrão: todas com coleta")
    ap.add_argument("--season", action="append", help="temporada (repetível); padrão: todas do site")
    args = ap.parse_args()
    for league in args.league or all_leagues():
        for season in args.season or league_seasons(league):
            meta = build(league, season)
            if meta:
                print(f"{league}-{season}: {meta['games']} jogos, {meta['shots']} chutes, itens {' '.join(meta['items'])}"
                      + (f" · xA: {meta['xa_far']} casamentos >8 m" if meta.get("has_map") else ""), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
