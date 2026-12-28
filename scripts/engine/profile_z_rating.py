"""Profile-based z-score overall rating with light minutes shrinkage.

R1 (dez/2026): a nota é a média dos z de cada perfil **ponderada pelas parcelas**
do atleta (``share_col``), não só as métricas do rótulo ativo — um rótulo
decidido por poucos pontos trocava a régua inteira (Carlos Vinícius: 7,6 como
Alvo, 5,6 como Finalizador com parcelas 41/37).
R2: volume vira ação certa onde a planilha dá o acerto ("A*B" = produto):
duelos defensivos e aéreos ganhos, dribles certos, cruzamentos certos,
finalizações no gol, passes certos.
R3 (dez/2026): métricas redundantes dentro do perfil dividem o peso
(``engine.metric_weights``: 1 / soma das correlações positivas na amostra
qualificada).
R4: qualidade e posse — duelos defensivos, aéreos e dribles somam a taxa de
acerto encolhida pelo volume (``_rate_*``: k ações de prior na média da liga)
ao volume certo; desarmes, interceptações e duelos defensivos são ajustados
pela posse do time (``_padj``: fator do Wyscout "Interceções ajust. à posse" ÷
"Interseções/90", mediana por equipe, entre 0,7 e 1,4 — time que tem mais a
bola defende menos vezes e não perde por isso).
R5: laterais construtores contam criação (``criacao``: passes-chave + xA).
R6 (dez/2026): uma conta só — as notas de perfil também saem daqui, na mesma
régua da geral: ``nota_k = 6,5 + 1,15·tanh(w·z_k/1,5)`` e
``geral = 6,5 + 1,15·tanh(w·Σ parcela_k·z_k/1,5)`` (w = %Minutos^0,4). A geral
fica entre a menor e a maior nota de perfil (antes vinham do tri-composto,
escala ±1,85 com piso de especialidade, e a geral podia ficar acima de todas).
Sobrescreve ``nota_*``, ``rating_*``, ``rank_*`` e ``rating_perfil``.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from .metric_weights import redundancy_weights, weighted_mean
from .normalize import rank_players
from .tri_composite_rating import TriCompositeFamilyConfig, _active_nota_col

# Composite metric key → raw pool columns (certos/90 or volume fields).
METRIC_TO_COLUMNS: dict[str, tuple[str, ...]] = {
    "passes_prog": ("CompPassesProg",),
    "passes_long": ("CompBL",),
    "ptf_mitigated": ("CompPTF",),
    "distribuicao": ("CompPasse", "RecPasse"),
    "duelos_def": ("DuelosDef*%DuelosDefW*_padj", "_rate_def"),
    "rebatidas": ("Carrinhos*_padj",),
    "interceptions": ("Interseções*_padj",),
    "eficiencia_def_v2": ("_def_eff_z",),
    "duelos_ar": ("DuelosAr*%DuelosAr", "_rate_ar"),
    "dribles": ("Dribles*%EffDribles", "_rate_drib"),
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
    "criacao": ("PassesChave", "xA"),
}

# taxa de acerto encolhida: (coluna da taxa, coluna do volume/90, k ações de prior)
RATE_COLUMNS: dict[str, tuple[str, str, float]] = {
    "_rate_def": ("%DuelosDefW", "DuelosDef", 40.0),
    "_rate_ar": ("%DuelosAr", "DuelosAr", 25.0),
    "_rate_drib": ("%EffDribles", "Dribles", 25.0),
}
PADJ_CLIP = (0.7, 1.4)


def _num(pool: pd.DataFrame, col: str) -> pd.Series:
    return pd.to_numeric(pool[col], errors="coerce") if col in pool.columns else pd.Series(np.nan, index=pool.index)


def _prepare(pool: pd.DataFrame) -> pd.DataFrame:
    """Colunas auxiliares: fator de posse por equipe e taxas de acerto encolhidas."""
    out = pool.copy()
    raw_int, adj_int = _num(out, "Interseções/90"), _num(out, "Interceções ajust. à posse")
    ratio = (adj_int / raw_int).where(raw_int > 0.3)
    if "Equipe" in out.columns and ratio.notna().any():
        team = ratio.groupby(out["Equipe"]).transform("median")
        factor = team.fillna(ratio).fillna(1.0)
    else:
        factor = pd.Series(1.0, index=out.index)
    out["_padj"] = factor.clip(*PADJ_CLIP)
    minutes = _num(out, "Minutos jogados:").fillna(0.0)
    for name, (rate_col, vol_col, k) in RATE_COLUMNS.items():
        rate, vol = _num(out, rate_col), _num(out, vol_col)
        n = (vol * minutes / 90.0).fillna(0.0).clip(lower=0.0)
        if rate.notna().sum() == 0:
            continue
        valid = rate.notna() & (n > 0)
        prior = float((rate[valid] * n[valid]).sum() / n[valid].sum()) if valid.any() else float(rate.mean())
        out[name] = (rate.fillna(prior) * n + prior * k) / (n + k)
    return out


NOTA_MU = 6.5
NOTA_SCALE = 1.15
NOTA_TAU = 1.5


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
    prepared = _prepare(pool)
    metric_keys = {key for spec in config.profiles for key in spec.metric_cols}
    z_by_metric = {key: _metric_z(prepared, key) for key in metric_keys}

    minutes = pd.to_numeric(out.get(config.minutes_col, 0), errors="coerce").fillna(0.0)
    shrink_exp = 0.4

    # z médio de cada perfil (métricas do perfil)
    profile_z = {}
    for spec in config.profiles:
        frame = pd.DataFrame({key: z_by_metric[key] for key in spec.metric_cols if key in z_by_metric})
        weights = redundancy_weights(frame, out.get(config.minutes_col))
        profile_z[spec.slug] = weighted_mean(frame, weights)

    w_all = minutes.clip(lower=0.0) ** shrink_exp
    w_all = w_all.clip(upper=1.0)
    for spec in config.profiles:
        nota = (NOTA_MU + NOTA_SCALE * np.tanh(w_all * profile_z[spec.slug] / NOTA_TAU)).round(2)
        out[spec.nota_col] = nota
        out[f"rating_{spec.slug}"] = nota.round(1)
        out[f"rank_{spec.slug}"] = rank_players(out[f"rating_{spec.slug}"])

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
        rating = NOTA_MU + NOTA_SCALE * float(np.tanh(z_shrunk / NOTA_TAU))
        ratings.append(round(rating, 1))

    out["rating_geral"] = ratings
    out["rank_geral"] = rank_players(out["rating_geral"])
    out["nota_global"] = out["rating_geral"]

    def active(row: pd.Series) -> float:
        col = _active_nota_col(row, config)
        return float(row[col]) if col else float(row["rating_geral"])

    out["rating_perfil"] = out.apply(active, axis=1).round(1)
    out["rank_perfil"] = rank_players(out["rating_perfil"])
    return out
