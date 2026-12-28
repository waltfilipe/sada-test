"""Finalizações para a aba "Finalizações" do mapa de ações.

Fonte (sofascore-download, `SOFASCORE_DIR`, padrão ../sofascore-download):
  nacionais/<liga>/<ano>/finalizacoes.csv   (allmatch/fetch_shotmap.py)
  nacionais/<liga>/<ano>/contexto_atletas.csv (allmatch/build_shot_context.py)

Saída: data/action-maps/{liga}-{ano}/shots.json
  {"meta": {"has_xg", "pool": {fam: n}},
   "p": {ss: {"s": [chutes], "c": {números da temporada + pct}}}}

Chute = [event_id, minuto, acréscimo, x, y, xg, xgot, resultado, situação, corpo,
         gol_y, gol_z] — x/y já na orientação do mapa de ações (x = ataque 0→100,
y = 0 direita → 100 esquerda; o shotmap do SofaScore vem espelhado nos dois eixos,
conferido contra o fim das assistências do mapa). gol_y/gol_z = boca do gol do
SofaScore (traves em y≈45 e ≈55, travessão em z≈38; y > 50 = canto esquerdo de
quem chuta). Resultado: g gol · s defendido · m fora · b bloqueado · p trave ·
l tirado em cima da linha. Situação: a assistido · r jogada · k escanteio ·
f contra-ataque · sp bola parada · fk falta direta · ti lateral · pen pênalti.
Corpo: R pé direito · L pé esquerdo · H cabeça · O outro. Gols contra ficam fora.

Percentis (pct) contra a família do xPass do atleta (`ins.fam` do mapa de ações,
450+ min na liga+temporada), mesma régua das outras leituras do mapa.

    python scripts/build_shot_maps.py               # todas as ligas+anos com mapa
    python scripts/build_shot_maps.py --dir serie-a-2026

Rode depois de build_action_maps.py (precisa do index.json e do `ins.fam`).
"""

from __future__ import annotations

import argparse
import csv
import json
import os
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAPS = ROOT / "data" / "action-maps"
SOFASCORE_DIR = Path(os.environ.get("SOFASCORE_DIR", ROOT.parent / "sofascore-download"))
MIN_MINUTES = 450

RESULT = {"goal": "g", "save": "s", "miss": "m", "block": "b", "post": "p", "blocked-off-line": "l"}
SITUATION = {
    "assisted": "a", "regular": "r", "corner": "k", "fast-break": "f", "set-piece": "sp",
    "free-kick": "fk", "throw-in-set-piece": "ti", "penalty": "pen",
}
BODY = {"right-foot": "R", "left-foot": "L", "head": "H", "other": "O"}
# métricas com percentil (maior = melhor)
PCT_KEYS = ("shots_p90", "xg_p90", "xg_shot", "ot_pct", "gxg", "xg00_p90", "dec_p90", "pts")


def fnum(v: str | None) -> float | None:
    try:
        return float(v) if v not in (None, "") else None
    except ValueError:
        return None


def r(v: float | None, d: int = 3) -> float | None:
    return None if v is None else round(v, d)


def percentile(values: list[float], v: float) -> int:
    if len(values) < 2:
        return 50
    less = sum(1 for x in values if x < v)
    eq = sum(1 for x in values if x == v)
    return int(round((less + (eq - 1) / 2) / (len(values) - 1) * 100))


