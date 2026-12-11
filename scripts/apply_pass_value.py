"""Risco e valor do passe (xPass + xPV) por atleta — Série A 2026.

Dois modelos já treinados no repositório xpv-xp_site (sem retreino aqui):

- **xPass** (``models/xpass_logistic.joblib``): probabilidade de o passe chegar,
  regressão logística em origem/destino (grade 12×8) + geometria, treinada em
  ~779 mil passes europeus SofaScore. Acerto real − esperado = "acerto acima
  do esperado" (COE, em p.p.).
- **xPV** (``xp_engine``, Model 4): valor do destino de cada passe certo —
  raridade origem→destino na referência global europeia × progresso ×
  acessibilidade (0–1). Passes de impacto = xPV + resíduo + progresso no topo
  da faixa de distância.

Calibração na Série A 2026: acerto real 81,6% × esperado 80,5% (curtos 86,4 ×
85,3; longos 60,3 × 59,0).

Uso:
  python scripts/apply_pass_value.py --engine <xpv-xp_site>/backend
      → recalcula a partir de PassBR26_updated/season_all.csv e grava
        data/pass-value/serie-a-2026.json, depois aplica nas linhas.
  python scripts/apply_pass_value.py
      → só reaplica o json já gerado (sem precisar do motor).

Bloco ``pass_value`` em family-*.json + profiles/ da Série A (temporada
corrente), casado por ``sofascore_id``. Exibido no pop-up "Raio-X do passe"
(``PassTendencies.tsx``).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SS_DIR = Path(os.environ.get("SOFASCORE_DIR", ROOT.parent / "sofascore-download"))
SRC = SS_DIR / "PassBR26_updated" / "season_all.csv"
MATCHES = SS_DIR / "nacionais" / "serie-a" / "2026" / "partidas.jsonl"
LEAGUE_DIR = ROOT / "data" / "serie-a"
OUT = ROOT / "data" / "pass-value" / "serie-a-2026.json"
FAMILIES = ("zagueiros", "laterais", "meio-campistas", "extremos", "atacantes")
MIN_PASSES = 50          # abaixo disso não grava
FULL_PASSES = 100        # régua do xpv-xp_site para amostra completa
FULL_MINUTES = 450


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


def build(engine: Path) -> dict:
    import pandas as pd

    sys.path.insert(0, str(engine))
    import xp_engine as xe  # noqa: E402
    import xpass_engine as xpe  # noqa: E402

    frame = pd.read_csv(SRC, low_memory=False)
    frame["league_source"] = "brasileirao"
    print(f"Série A 2026: {len(frame)} passes, {frame.event_id.nunique()} jogos", flush=True)
    season = xe._build_season_passes_from_frame(frame, blend_league_reference=False, refit_artifacts=False)
    clf = xpe.get_xpass_model().steps[-1][1]
    if not hasattr(clf, "multi_class"):  # modelo salvo em sklearn mais novo; binário = "auto"
        clf.multi_class = "auto"
    season = xpe.attach_xpass_to_passes(season)
    mins = minutes_by_player(set(frame.event_id.astype(int)))

    players: dict[str, dict] = {}
    for pid, grp in season.groupby("player_id", sort=False):
        pid = str(int(pid)) if not isinstance(pid, str) else pid
        att = grp[grp[xpe.XPASS_COL].notna()]
        n = len(att)
        minutes = mins.get(pid, 0)
        if n < MIN_PASSES or minutes <= 0:
            continue
        xp = att[xpe.XPASS_COL].to_numpy(float)
        won = att["is_won"].astype(int).to_numpy()
        long_mask = att["distance_band"].astype(str).to_numpy() == "long"

        def coe(mask):
            return round(float((won[mask].mean() - xp[mask].mean()) * 100), 1) if int(mask.sum()) >= 25 else None

        comp = grp[grp["is_won"] & grp["has_end"]]
        xpv = comp[xe.XP_COL].to_numpy(float)
        impact = int(comp[xe.THREAT_COL].sum())
        p90 = 90.0 / minutes
        players[pid] = {
            "passes": n,
            "minutes": int(minutes),
            "acc": round(float(won.mean() * 100), 1),
            "acc_exp": round(float(xp.mean() * 100), 1),
            "coe": round(float((won.mean() - xp.mean()) * 100), 1),
            "coe_short": coe(~long_mask),
            "coe_long": coe(long_mask),
            "long_share": round(float(long_mask.mean() * 100), 1),
            "xpv_pass": round(float(xpv.mean()), 3) if len(xpv) else None,
            "xpv_p90": round(float(xpv.sum()) * p90, 2),
            "xpv_res_p90": round(float(comp[xe.XP_RESIDUAL_COL].sum()) * p90, 2),
            "impact_p90": round(impact * p90, 2),
            "impact_rate": round(impact / max(len(comp), 1) * 100, 1),
            "low_sample": bool(n < FULL_PASSES or minutes < FULL_MINUTES),
        }
    completed = season[season.is_won & season.has_end]
    meta = {
        "league": "serie-a",
        "season": "2026",
        "games": int(frame.event_id.nunique()),
        "passes": int(len(season)),
        "acc": round(float(season["is_won"].mean() * 100), 1),
        "acc_exp": round(float(season[xpe.XPASS_COL].mean() * 100), 1),
        "xpv_pass": round(float(completed[xe.XP_COL].mean()), 3),
        "impact_rate": round(float(completed[xe.THREAT_COL].mean() * 100), 1),
        "last_date": str(frame["match_date"].max())[:10] if "match_date" in frame else None,
        "source": "xpv-xp_site (xpass_logistic + xp_m4, referência global europeia)",
    }
    blob = {"_meta": meta, "players": players}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(blob, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"{len(players)} atletas → {OUT.relative_to(ROOT)}", flush=True)
    return blob


def patch_row(row: dict, mapping: dict, meta: dict) -> bool:
    ss = row.get("sofascore_id")
    value = mapping.get(str(ss)) if ss else None
    if value is not None:
        value = {**value, "games": meta["games"], "until": meta.get("last_date")}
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
        players = data.get("players") if isinstance(data, dict) else data
        dirty = False
        for row in players:
            if patch_row(row, mapping, meta):
                dirty = True
            if row.get("pass_value"):
                written += 1
            pp = LEAGUE_DIR / "profiles" / f"{row.get('player_id')}.json"
            if pp.is_file():
                prof = json.loads(pp.read_text(encoding="utf-8"))
                if patch_row(prof, mapping, meta):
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
