#!/usr/bin/env python3
"""Backtest da projeção de minutos (lib/minuteProjection.ts) — réplica em Python.

Pergunta testada: um atleta que jogou pouco na temporada S (minutes_pct < 50, o
critério do site) e virou regular em S+1 (>= 900 min, mesma série, mesma família)
— a projeção feita com os dados de S acertou o nível dele em S+1?

Sem vazamento: o ridge do histórico de S é treinado só com transições que
terminam em S-1, e o histórico usado é o de temporadas < S.

Compara, métrica a métrica (erro em desvios-padrão dos regulares do pool):
  observado   — o número cru de S
  média       — o prior da divisão (50% regulares + 50% mesmo perfil)
  projeção    — o que o site mostra ("realista"), com faixa 10–90%

Coortes: com histórico (ridge ou média histórica como μ) × sem histórico, e
por faixa de minutos em S. Saída: data/cross-season/projection-backtest.json.
"""

from __future__ import annotations

import glob
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))

from projection_model import (  # noqa: E402
    _features,
    extract_samples,
    fit_ridge,
    league_tier,
    predict,
    transitions,
)

ROOT = SCRIPTS.parent
DATA = ROOT / "data"
LEAGUES = ("serie-a", "serie-b", "serie-c")
SEASONS = ("2022", "2023", "2024", "2025", "2026")

# constantes de lib/minuteProjection.ts
Z90 = 1.2815515655446004
# faixa central do site: 25–75% (Z50); BAND_Z=1.2816 reproduz a antiga 10–90%
Z_BAND = float(__import__("os").environ.get("BAND_Z", "0.6744897501960817"))
MIN_GROUP = 8
FALLBACK_N0 = 4
K_FLOOR, K_MAX = 8, 20
N0_FLOOR, N0_MAX = 8, 20
TAU_CS_FLOOR_FRAC = 0.25
STARTER = 50
TARGET_MIN = 900
# BAND_CALIBRATION de lib/minuteProjection.ts (faixa 10–90% alargada para cobrir 80% de fato)
BAND_CALIBRATION = float(__import__("os").environ.get("BAND_CALIBRATION", "2.3"))


def clamp(v, lo, hi):
    return min(hi, max(lo, v))


def wmean(vals, ws):
    mass = sum(ws)
    return sum(v * w for v, w in zip(vals, ws)) / mass if mass > 0 else sum(vals) / len(vals)


def msq(vals):
    if len(vals) < 2:
        return 0.0
    c = sum(vals) / len(vals)
    return sum((v - c) ** 2 for v in vals) / (len(vals) - 1)


def fit_prior(points, profile):
    """fitPrior() do site. points: (e, value, low, profile)."""
    pool = [p for p in points if p[0] > 0]
    if len(pool) < MIN_GROUP:
        return None
    ref = [p for p in pool if not p[2]]
    ref_pool = ref if len(ref) >= MIN_GROUP else pool
    ref_rates = [p[1] for p in ref_pool]
    mu_mean = wmean([p[1] for p in ref_pool], [p[0] for p in ref_pool])
    peer = [p for p in pool if profile and p[3] and p[3].strip().lower() == profile.strip().lower()]
    if len(peer) < MIN_GROUP:
        peer = ref_pool
    mu_peer = wmean([p[1] for p in peer], [p[0] for p in peer])
    mu = 0.5 * mu_mean + 0.5 * mu_peer
    msd_ref = msq(ref_rates)
    inv_ref = wmean([1 / p[0] for p in ref_pool], [p[0] for p in ref_pool])
    tau2, n0, sigma2_est = 0.0, FALLBACK_N0, 0.0
    low = [p for p in pool if p[2]]
    if len(low) >= MIN_GROUP and msd_ref > 0:
        msd_low = msq([p[1] for p in low])
        inv_low = wmean([1 / p[0] for p in low], [p[0] for p in low])
        denom = inv_low - inv_ref
        sigma2 = (msd_low - msd_ref) / denom if denom > 1e-6 else -1
        if sigma2 > 0:
            tau = msd_ref - sigma2 * inv_ref
            if tau > 1e-8:
                tau2, sigma2_est = tau, sigma2
                n0 = clamp(sigma2 / tau2, N0_FLOOR, N0_MAX)
    if not tau2 > 0:
        n0 = FALLBACK_N0
        factor = wmean([(p[0] + n0) / p[0] for p in ref_pool], [p[0] for p in ref_pool])
        tau2 = msd_ref / factor if msd_ref > 0 and factor > 0 else 0
    if not tau2 > 0 or not math.isfinite(mu):
        return None
    k = clamp(n0, N0_FLOOR, N0_MAX)
    return {
        "mu": mu,
        "mu_div": mu,
        "tau2": tau2,
        "sigma2": sigma2_est if sigma2_est > 0 else k * tau2,
        "k": k,
        "ref": sorted(ref_rates),
    }