def build(dir_name: str) -> None:
    league, year = dir_name.rsplit("-", 1)
    src = SOFASCORE_DIR / "nacionais" / league / year
    shots_csv, ctx_csv = src / "finalizacoes.csv", src / "contexto_atletas.csv"
    if not shots_csv.exists() or not ctx_csv.exists():
        print(f"[{dir_name}] sem finalizacoes.csv/contexto_atletas.csv em {src} — pulando")
        return
    index = json.loads((MAPS / dir_name / "index.json").read_text(encoding="utf-8"))
    ss_ids = set(index["ss"])

    shots: dict[str, list] = defaultdict(list)
    npxg: dict[str, float] = defaultdict(float)
    xgot_ot: dict[str, float] = defaultdict(float)
    xg_ot: dict[str, float] = defaultdict(float)
    ot: dict[str, int] = defaultdict(int)
    has_xg = False
    with shots_csv.open(encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            ss = row["player_id"]
            if row["own_goal"] == "1" or ss not in ss_ids:
                continue
            xg, xgot = fnum(row["xg"]), fnum(row["xgot"])
            has_xg = has_xg or xg is not None
            x, y = fnum(row["x"]), fnum(row["y"])
            if x is None or y is None:
                continue
            res = RESULT.get(row["shot_type"], "m")
            sit = SITUATION.get(row["situation"], "r")
            shots[ss].append([
                int(row["event_id"]), int(row["minute"] or 0), int(row["added_time"]) if row["added_time"] else None,
                round(100 - x, 1), round(100 - y, 1), r(xg), r(xgot) if xgot else None,
                res, sit, BODY.get(row["body_part"], "O"),
                r(fnum(row["goal_mouth_y"]), 1), r(fnum(row["goal_mouth_z"]), 1),
            ])
            if sit != "pen" and xg is not None:
                npxg[ss] += xg
            if res in ("g", "s"):
                ot[ss] += 1
                xgot_ot[ss] += xgot or 0.0
                xg_ot[ss] += xg or 0.0

    ctx: dict[str, dict] = {}
    with ctx_csv.open(encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            ss = row["player_id"]
            if ss not in ss_ids:
                continue
            mins = float(row["minutos"] or 0)
            n = int(row["chutes"] or 0)
            g = int(row["gols"] or 0)
            gp = int(row["gols_penalti"] or 0)
            xg = fnum(row["xg"])
            min00 = float(row["min_00"] or 0)
            xg00 = fnum(row["xg_00"])
            dec = int(row["gols_decisivos"] or 0)
            c = {
                "min": int(mins), "n": n, "ot": ot.get(ss, 0), "g": g, "gp": gp,
                "xg": r(xg, 2), "npxg": r(npxg.get(ss), 2) if has_xg else None,
                "xgot_ot": r(xgot_ot.get(ss), 2) if has_xg and ot.get(ss) else None,
                "xg_ot": r(xg_ot.get(ss), 2) if has_xg and ot.get(ss) else None,
                "min00": round(min00), "n00": int(row["chutes_00"] or 0), "xg00": r(xg00, 2),
                "dec": dec, "deq": int(row["gols_empate"] or 0), "dfr": int(row["gols_frente"] or 0),
                "gw": int(row["gols_vitoria"] or 0), "gd": int(row["gols_empate_final"] or 0),
                "pts": int(row["pontos_gols"] or 0),
            }
            p90 = lambda v: v * 90 / mins if mins > 0 else 0.0  # noqa: E731
            c["_m"] = {
                "shots_p90": p90(n),
                "xg_p90": p90(xg or 0) if has_xg else None,
                "xg_shot": (xg / n) if has_xg and xg is not None and n >= 10 else None,
                "ot_pct": (ot.get(ss, 0) / n) if n >= 10 else None,
                "gxg": ((g - gp) - npxg.get(ss, 0.0)) if has_xg else None,
                "xg00_p90": (xg00 * 90 / min00) if has_xg and xg00 is not None and min00 >= 90 else None,
                "dec_p90": p90(dec),
                "pts": float(c["pts"]),
            }
            ctx[ss] = c

    # família do xPass de cada atleta (ins.fam do mapa de ações)
    fam: dict[str, str] = {}
    for ss in ctx:
        try:
            ins = json.loads((MAPS / dir_name / f"{ss}.json").read_text(encoding="utf-8")).get("ins") or {}
        except OSError:
            continue
        if ins.get("fam"):
            fam[ss] = ins["fam"]
    pools: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for ss, c in ctx.items():
        f = fam.get(ss)
        if not f or c["min"] < MIN_MINUTES:
            continue
        for k in PCT_KEYS:
            v = c["_m"][k]
            if v is not None:
                pools[f][k].append(v)
    out: dict[str, dict] = {}
    for ss in set(shots) | set(ctx):
        c = ctx.get(ss)
        if c is None:
            continue
        f = fam.get(ss)
        pct = {}
        if f:
            for k in PCT_KEYS:
                v = c["_m"][k]
                if v is not None and len(pools[f][k]) >= 10:
                    pct[k] = percentile(pools[f][k], v)
        c = {k: v for k, v in c.items() if k != "_m" and v is not None}
        c["fam"] = f
        c["pct"] = pct
        c["ref"] = len(pools[f]["shots_p90"]) if f else 0
        out[ss] = {"s": sorted(shots.get(ss, []), key=lambda s: (s[0], s[1])), "c": c}
    payload = {
        "meta": {"has_xg": has_xg, "pool": {f: len(v["shots_p90"]) for f, v in pools.items()}},
        "p": out,
    }
    dest = MAPS / dir_name / "shots.json"
    dest.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_shots = sum(len(v["s"]) for v in out.values())
    print(f"[{dir_name}] {len(out)} atletas · {n_shots} finalizações · pool {payload['meta']['pool']} → {dest.name}"
          f" ({dest.stat().st_size // 1024} KB)")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", action="append", help="ex.: serie-a-2026 (padrão: todos com index.json)")
    args = ap.parse_args()
    dirs = args.dir or sorted(p.parent.name for p in MAPS.glob("*/index.json"))
    for d in dirs:
        build(d)


if __name__ == "__main__":
    main()
