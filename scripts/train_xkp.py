"""Treina o xKP (chance de um passe certo virar passe-chave) e fixa o corte do "passe de perigo".

Base: passes SofaScore de 10 ligas europeias 2025/26 + Copa 2026 (CSVs do
xpv-xp_site ``backend/*.csv``, coluna ``keypass`` = passe seguido de finalização),
bola rolando, só passes certos (~2,3 mi; 2,2% são passes-chave).

Estudo (dez/2026, Série A 235 jogos + Série B 380 jogos 2026): contra a regra
antiga de "passes de impacto" (percentil do xPV composto), o passe de perigo
(xKP ≥ P96 europeu) acerta 42–44% de passes que viram finalização (antes 5–6%),
pega 60–62% dos passes-chave (antes 15–17%) e 83% das assistências (antes 20%),
com a mesma estabilidade entre metades da temporada (0,68–0,73).

Uso:
  python scripts/train_xkp.py --engine <clone do xpv-xp_site>/backend
Saída: data/pass-value/models/xkp.joblib + xkp-meta.json (corte e validação)
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from engine.xkp import design_matrix  # noqa: E402
from train_xpass_positions import FILES  # noqa: E402

OUT = ROOT / "data" / "pass-value" / "models"
DANGER_PCT = 0.96  # passe de perigo = top 4% dos passes certos europeus em xKP
C = 0.1


def log(msg: str) -> None:
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def load(engine: Path) -> pd.DataFrame:
    sys.path.insert(0, str(engine))
    import passes_engine as pe  # noqa: E402
    import xp_study_engine as xse  # noqa: E402

    frames = []
    for league, name in FILES.items():
        raw = pd.read_csv(engine / name, low_memory=False)
        raw = raw[raw["category"].astype(str).str.lower() == "passes"].reset_index(drop=True)
        e = xse._enrich_match_passes(raw)
        e["keypass"] = raw["keypass"].astype(str).str.lower().eq("true").to_numpy()
        e = pe.filter_live_ball_passes(e)
        e = e[e["has_end"] & e["is_won"]].copy()
        frames.append(e)
        log(f"  {league}: {len(e)} passes certos")
    return pd.concat(frames, ignore_index=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", type=Path, required=True)
    args = ap.parse_args()
    eu = load(args.engine)
    log(f"{len(eu)} passes certos, {int(eu.keypass.sum())} passes-chave ({eu.keypass.mean() * 100:.2f}%)")

    rng = np.random.default_rng(7)
    events = eu["event_id"].unique()
    hold = set(rng.choice(events, len(events) // 5, replace=False))
    te = eu["event_id"].isin(hold).to_numpy()
    model = Pipeline([("scaler", StandardScaler(with_mean=False)), ("logistic", LogisticRegression(C=C, max_iter=1000))])
    model.fit(design_matrix(eu[~te]), eu.keypass[~te].astype(int))
    p = model.predict_proba(design_matrix(eu[te]))[:, 1]
    y = eu.keypass[te].astype(int).to_numpy()
    holdout = {
        "auc": round(float(roc_auc_score(y, p)), 4),
        "ap": round(float(average_precision_score(y, p)), 4),
        "real": round(float(y.mean() * 100), 3),
        "expected": round(float(p.mean() * 100), 3),
    }
    log(f"validação (20% dos jogos): {holdout}")

    model.fit(design_matrix(eu), eu.keypass.astype(int))
    xkp = model.predict_proba(design_matrix(eu))[:, 1]
    cut = float(np.quantile(xkp, DANGER_PCT))
    flagged = xkp >= cut
    OUT.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, OUT / "xkp.joblib", compress=3)
    meta = {
        "version": "xkp_v1",
        "target": "passe certo seguido de finalização (keypass SofaScore)",
        "leagues": list(FILES),
        "passes": int(len(eu)),
        "danger_pct": DANGER_PCT,
        "danger_cut": round(cut, 5),
        "danger_precision": round(float(eu.keypass[flagged].mean() * 100), 2),
        "holdout": holdout,
    }
    (OUT / "xkp-meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"corte do passe de perigo: xKP ≥ {cut:.4f} (P{DANGER_PCT * 100:.0f} europeu); modelos em {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