def quantile(mean, sd, z, kind, signed):
    if not sd > 0:
        return mean
    if kind == "percent":
        p = clamp(mean, 0.5, 99.5) / 100
        sdl = sd / (100 * p * (1 - p))
        return 100 / (1 + math.exp(-(math.log(p / (1 - p)) + z * sdl)))
    if signed:
        return mean + z * sd
    if mean <= 1e-9:
        return max(0.0, mean + z * sd)
    sdl = math.sqrt(math.log(1 + (sd / mean) ** 2))
    return mean * math.exp(z * sdl - sdl * sdl / 2)


def pct_rank(v, ref):
    if not ref:
        return 50.0
    below = sum(1 for r in ref if r < v)
    eq = sum(1 for r in ref if r == v)
    return (below + 0.5 * eq) / len(ref) * 100


def load_rows():
    """(league, season) -> rows por família, e timeline por athlete_id (linha de mais minutos por temporada)."""
    pools: dict[tuple, dict[str, list]] = {}
    by_athlete: dict[str, dict[str, dict]] = defaultdict(dict)
    for lg in LEAGUES:
        for season in SEASONS:
            base = DATA / lg if season == "2026" else DATA / lg / "seasons" / season
            for path in sorted(glob.glob(str(base / "family-*.json"))):
                fam = Path(path).stem.removeprefix("family-")
                for r in json.loads(Path(path).read_text(encoding="utf-8"))["players"]:
                    r["_league"], r["_season"] = lg, season
                    r["position_family"] = r.get("position_family") or fam
                    r["_samples"] = extract_samples(r)
                    r["_n90"] = (r.get("minutes") or 0) / 90
                    pools.setdefault((lg, season), {}).setdefault(fam, []).append(r)
                    aid = r.get("athlete_id")
                    if aid:
                        cur = by_athlete[aid].get(season)
                        if cur is None or (r.get("minutes") or 0) > (cur.get("minutes") or 0):
                            by_athlete[aid][season] = r
    timeline = {aid: [rows[s] for s in sorted(rows)] for aid, rows in by_athlete.items()}
    return pools, timeline


