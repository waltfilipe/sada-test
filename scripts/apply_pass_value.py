"""Risco e valor do passe (xPass + xPV) por atleta — Série A 2026.

- **xPass** (chance de o passe chegar): um modelo por posição do passador
  (goleiros, zagueiros, laterais, meio-campistas, atacantes), treinado em ~2,9 mi
  de passes europeus por ``scripts/train_xpass_positions.py`` →
  ``data/pass-value/models``. Zagueiro × lateral sai da origem dos passes no jogo
  (``engine/xpass_positions.py``). Cruzamentos ficam fora do "acerto acima do
  esperado" e viram um número à parte (acerto no cruzamento × média da posição).
- **xPV** (valor do destino de cada passe certo): Model 4 do xpv-xp_site
  (raridade origem→destino na referência global europeia × progresso ×
  acessibilidade) + passes de impacto. Precisa do clone do xpv-xp_site.
- **Encolhimento para a média da posição** (bayes empírico, por família do
  site): valor ajustado = média + peso × (bruto − média), peso = τ² / (τ² + se²),
  com τ² = variância real entre atletas da posição (variância observada − ruído
  médio) e se² = ruído do atleta (passes: Σp(1−p)/n²; xPV: var/n; cruzamento:
  binomial). Faixa de 80% = ajustado ± 1,28 × desvio a posteriori. Cruzamento
  não encolhe (variação entre atletas é quase só ruído): acerto real + faixa de
  Wilson 80% + média da posição. O rótulo
  "acima/abaixo" compara a faixa com a média da posição.

Uso:
  python scripts/apply_pass_value.py --engine <xpv-xp_site>/backend
      → recalcula a partir de PassBR26_updated/season_all.csv, grava
        data/pass-value/serie-a-2026.json e aplica nas linhas.
  python scripts/apply_pass_value.py
      → só reaplica o json (encolhimento recalculado contra as famílias do site).

Bloco ``pass_value`` em family-*.json + profiles/ da Série A, casado por
``sofascore_id``. Exibido no pop-up "Raio-X do passe" (``PassTendencies.tsx``).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
SS_DIR = Path(os.environ.get("SOFASCORE_DIR", ROOT.parent / "sofascore-download"))
SRC = SS_DIR / "PassBR26_updated" / "season_all.csv"
MATCHES = SS_DIR / "nacionais" / "serie-a" / "2026" / "partidas.jsonl"
LEAGUE_DIR = ROOT / "data" / "serie-a"
OUT = ROOT / "data" / "pass-value" / "serie-a-2026.json"
MODELS = ROOT / "data" / "pass-value" / "models"
FAMILIES = ("zagueiros", "laterais", "meio-campistas", "extremos", "atacantes")
MIN_PASSES = 50          # abaixo disso não grava
FULL_PASSES = 100        # amostra completa (régua do xpv-xp_site)
FULL_MINUTES = 450
MIN_CROSSES = 5
Z80 = 1.2816


def minutes_by_player(event_ids: set[int]) -> dict[str, int]:
    out: dict[str, int] = {}
    for line in MATCHES.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        match = json.loads(line)
        if int(match["event_id"]) not in event_ids:
            continue
        for side in ("home", "away"):
            for p in match[side]["players"]:
                mins = p.get("min") or 0
                if mins > 0:
                    out[str(p["id"])] = out.get(str(p["id"]), 0) + mins
    return out


def _pos_raw(position: str) -> str:
    pos = str(position).upper()
    if pos.startswith("G"):
        return "G"
    if pos in {"CB", "LB", "RB", "LCB", "RCB", "LWB", "RWB", "D"}:
        return "D"
    if pos in {"ST", "CF", "LW", "RW", "F", "SS"}:
        return "F"
    return "M"


def build(engine: Path) -> dict:
    import joblib
    import pandas as pd

    from engine.xpass_positions import FAMILIES as XP_FAMILIES, design_matrix, infer_family, is_cross

    sys.path.insert(0, str(engine))
    import xp_engine as xe  # noqa: E402

    frame = pd.read_csv(SRC, low_memory=False)
    frame["league_source"] = "brasileirao"
    print(f"Série A 2026: {len(frame)} passes, {frame.event_id.nunique()} jogos", flush=True)
    season = xe._build_season_passes_from_frame(frame, blend_league_reference=False, refit_artifacts=False)
    season = season[season["has_end"]].copy()
    season["pos_raw"] = season["position"].map(_pos_raw)
    season["family"] = infer_family(season)
    season["cross"] = is_cross(season)
    season["xpass"] = np.nan
    for fam in XP_FAMILIES:
        mask = (season["family"] == fam) & ~season["cross"]
        if mask.any():
            model = joblib.load(MODELS / f"xpass-{fam}.joblib")
            season.loc[mask, "xpass"] = model.predict_proba(design_matrix(season.loc[mask]))[:, 1]
    mins = minutes_by_player(set(frame.event_id.astype(int)))

    players: dict[str, dict] = {}
    for pid, grp in season.groupby("player_id", sort=False):
        pid = str(int(pid)) if not isinstance(pid, str) else pid
        att = grp[~grp["cross"] & grp["xpass"].notna()]
        n = len(att)
        minutes = mins.get(pid, 0)
        if n < MIN_PASSES or minutes <= 0:
            continue
        xp = att["xpass"].to_numpy(float)
        won = att["is_won"].astype(int).to_numpy()
        long_mask = att["pass_distance"].to_numpy(float) > 30.0

        def coe(mask):
            return round(float((won[mask].mean() - xp[mask].mean()) * 100), 1) if int(mask.sum()) >= 25 else None

        crosses = grp[grp["cross"]]
        comp = grp[grp["is_won"] & grp["has_end"]]
        xpv = comp[xe.XP_COL].to_numpy(float)
        impact = int(comp[xe.THREAT_COL].sum())
        p90 = 90.0 / minutes
        fam = att["family"].mode()
        players[pid] = {
            "passes": n,
            "minutes": int(minutes),
            "xpass_family": str(fam.iloc[0]) if len(fam) else None,
            "acc": round(float(won.mean() * 100), 1),
            "acc_exp": round(float(xp.mean() * 100), 1),
            "coe": round(float((won.mean() - xp.mean()) * 100), 2),
            "coe_se": round(float(math.sqrt(float((xp * (1 - xp)).sum())) / n * 100), 3),
            "coe_short": coe(~long_mask),
            "coe_long": coe(long_mask),
            "long_share": round(float(long_mask.mean() * 100), 1),
            "cross_n": int(len(crosses)),
            "cross_acc": round(float(crosses["is_won"].mean() * 100), 1) if len(crosses) else None,
            "xpv_pass": round(float(xpv.mean()), 4) if len(xpv) else None,
            "xpv_se": round(float(xpv.std(ddof=1) / math.sqrt(len(xpv))), 5) if len(xpv) > 1 else None,
            "xpv_n": int(len(xpv)),
            "xpv_p90": round(float(xpv.sum()) * p90, 2),
            "xpv_res_p90": round(float(comp[xe.XP_RESIDUAL_COL].sum()) * p90, 2),
            "impact_p90": round(impact * p90, 2),
            "impact_rate": round(impact / max(len(comp), 1) * 100, 1),
            "low_sample": bool(n < FULL_PASSES or minutes < FULL_MINUTES),
        }
    live = season[~season["cross"] & season["xpass"].notna()]
    completed = season[season.is_won & season.has_end]
    by_family = {
        fam: {
            "passes": int(len(g)),
            "acc": round(float(g["is_won"].mean() * 100), 1),
            "acc_exp": round(float(g["xpass"].mean() * 100), 1),
        }
        for fam, g in live.groupby("family")
    }
    crosses_all = season[season["cross"]]
    meta = {
        "league": "serie-a",
        "season": "2026",
        "games": int(frame.event_id.nunique()),
        "passes": int(len(live)),
        "acc": round(float(live["is_won"].mean() * 100), 1),
        "acc_exp": round(float(live["xpass"].mean() * 100), 1),
        "crosses": int(len(crosses_all)),
        "cross_acc": round(float(crosses_all["is_won"].mean() * 100), 1),
        "by_family": by_family,
        "xpv_pass": round(float(completed[xe.XP_COL].mean()), 3),
        "impact_rate": round(float(completed[xe.THREAT_COL].mean() * 100), 1),
        "last_date": str(frame["match_date"].max())[:10] if "match_date" in frame else None,
        "source": "xPass por posição (data/pass-value/models) + xPV xpv-xp_site (xp_m4, referência global europeia)",
    }
    print(json.dumps(meta, ensure_ascii=False), flush=True)
    blob = {"_meta": meta, "players": players}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(blob, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"{len(players)} atletas → {OUT.relative_to(ROOT)}", flush=True)
    return blob


def shrink(values: list[tuple[str, float, float]], ref_ids: set[str]) -> tuple[dict[str, tuple[float, float, float]], float]:
    """Bayes empírico: (id, bruto, se) → id: (ajustado, lo80, hi80); devolve também a média da posição."""
    ref = [(v, se) for pid, v, se in values if pid in ref_ids and se and se > 0]
    if len(ref) < 8:
        ref = [(v, se) for _pid, v, se in values if se and se > 0]
    if not ref:
        return {}, float("nan")
    arr = np.array([v for v, _ in ref])
    se2 = np.array([se ** 2 for _, se in ref])
    mean = float(arr.mean())
    tau2 = max(float(arr.var(ddof=1) - se2.mean()), float(arr.var(ddof=1)) * 0.05)
    out = {}
    for pid, v, se in values:
        if not se or se <= 0:
            continue
        w = tau2 / (tau2 + se ** 2)
        adj = mean + w * (v - mean)
        sd = math.sqrt(tau2 * se ** 2 / (tau2 + se ** 2))
        out[pid] = (adj, adj - Z80 * sd, adj + Z80 * sd)
    return out, mean


def wilson(p: float, n: int, z: float = Z80) -> tuple[float, float]:
    den = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / den
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (centre - half) * 100, (centre + half) * 100


def enrich_family(rows: list[dict], mapping: dict) -> dict[str, dict]:
    """Bloco final por sofascore_id para as linhas de UMA família do site."""
    ids = [str(r.get("sofascore_id")) for r in rows if r.get("sofascore_id") and str(r.get("sofascore_id")) in mapping]
    ids = list(dict.fromkeys(ids))
    ref = {i for i in ids if not mapping[i]["low_sample"]}
    coe, coe_mean = shrink([(i, mapping[i]["coe"], mapping[i]["coe_se"]) for i in ids], ref)
    xpv, xpv_mean = shrink(
        [(i, mapping[i]["xpv_pass"], mapping[i]["xpv_se"]) for i in ids if mapping[i]["xpv_pass"] is not None], ref
    )
    # Cruzamento: a diferença entre atletas é quase toda ruído (poucos por atleta),
    # então não encolhe — mostra o acerto real com a faixa de Wilson (80%) e a
    # média da posição (cruzamentos somados de quem tem 15+).
    cross = {}
    tot_n = tot_won = 0
    for i in ids:
        n, acc = mapping[i]["cross_n"], mapping[i]["cross_acc"]
        if not n or acc is None:
            continue
        if n >= 15:
            tot_n += n
            tot_won += acc / 100 * n
        if n >= MIN_CROSSES:
            cross[i] = (acc, *wilson(acc / 100, n))
    cross_mean = tot_won / tot_n * 100 if tot_n else float("nan")

    def r(x, d):
        return round(x, d) if x is not None and not math.isnan(x) else None

    out = {}
    for i in ids:
        v = dict(mapping[i])
        if i in coe:
            v["coe_adj"], v["coe_lo"], v["coe_hi"] = (r(x, 2) for x in coe[i])
        v["coe_pos"] = r(coe_mean, 2)
        if i in xpv:
            v["xpv_adj"], v["xpv_lo"], v["xpv_hi"] = (r(x, 4) for x in xpv[i])
        v["xpv_pos"] = r(xpv_mean, 4)
        if i in cross:
            v["cross_adj"], v["cross_lo"], v["cross_hi"] = (r(x, 1) for x in cross[i])
        v["cross_pos"] = r(cross_mean, 1)
        out[i] = v
    return out


def patch_row(row: dict, block: dict | None, meta: dict) -> bool:
    value = {**block, "games": meta["games"], "until": meta.get("last_date")} if block else None
    if value is None:
        return row.pop("pass_value", None) is not None
    if row.get("pass_value") == value:
        return False
    row["pass_value"] = value
    return True


def apply(blob: dict) -> None:
    mapping, meta = blob["players"], blob["_meta"]
    written = 0
    for family in FAMILIES:
        path = LEAGUE_DIR / f"family-{family}.json"
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        rows = data.get("players") if isinstance(data, dict) else data
        blocks = enrich_family(rows, mapping)
        dirty = False
        for row in rows:
            block = blocks.get(str(row.get("sofascore_id"))) if row.get("sofascore_id") else None
            if patch_row(row, block, meta):
                dirty = True
            if row.get("pass_value"):
                written += 1
            pp = LEAGUE_DIR / "profiles" / f"{row.get('player_id')}.json"
            if pp.is_file():
                prof = json.loads(pp.read_text(encoding="utf-8"))
                if patch_row(prof, block, meta):
                    pp.write_text(json.dumps(prof, ensure_ascii=False), encoding="utf-8")
        if dirty:
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(f"pass_value em {written} linhas da Série A 2026", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", type=Path, help="pasta backend/ do xpv-xp_site (recalcula)")
    args = ap.parse_args()
    blob = build(args.engine) if args.engine else json.loads(OUT.read_text(encoding="utf-8"))
    apply(blob)


if __name__ == "__main__":
    main()
