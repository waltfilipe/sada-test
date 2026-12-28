"""Leituras do mapa de ações: nota por passe, valor de condução, padrões de passe.

Usado por ``scripts/build_action_maps.py``. Coordenadas da coleta (SofaScore):
x = direção de ataque 0→100, y = 0 direita → 100 esquerda.

Por ação (anexado à tupla ``[t, x, y, ex, ey, f]``):
  - passe/cruzamento: ``xp`` (xPass da posição; cruzamento = null), ``xpv`` (valor do
    destino do passe certo, Model 4 do xpv-xp_site — só com ``--engine`` e jogo com
    resultado), ``xkp`` (chance de virar passe-chave), ``cl`` (padrão 0–4 ou -1).
  - condução: ``cv`` = xT(fim) − xT(início) (grade Markov top-5 16×12, interpolada).
  - drible: ``zv`` = xT do local (região de valor).
Por atleta (bloco ``ins``): família do xPass, 5 maiores padrões de passe
(k-means em origem+destino dos passes tentados de bola rolando) e números por 90
com percentil na família dentro da liga+temporada.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

from engine.xpass_positions import FAMILIES as XP_FAMILIES, design_matrix as xpass_matrix, infer_family
from engine.xkp import design_matrix as xkp_matrix

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / "data" / "pass-value" / "models"
PASS_TYPES = ("p", "c")
DEF_TYPES = ("tk", "int", "clr", "blk", "rec")
TOP_CLUSTERS = 5
MIN_CLUSTER_PASSES = 40
REF_MINUTES = 450
# área (em unidades 0–100 da coleta): 16,5 m de 105 e 40,3 m de 68
BOX_X = 100 - 16.5 / 105 * 100
BOX_Y0, BOX_Y1 = 50 - 40.3 / 68 * 50, 50 + 40.3 / 68 * 50
FINAL_THIRD = 100 * 2 / 3

_XT: np.ndarray | None = None


def _xt_grid() -> np.ndarray:
    global _XT
    if _XT is None:
        _XT = np.array(json.loads((MODELS / "xt-top5-16x12.json").read_text(encoding="utf-8"))["grid"], dtype=float)
    return _XT


def xt_at(x, y) -> np.ndarray:
    """xT interpolado (bilinear entre centros de célula) em coordenadas da coleta."""
    grid = _xt_grid()
    rows, cols = grid.shape
    x = np.clip(np.asarray(x, float), 0, 100)
    # grade em StatsBomb: y_sb = 80 − y·0,8 → linha 0 = esquerda do time (y alto na coleta)
    ysb = 80 - np.clip(np.asarray(y, float), 0, 100) * 0.8
    cx = np.clip(x / 100 * cols - 0.5, 0, cols - 1)
    cy = np.clip(ysb / 80 * rows - 0.5, 0, rows - 1)
    x0, y0 = np.floor(cx).astype(int), np.floor(cy).astype(int)
    x1, y1 = np.minimum(x0 + 1, cols - 1), np.minimum(y0 + 1, rows - 1)
    fx, fy = cx - x0, cy - y0
    top = grid[y0, x0] * (1 - fx) + grid[y0, x1] * fx
    bot = grid[y1, x0] * (1 - fx) + grid[y1, x1] * fx
    return top * (1 - fy) + bot * fy


def is_progressive(x, ex) -> bool:
    """Régua do Wyscout (30/15/10 m, 1 un. = 1,05 m) — igual a isProgressive em lib/actionMap.ts."""
    if ex is None or ex <= x:
        return False
    gain = ex - x
    if x < 50 and ex < 50:
        return gain >= 28.5
    if x < 50:
        return gain >= 14.3
    return gain >= 9.5


def is_progressive_carry(x, ex) -> bool:
    """Condução progressiva (dez/2026): 15 m no próprio campo, 10 m cruzando o meio, 5 m no
    campo de ataque (1 un. = 1,05 m) — igual a isProgressiveCarry em lib/actionMap.ts. Passes
    seguem a régua do Wyscout (30/15/10 m)."""
    if ex is None or ex <= x:
        return False
    gain = ex - x
    if x < 50 and ex < 50:
        return gain >= 14.3
    if x < 50:
        return gain >= 9.5
    return gain >= 4.8



def in_box(x, y) -> bool:
    return x >= BOX_X and BOX_Y0 <= y <= BOX_Y1


def is_corner(x, y) -> bool:
    return x >= 99 and (y <= 1 or y >= 99)


def is_kickoff(x, y) -> bool:
    return abs(x - 50) < 1.2 and abs(y - 50) < 1.2


def _lane(y: float) -> str:
    if y < 20:
        return "direita"
    if y < 37:
        return "meia-direita"
    if y <= 63:
        return "centro"
    if y <= 80:
        return "meia-esquerda"
    return "esquerda"


def _third(x: float) -> str:
    return "defesa" if x < 100 / 3 else "meio" if x < FINAL_THIRD else "ataque"


def cluster_label(x, y, ex, ey) -> dict:
    dist = math.hypot((ex - x) * 1.05, (ey - y) * 0.68)
    gain = (ex - x) * 1.05
    size = "Curto" if dist < 15 else "Médio" if dist < 30 else "Longo"
    way = "para frente" if gain >= 8 else "para trás" if gain <= -5 else "lateral"
    return {
        "from": f"{_lane(y).capitalize()} ({_third(x)})",
        "to": f"{_lane(ey).capitalize()} ({_third(ex)})",
        "kind": f"{size} {way}",
        "m": round(dist, 1),
    }


def _sb(df: pd.DataFrame) -> pd.DataFrame:
    """Colunas que os modelos esperam (StatsBomb 120×80, y invertido)."""
    out = pd.DataFrame({
        "x_start": df["x"].to_numpy(float) * 1.2,
        "y_start": 80 - df["y"].to_numpy(float) * 0.8,
        "x_end": df["ex"].to_numpy(float) * 1.2,
        "y_end": 80 - df["ey"].to_numpy(float) * 0.8,
        "action_type": np.where(df["t"].to_numpy() == "c", "cross", "pass"),
        "pos_raw": df["pos"].to_numpy(),
        "player_id": df["pid"].astype(str).to_numpy(),
        "event_id": df["eid"].astype(int).to_numpy(),
    })
    return out


def _pos_raw(p: str | None) -> str:
    p = str(p or "M").upper()[:1]
    return p if p in {"G", "D", "M", "F"} else "M"


def pass_frame(per_player: dict[str, list[dict]], pos_by_pid: dict[str, str]) -> pd.DataFrame:
    rows = []
    for pid, games in per_player.items():
        for gi, g in enumerate(games):
            for ai, a in enumerate(g["a"]):
                if a[0] in PASS_TYPES and a[3] is not None and a[4] is not None:
                    rows.append((pid, gi, ai, g["e"], a[0], a[1], a[2], a[3], a[4], a[5], not g.get("no_outcome"),
                                 _pos_raw(g.get("_pos") or pos_by_pid.get(pid))))
    return pd.DataFrame(rows, columns=["pid", "gi", "ai", "eid", "t", "x", "y", "ex", "ey", "f", "known", "pos"])


def score_passes(pf: pd.DataFrame) -> pd.DataFrame:
    import joblib

    sb = _sb(pf)
    pf = pf.copy()
    pf["family"] = infer_family(sb).to_numpy()
    cross = pf["t"].to_numpy() == "c"
    pf["xp"] = np.nan
    for fam in XP_FAMILIES:
        mask = (pf["family"].to_numpy() == fam) & ~cross
        if mask.any():
            model = joblib.load(MODELS / f"xpass-{fam}.joblib")
            pf.loc[mask, "xp"] = model.predict_proba(xpass_matrix(sb.loc[mask]))[:, 1]
    pf["xkp"] = joblib.load(MODELS / "xkp.joblib").predict_proba(xkp_matrix(sb))[:, 1]
    return pf


def xpv_by_pass(pf: pd.DataFrame, engine: Path, matches: dict[int, dict]) -> dict[tuple, float]:
    """xPV (Model 4) dos passes certos dos jogos com resultado, via xpv-xp_site."""
    import sys

    sys.path.insert(0, str(engine))
    import xp_engine as xe  # noqa: E402

    sub = pf[pf["known"]]
    if sub.empty:
        return {}
    home_of: dict[tuple[int, str], bool] = {}
    for eid, m in matches.items():
        for side in ("home", "away"):
            for p in (m.get(side) or {}).get("players", []):
                home_of[(eid, str(p["id"]))] = side == "home"
    eids = sub["eid"].astype(int).to_numpy()
    frame = pd.DataFrame({
        "category": "passes",
        "eventActionType": np.where(sub["t"].to_numpy() == "c", "cross", "pass"),
        "isHome": [home_of.get((int(e), str(p)), True) for e, p in zip(eids, sub["pid"])],
        "outcome": [str(bool(f & 1)) for f in sub["f"]],
        "keypass": [str(bool(f & 2)) for f in sub["f"]],
        "start_x": sub["x"].to_numpy(float), "start_y": sub["y"].to_numpy(float),
        "end_x": sub["ex"].to_numpy(float), "end_y": sub["ey"].to_numpy(float),
        "player_id": sub["pid"].astype(int).to_numpy(),
        # chave da linha escondida no nome (o engine carrega o nome intacto)
        "player_name": [f"{p}|{gi}|{ai}" for p, gi, ai in zip(sub["pid"], sub["gi"], sub["ai"])],
        "position_raw": sub["pos"].to_numpy(), "position": sub["pos"].to_numpy(),
        "event_id": eids,
        "home_team": [matches[int(e)]["home"]["name"] for e in eids],
        "away_team": [matches[int(e)]["away"]["name"] for e in eids],
        "match_date": "",
        "league_source": "brasileirao",
    })
    season = xe._build_season_passes_from_frame(frame, blend_league_reference=False, refit_artifacts=False)
    season = season[season["is_won"] & season["has_end"]]
    out = {}
    for key, val in zip(season["player_name"].astype(str), season[xe.XP_COL].to_numpy(float)):
        pid, gi, ai = key.split("|")
        if np.isfinite(val):
            out[(pid, int(gi), int(ai))] = float(val)
    return out


def clusters_for(points: np.ndarray, ok: np.ndarray | None, xpv: np.ndarray, known: bool) -> tuple[np.ndarray, list[dict]]:
    """k-means em origem+destino (metros); devolve rótulo 0–4 por passe (-1 fora) e os 5 maiores."""
    from sklearn.cluster import KMeans

    n = len(points)
    labels = np.full(n, -1)
    if n < MIN_CLUSTER_PASSES:
        return labels, []
    k = int(np.clip(n // 30, 6, 16))
    feats = points * np.array([1.05, 0.68, 1.05, 0.68])
    km = KMeans(n_clusters=k, n_init=4, random_state=0).fit(feats)
    sizes = np.bincount(km.labels_, minlength=k)
    order = np.argsort(-sizes)[:TOP_CLUSTERS]
    out = []
    for rank, c in enumerate(order):
        mask = km.labels_ == c
        labels[mask] = rank
        cx, cy, cex, cey = (float(v) for v in points[mask].mean(axis=0))
        item = {
            "id": rank, "n": int(mask.sum()), "share": round(float(mask.mean() * 100), 1),
            "x": round(cx, 1), "y": round(cy, 1), "ex": round(cex, 1), "ey": round(cey, 1),
            **cluster_label(cx, cy, cex, cey),
        }
        if known and ok is not None:
            item["acc"] = round(float(ok[mask].mean() * 100), 1)
        vals = xpv[mask]
        vals = vals[np.isfinite(vals)]
        if len(vals) >= 5:
            item["xpv"] = round(float(vals.mean()), 3)
        out.append(item)
    return labels, out


def _r(v, d=3):
    return None if v is None or not np.isfinite(v) else round(float(v), d)


def enrich_league(per_player: dict[str, list[dict]], pos_by_pid: dict[str, str], matches: dict[int, dict],
                  engine: Path | None) -> dict[str, dict]:
    """Anexa as notas às tuplas (in place) e devolve o bloco ``ins`` por atleta."""
    pf = pass_frame(per_player, pos_by_pid)
    pf = score_passes(pf) if len(pf) else pf
    xpv = xpv_by_pass(pf, engine, matches) if engine and len(pf) else {}
    if len(pf):
        pf["xpv"] = [xpv.get((p, gi, ai), np.nan) for p, gi, ai in zip(pf["pid"], pf["gi"], pf["ai"])]
    fam_by_pid = pf.groupby("pid")["family"].agg(lambda s: s.mode().iloc[0]).to_dict() if len(pf) else {}

    # padrões de passe: passes tentados de bola rolando (sem escanteio/saída de bola)
    cl_by_key: dict[tuple, int] = {}
    clusters: dict[str, list[dict]] = {}
    for pid, grp in pf.groupby("pid", sort=False) if len(pf) else []:
        open_play = grp[[not is_corner(x, y) and not is_kickoff(x, y) for x, y in zip(grp["x"], grp["y"])]]
        open_play = open_play[open_play["t"] == "p"]
        known = bool(open_play["known"].all()) if len(open_play) else False
        labels, items = clusters_for(
            open_play[["x", "y", "ex", "ey"]].to_numpy(float),
            (open_play["f"].to_numpy() & 1).astype(bool) if known else None,
            open_play["xpv"].to_numpy(float),
            known,
        )
        for gi, ai, lab in zip(open_play["gi"], open_play["ai"], labels):
            if lab >= 0:
                cl_by_key[(pid, int(gi), int(ai))] = int(lab)
        clusters[pid] = items

    for row in pf.itertuples(index=False) if len(pf) else []:
        act = per_player[row.pid][row.gi]["a"][row.ai]
        act[6:] = [_r(row.xp), _r(row.xpv, 4) if row.known else None, _r(row.xkp, 4),
                   cl_by_key.get((row.pid, row.gi, row.ai), -1)]

    stats: dict[str, dict] = {}
    for pid, games in per_player.items():
        minutes = sum(g.get("min") or 0 for g in games)
        known = all(not g.get("no_outcome") for g in games)
        cv_sum = box = prog_val = 0.0
        prog_d: list[float] = []  # distância (m) das conduções progressivas
        prog_gain = 0.0  # metros ganhos rumo ao gol nelas
        drib_ft = drib_ft_ok = drib_all = 0
        def_x: list[float] = []
        def_n = {t: 0 for t in DEF_TYPES}
        for g in games:
            for a in g["a"]:
                t, x, y, ex, ey = a[0], a[1], a[2], a[3], a[4]
                if t == "bc" and ex is not None and ey is not None:
                    cv = float(xt_at(ex, ey) - xt_at(x, y))
                    a[6:] = [round(cv, 4)]
                    if cv > 0:
                        cv_sum += cv
                    if in_box(ex, ey) and not in_box(x, y):
                        box += 1
                    if cv >= 0.01:
                        prog_val += 1
                    if is_progressive_carry(x, ex):
                        prog_d.append(math.hypot((ex - x) * 1.05, (ey - y) * 0.68))
                        prog_gain += (ex - x) * 1.05
                elif t == "dr":
                    a[6:] = [round(float(xt_at(x, y)), 4)]
                    drib_all += 1
                    if x >= FINAL_THIRD:
                        drib_ft += 1
                        drib_ft_ok += int(bool(a[5] & 1))
                elif t in DEF_TYPES:
                    def_n[t] += 1
                    def_x.append(x)
        p90 = 90 / minutes if minutes else 0
        stats[pid] = {
            "fam": fam_by_pid.get(pid),
            "min": int(minutes),
            "carry_xt_p90": round(cv_sum * p90, 3),
            "carry_box_p90": round(box * p90, 2),
            "carry_val_p90": round(prog_val * p90, 2),
            "carry_prog_p90": round(len(prog_d) * p90, 2),
            "carry_prog_m": round(float(np.mean(prog_d)), 1) if len(prog_d) >= 8 else None,
            "carry_prog_gain_p90": round(prog_gain * p90, 1),
            "carry_prog_n": len(prog_d),
            "drib_ft_p90": round(drib_ft * p90, 2),
            "drib_ft_ok": drib_ft_ok if known else None,
            "drib_ft_n": drib_ft,
            "drib_n": drib_all,
            "def_p90": round(sum(def_n.values()) * p90, 2),
            "def_height": round(float(np.mean(def_x)) * 1.05, 1) if len(def_x) >= 10 else None,
            "def_n": def_n,
            "clusters": clusters.get(pid, []),
        }

    # percentil na família (referência: 450+ min na liga+temporada)
    metrics = ("carry_xt_p90", "carry_box_p90", "carry_val_p90", "carry_prog_p90", "carry_prog_m",
               "carry_prog_gain_p90", "drib_ft_p90", "def_p90", "def_height")
    for fam in {s["fam"] for s in stats.values()}:
        ref = [s for s in stats.values() if s["fam"] == fam and s["min"] >= REF_MINUTES]
        for m in metrics:
            vals = np.array([s[m] for s in ref if s[m] is not None], float)
            for s in stats.values():
                if s["fam"] != fam or s[m] is None or len(vals) < 8:
                    continue
                pct = (np.sum(vals < s[m]) + 0.5 * np.sum(vals == s[m])) / len(vals) * 100
                s.setdefault("pct", {})[m] = int(round(pct))
    for s in stats.values():
        s["ref"] = int(sum(1 for o in stats.values() if o["fam"] == s["fam"] and o["min"] >= REF_MINUTES))
    return stats