def main():
    pools, timeline = load_rows()
    print(f"{sum(len(v) for p in pools.values() for v in p.values())} linhas · {len(timeline)} atletas")

    ridge_cache: dict[tuple, dict | None] = {}

    def ridge(fam, key, season):
        ck = (fam, key, season)
        if ck not in ridge_cache:
            ridge_cache[ck] = fit_ridge(transitions(timeline, fam, key, str(int(season) - 1)))
        return ridge_cache[ck]

    records = []
    for (lg, season), fams in pools.items():
        if season == "2026":
            continue
        nxt = str(int(season) + 1)
        for fam, rows in fams.items():
            # pool de pontos por métrica (como buildModel)
            points: dict[str, list] = defaultdict(list)
            for c in rows:
                if (c.get("minutes") or 0) <= 0 or c.get("minutes_pct") is None:
                    continue
                for key, s in c["_samples"].items():
                    points[key].append((c["_n90"], s["value"], c["minutes_pct"] < STARTER, c.get("profile")))
            for r in rows:
                if not ((r.get("minutes") or 0) > 0 and r.get("minutes_pct") is not None and r["minutes_pct"] < STARTER):
                    continue
                aid = r.get("athlete_id")
                tl = timeline.get(aid) or []
                after = next((h for h in tl if h["_season"] == nxt), None)
                if not after or after["_league"] != lg or after.get("position_family") != fam:
                    continue
                if (after.get("minutes") or 0) < TARGET_MIN:
                    continue
                past = [h for h in tl if h["_season"] < season]
                age = int(season) - (r.get("birth_year") or 1998)
                n90 = r["_n90"]
                for key, s in r["_samples"].items():
                    if key not in after["_samples"]:
                        continue
                    prior = fit_prior(points.get(key, []), r.get("profile"))
                    if not prior:
                        continue
                    hist = False
                    role_flag = False
                    feats = _features(past, key, age, league_tier(lg)) if past else None
                    if feats is not None:
                        hist = True
                        model = ridge(fam, key, season)
                        if model:
                            mu = predict(model, feats, s["signed"])
                            loo = model["resid_sd"] ** 2
                            tau2 = max(loo - prior["sigma2"] / model["train_n90"], loo * TAU_CS_FLOOR_FRAC)
                            prior = {**prior, "mu": mu, "tau2": tau2, "k": clamp(prior["sigma2"] / tau2, K_FLOOR, K_MAX)}
                            resid_sd = model["resid_sd"]
                        else:
                            mu = feats[2]
                            prior = {**prior, "mu": mu}
                            resid_sd = 0
                        vals = [h["_samples"][key]["value"] for h in past if key in h["_samples"]]
                        spread = max(vals) - min(vals) if len(vals) >= 2 else 999.0
                        consistent = spread <= max(0.35 * max(feats[2], 0.01), 0.4)
                        tol = max(0.5 * max(abs(mu), 0.5), 0.6, 2 * resid_sd)
                        role_flag = abs(s["value"] - mu) > tol and not consistent
                    e = max(n90 * 0.5, 0.35) if role_flag else n90
                    k = prior["k"]
                    w = e / (e + k)
                    proj = (s["value"] * e + prior["mu"] * k) / (e + k)
                    sd = BAND_CALIBRATION * math.sqrt(max(prior["tau2"] * (1 - w), 0))
                    lo = quantile(proj, sd, -Z_BAND, s["kind"], s["signed"])
                    hi = quantile(proj, sd, Z_BAND, s["kind"], s["signed"])
                    ref = prior["ref"]
                    scale = float(np.std(ref)) if len(ref) > 2 else 0
                    if not scale > 0:
                        continue
                    y = after["_samples"][key]["value"]
                    records.append({
                        "lg": lg, "season": season, "fam": fam, "key": key, "aid": aid,
                        "hist": hist, "n90": n90, "w": w,
                        "obs": s["value"], "mu_div": prior["mu_div"], "proj": proj,
                        "lo": lo, "hi": hi, "y": y, "scale": scale,
                        "pct_proj": pct_rank(proj, ref), "pct_obs": pct_rank(s["value"], ref),
                        "pct_y": pct_rank(y, ref), "ref": ref,
                    })
    print(f"{len(records)} previsões (atleta × métrica) · {len({(r['aid'], r['season']) for r in records})} casos atleta-temporada")
    report = summarize(records)
    out = DATA / "cross-season" / "projection-backtest.json"
    for r in records:
        r.pop("ref", None)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print_report(report)
    print(f"→ {out.relative_to(ROOT)}")


def corr(a, b):
    if len(a) < 3 or np.std(a) == 0 or np.std(b) == 0:
        return float("nan")
    return float(np.corrcoef(a, b)[0, 1])


