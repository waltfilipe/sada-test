"""xKP: chance de um passe certo virar passe-chave (passe seguido de finalização).

Features no campo StatsBomb (120 × 80, x = direção do ataque): geometria do passe,
distância/ângulo do destino ao gol, ganho de proximidade, cruzamento, destino na
área + célula 16×12 de origem e de destino. Treino em ``scripts/train_xkp.py``.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy import sparse

NX, NY = 16, 12
GOAL_W = 7.32


def _cells(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    xi = np.clip((x / 120 * NX).astype(int), 0, NX - 1)
    yi = np.clip((y / 80 * NY).astype(int), 0, NY - 1)
    return yi * NX + xi


def in_box(x, y) -> np.ndarray:
    return (np.asarray(x, float) >= 102) & (np.abs(np.asarray(y, float) - 40) <= 22)


def design_matrix(df: pd.DataFrame) -> sparse.csr_matrix:
    xs, ys, xe, ye = (df[c].to_numpy(float) for c in ("x_start", "y_start", "x_end", "y_end"))
    cross = df["action_type"].astype(str).str.lower().eq("cross").to_numpy(float)
    dx, dy = xe - xs, ye - ys
    dist = np.hypot(dx, dy)
    safe = np.maximum(dist, 0.5)
    gd_end = np.hypot(120 - xe, 40 - ye)
    gd_start = np.hypot(120 - xs, 40 - ys)
    angle = np.abs(np.arctan2(GOAL_W * (120 - xe), (120 - xe) ** 2 + (ye - 40) ** 2 - (GOAL_W / 2) ** 2))
    geom = np.column_stack([
        dist, dx / safe, np.abs(dy) / safe, gd_end, np.log1p(gd_end), gd_start - gd_end, angle,
        cross, in_box(xe, ye).astype(float),
    ])
    n = len(df)
    rows = np.arange(n)
    o = sparse.csr_matrix((np.ones(n), (rows, _cells(xs, ys))), shape=(n, NX * NY))
    d = sparse.csr_matrix((np.ones(n), (rows, _cells(xe, ye))), shape=(n, NX * NY))
    return sparse.hstack([sparse.csr_matrix(geom), o, d]).tocsr()
