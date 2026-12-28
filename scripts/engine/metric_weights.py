"""Pesos contra redundância das métricas de um perfil (dez/2026).

Média simples deixava duas métricas que medem quase a mesma coisa (ex.: passes
progressivos e passes longos) contarem dobrado. Cada métrica pesa
1 / Σ_j max(0, r_kj) — a soma das correlações positivas dela com as do perfil
(a própria entra com 1) na amostra qualificada da liga+temporada. Métricas
independentes ficam com peso 1; duas idênticas dividem o peso de uma.
"""

from __future__ import annotations

import pandas as pd

QUALIFIED_PCT = 0.15  # %Minutos mínimo para a amostra das correlações
MIN_SAMPLE = 15


def redundancy_weights(frame: pd.DataFrame, minutes_pct: pd.Series | None = None) -> dict[str, float]:
    cols = list(frame.columns)
    if len(cols) < 2:
        return {c: 1.0 for c in cols}
    sample = frame
    if minutes_pct is not None:
        mask = pd.to_numeric(minutes_pct, errors="coerce").fillna(0) >= QUALIFIED_PCT
        if int(mask.sum()) >= MIN_SAMPLE:
            sample = frame[mask]
    if len(sample) < MIN_SAMPLE:
        return {c: 1.0 for c in cols}
    corr = sample.apply(pd.to_numeric, errors="coerce").corr().fillna(0.0).clip(lower=0.0)
    for c in cols:
        corr.loc[c, c] = 1.0
    return {c: 1.0 / float(corr[c].sum()) for c in cols}


def weighted_mean(frame: pd.DataFrame, weights: dict[str, float]) -> pd.Series:
    """Média ponderada linha a linha, ignorando valores ausentes (como ``mean``)."""
    acc = pd.Series(0.0, index=frame.index)
    total = pd.Series(0.0, index=frame.index)
    for c in frame.columns:
        values = pd.to_numeric(frame[c], errors="coerce")
        w = weights.get(c, 1.0)
        acc = acc + values.fillna(0.0) * w
        total = total + values.notna() * w
    return (acc / total.where(total > 0)).astype(float)