def stats(rs):
    if not rs:
        return None
    err = lambda f: [(f(r) - r["y"]) / r["scale"] for r in rs]  # noqa: E731
    rmse = lambda e: float(np.sqrt(np.mean(np.square(e))))  # noqa: E731
    # correlação dentro de cada grupo liga+temporada+família+métrica (só ordenação)
    groups = defaultdict(list)
    for r in rs:
        groups[(r["lg"], r["season"], r["fam"], r["key"])].append(r)
    cp, co, cm, n = [], [], [], 0
    for g in groups.values():
        if len(g) >= 8:
            cp.append(corr([r["proj"] for r in g], [r["y"] for r in g]) * len(g))
            co.append(corr([r["obs"] for r in g], [r["y"] for r in g]) * len(g))
            cm.append(corr([r["mu_div"] for r in g], [r["y"] for r in g]) * len(g))
            n += len(g)
    cp = [x for x in cp if not math.isnan(x)]
    co = [x for x in co if not math.isnan(x)]
    cm = [x for x in cm if not math.isnan(x)]
    return {
        "n": len(rs),
        "casos": len({(r["aid"], r["season"]) for r in rs}),
        "peso_amostra_medio": round(float(np.mean([r["w"] for r in rs])), 3),
        "rmse_observado": round(rmse(err(lambda r: r["obs"])), 3),
        "rmse_media_divisao": round(rmse(err(lambda r: r["mu_div"])), 3),
        "rmse_projecao": round(rmse(err(lambda r: r["proj"])), 3),
        "corr_projecao": round(sum(cp) / n, 3) if n else None,
        "corr_observado": round(sum(co) / n, 3) if n else None,
        "corr_media_perfil": round(sum(cm) / n, 3) if n else None,
        "vies_projecao": round(float(np.mean(err(lambda r: r["proj"]))), 3),
        "vies_media_divisao": round(float(np.mean(err(lambda r: r["mu_div"]))), 3),
        "cobertura_faixa": round(float(np.mean([r["lo"] <= r["y"] <= r["hi"] for r in rs])), 3),
        "dp_percentil_projetado": round(float(np.std([r["pct_proj"] for r in rs])), 1),
        "dp_percentil_observado": round(float(np.std([r["pct_obs"] for r in rs])), 1),
        "dp_percentil_real_s1": round(float(np.std([r["pct_y"] for r in rs])), 1),
        "erro_medio_percentil_projetado": round(float(np.mean([abs(r["pct_proj"] - r["pct_y"]) for r in rs])), 1),
        "erro_medio_percentil_observado": round(float(np.mean([abs(r["pct_obs"] - r["pct_y"]) for r in rs])), 1),
        "erro_medio_percentil_chute_50": round(float(np.mean([abs(50 - r["pct_y"]) for r in rs])), 1),
        "erro_medio_percentil_media_div": round(float(np.mean([abs(pct_rank(r["mu_div"], r["ref"]) - r["pct_y"]) for r in rs])), 1),
    }


def summarize(records):
    out = {"geral": stats(records), "com_historico": stats([r for r in records if r["hist"]]),
           "sem_historico": stats([r for r in records if not r["hist"]])}
    for lab, lo, hi in (("ate_5_jogos", 0, 5), ("5_a_15_jogos", 5, 15), ("15_mais_jogos", 15, 1e9)):
        for coh, flag in (("sem_historico", False), ("com_historico", True)):
            out[f"{coh}|{lab}"] = stats([r for r in records if r["hist"] == flag and lo <= r["n90"] < hi])
    return out


def print_report(rep):
    cols = ["casos", "peso_amostra_medio", "rmse_observado", "rmse_media_divisao", "rmse_projecao",
            "corr_observado", "corr_projecao", "corr_media_perfil", "vies_projecao", "vies_media_divisao", "cobertura_faixa", "dp_percentil_projetado", "dp_percentil_real_s1",
            "erro_medio_percentil_observado", "erro_medio_percentil_projetado", "erro_medio_percentil_chute_50",
            "erro_medio_percentil_media_div"]
    for name, s in rep.items():
        if not s:
            continue
        print(f"\n[{name}] n={s['n']}")
        print("  " + " · ".join(f"{c}={s[c]}" for c in cols))


if __name__ == "__main__":
    main()
