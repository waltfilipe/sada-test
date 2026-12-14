"""Profile-based z-score overall rating with light minutes shrinkage.

R1 (dez/2026): a nota é a média dos z de cada perfil **ponderada pelas parcelas**
do atleta (``share_col``), não só as métricas do rótulo ativo — um rótulo
decidido por poucos pontos trocava a régua inteira (Carlos Vinícius: 7,6 como
Alvo, 5,6 como Finalizador com parcelas 41/37).
R2: volume vira ação certa onde a planilha dá o acerto ("A*B" = produto):
duelos defensivos e aéreos ganhos, dribles certos, cruzamentos certos,
finalizações no gol, passes certos.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from .normalize import rank_players
from .tri_composite_rating import TriCompositeFamilyConfig, _active_nota_col

# Composite metric key → raw pool columns (certos/90 or volume fields).
METRIC_TO_COLUMNS: dict[str, tuple[str, ...]] = {
    "passes_prog": ("CompPassesProg",),
    "passes_long": ("CompBL",),
    "ptf_mitigated": ("CompPTF",),
    "distribuicao": ("CompPasse", "RecPasse"),
    "duelos_def": ("DuelosDef*%DuelosDefW",),
    "rebatidas": ("Carrinhos",),
    "interceptions": ("Interseções",),
    "eficiencia_def_v2": ("_def_eff_z",),
    "duelos_ar": ("DuelosAr*%DuelosAr",),
    "dribles": ("Dribles*%EffDribles",),
    "cruzamentos": ("Cruz.*%EffCruz.",),
    "passes_finais": ("PassesChave", "PasseAreaW"),
    "ofensividade": ("ToquesArea", "AcoesAtW"),
    "finalizacoes": ("Finalizações*%EffFin", "npxG"),
    "efetividade_gol": ("Gols", "GolspTq", "Golsxg"),
    "conducao_prog": ("Cond.Prog",),
    "progressao": ("Cond.Prog", "Acelerações"),
    "toques_area": ("ToquesArea",),
    "rec_passes_long": ("RecPassesLngs",),
    "assist_xa": ("Assist", "xA"),
}


def _zscore_series(series: pd.Series, clip: float = 2.5) -> pd.Series:
    from .pool_reference import zscore_against

    return zscore_against(series, clip=clip, fillna=0.0)


def _column(pool: pd.DataFrame, spec: str) -> pd.Series | None:
    """Coluna do pool ou produto "A*B" (volume × taxa de acerto)."""
    parts = spec.split("*")
    if not all(part in pool.columns for part in parts):
        return None
    out = pd.to_numeric(pool[parts[0]], errors="coerce")
    for part in parts[1:]:
        out = out * pd.to_numeric(pool[part], errors="coerce")
    return out


def _metric_z(pool: pd.DataFrame, metric_key: str) -> pd.Series:
    if metric_key == "eficiencia_def_v2" and "_def_eff_z" in pool.columns:
        return pd.to_numeric(pool["_def_eff_z"], errors="coerce").fillna(0.0).clip(-2.5, 2.5)
    cols = METRIC_TO_COLUMNS.get(metric_key)
    if not cols:
        return pd.Series(0.0, index=pool.index)
    if cols == ("_def_eff_z",):
        if "_def_eff_z" not in pool.columns:
            return pd.Series(0.0, index=pool.index)
        return pd.to_numeric(pool["_def_eff_z"], errors="coerce").fillna(0.0).clip(-2.5, 2.5)
    series = {col: _column(pool, col) for col in cols}
    present = {col: values for col, values in series.items() if values is not None}
    if not present:
        return pd.Series(0.0, index=pool.index)
    frame = pd.DataFrame({col: _zscore_series(values) for col, values in present.items()})
    return frame.mean(axis=1)


def apply_profile_z_geral_rating(pool: pd.DataFrame, config: TriCompositeFamilyConfig) -> pd.DataFrame:
    """Replace rating_geral with mean z-score of active profile metrics + minutes shrinkage."""
    out = pool.copy()
    metric_keys = {key for spec in config.profiles for key in spec.metric_cols}
    z_by_metric = {key: _metric_z(out, key) for key in metric_keys}

    minutes = pd.to_numeric(out.get(config.minutes_col, 0), errors="coerce").fillna(0.0)
    shrink_exp = 0.4

    # z médio de cada perfil (métricas do perfil)
    profile_z = {
        spec.slug: pd.DataFrame({key: z_by_metric[key] for key in spec.metric_cols if key in z_by_metric}).mean(axis=1)
        for spec in config.profiles
    }

    ratings: list[float] = []
    for idx, row in out.iterrows():
        shares = {spec.slug: max(0.0, float(row.get(spec.share_col) or 0)) for spec in config.profiles}
        total = sum(shares.values())
        if total <= 0:
            # sem parcelas: cai no perfil ativo (comportamento antigo)
            active_col = _active_nota_col(row, config)
            spec = next((item for item in config.profiles if item.nota_col == active_col), None) or config.profiles[0]
            shares = {item.slug: float(item is spec) for item in config.profiles}
            total = 1.0
        z_mean = sum(shares[slug] / total * float(profile_z[slug].loc[idx]) for slug in shares)
        w = min(1.0, float(minutes.loc[idx]) ** shrink_exp)
        z_shrunk = w * z_mean
        rating = 6.5 + 1.15 * float(np.tanh(z_shrunk / 1.5))
        ratings.append(round(rating, 1))

    out["rating_geral"] = ratings
    out["rank_geral"] = rank_players(out["rating_geral"])
    return out
