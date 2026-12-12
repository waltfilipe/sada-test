"""Treina um xPass (chance de o passe chegar) por posição do passador.

Base: passes SofaScore de 10 ligas europeias 2025/26 + Copa do Mundo 2026, que
ficam no repositório xpv-xp_site (``backend/*.csv``, ~2,9 mi de passes com bola
rolando, todas as posições). Cruzamentos ficam fora: entram à parte no site
("acerto no cruzamento × média da posição").

Família por passe: ``engine/xpass_positions.infer_family`` (G/M/F do SofaScore;
D separado em zagueiro × lateral pela origem dos passes no jogo).

Validação: 20% dos jogos separados (por jogo, nunca por passe); compara com o
xPass original do xpv-xp_site (só meio-campistas) no mesmo conjunto.

Uso:
  python scripts/train_xpass_positions.py --engine <clone do xpv-xp_site>/backend
Saída: data/pass-value/models/xpass-{gk,cb,fb,mf,fw}.joblib + xpass-meta.json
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
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from engine.xpass_positions import FAMILIES, FAMILY_LABEL, FB_LATERAL_M, design_matrix, infer_family, is_cross  # noqa: E402

OUT = ROOT / "data" / "pass-value" / "models"
FILES = {
    "premier_league": "season_all_PL.csv", "italia_seriea": "season_all_italiaseriea.csv",
    "laliga": "season_all_laligapasses.csv", "bundesliga": "bundesliga_passes.csv",
    "ligue1": "ligue1_passes.csv", "belgian": "belgian_passes.csv", "eredivisie": "eredivise_passes.csv",
    "greek": "greek_passes.csv", "portugal": "portugal_passes.csv", "turkey": "turkey_passes.csv",
    "worldcup": "season_all.csv",
}
C = 0.08


def log(msg: str) -> None:
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def load(engine: Path) -> pd.DataFrame:
    sys.path.insert(0, str(engine))
    import passes_engine as pe  # noqa: E402
    import xp_study_engine as xse  # noqa: E402

    frames = []
    for league, name in FILES.items():
        raw = pd.read_csv(engine / name, low_memory=False)
        raw = raw[raw["category"].astype(str).str.lower() == "passes"]
        e = xse._enrich_match_passes(raw)
        e["pos_raw"] = raw["position_raw"].astype(str).str.upper().str[0].to_numpy()
        e = pe.filter_live_ball_passes(e)
        e = e[e["has_end"]].copy()
        e["league"] = league
        frames.append(e)
        log(f"  {league}: {len(e)} passes")
    return pd.concat(frames, ignore_index=True)


def fit(X, y) -> Pipeline:
    model = Pipeline([
        ("scaler", StandardScaler(with_mean=False)),
        ("logistic", LogisticRegression(C=C, solver="lbfgs", max_iter=800)),
    ])
    model.fit(X, y)
    return model


def metrics(y: np.ndarray, p: np.ndarray) -> dict:
    return {
        "n": int(len(y)),
        "auc": round(float(roc_auc_score(y, p)), 4),
        "brier": round(float(brier_score_loss(y, p)), 4),
        "logloss": round(float(log_loss(y, np.clip(p, 1e-6, 1 - 1e-6))), 4),
        "real": round(float(y.mean() * 100), 2),
        "expected": round(float(p.mean() * 100), 2),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", type=Path, required=True)
    args = ap.parse_args()

    log("carregando passes europeus …")
    eu = load(args.engine)
    eu["family"] = infer_family(eu)
    eu = eu[~is_cross(eu)].reset_index(drop=True)
    log(f"{len(eu)} passes (sem cruzamentos); famílias: {eu['family'].value_counts().to_dict()}")

    old_model = None
    try:
        sys.path.insert(0, str(args.engine))
        import xpass_engine as xpe  # noqa: E402

        old_model = xpe.get_xpass_model()
        clf = old_model.steps[-1][1]
        if not hasattr(clf, "multi_class"):
            clf.multi_class = "auto"
    except Exception as exc:  # noqa: BLE001
        log(f"modelo original indisponível para comparação: {exc}")

    rng = np.random.default_rng(42)
    events = eu["event_id"].unique()
    holdout = set(rng.choice(events, size=int(len(events) * 0.2), replace=False))
    test_mask = eu["event_id"].isin(holdout).to_numpy()

    OUT.mkdir(parents=True, exist_ok=True)
    meta: dict = {
        "version": "xpass_pos_v1",
        "c": C,
        "fb_lateral_m": FB_LATERAL_M,
        "leagues": list(FILES),
        "crosses": "excluídos do treino",
        "holdout": "20% dos jogos",
        "families": {},
    }
    for fam in FAMILIES:
        sub = eu[eu["family"] == fam]
        tr, te = sub[~test_mask[sub.index]], sub[test_mask[sub.index]]
        X_tr, X_te = design_matrix(tr), design_matrix(te)
        y_tr, y_te = tr["is_won"].astype(int).to_numpy(), te["is_won"].astype(int).to_numpy()
        model = fit(X_tr, y_tr)
        new = metrics(y_te, model.predict_proba(X_te)[:, 1])
        entry = {"label": FAMILY_LABEL[fam], "passes": int(len(sub)), "holdout_new": new}
        if old_model is not None:
            entry["holdout_old"] = metrics(y_te, old_model.predict_proba(X_te)[:, 1])
        log(f"{fam}: novo {new}" + (f" | original {entry['holdout_old']}" if "holdout_old" in entry else ""))
        final = fit(design_matrix(sub), sub["is_won"].astype(int).to_numpy())
        joblib.dump(final, OUT / f"xpass-{fam}.joblib", compress=3)
        meta["families"][fam] = entry
    (OUT / "xpass-meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"modelos em {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
