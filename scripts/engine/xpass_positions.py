"""xPass por posição: família do passador inferida pela origem dos passes + matriz de features.

Campo no padrão StatsBomb (120 × 80), já convertido pelo ``_enrich_match_passes``
do xpv-xp_site (x = direção do ataque, y = largura). O SofaScore só marca a linha
do atleta (G/D/M/F); o "D" junta zagueiros e laterais. Separação por jogo: mediana
da distância lateral (|y − 40|) das origens dos passes do defensor naquele jogo —
a distribuição na Europa (2,9 mi de passes) é bimodal, com vale em 22–24 m.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy import sparse

FIELD_X = 120.0
FIELD_Y = 80.0
COLS, ROWS = 12, 8
FB_LATERAL_M = 23.0          # mediana |y−40| ≥ 23 m no jogo → lateral
MIN_PASSES_MATCH = 8         # abaixo disso usa a mediana do atleta na temporada
FAMILIES = ("gk", "cb", "fb", "mf", "fw")
FAMILY_LABEL = {"gk": "goleiros", "cb": "zagueiros", "fb": "laterais", "mf": "meio-campistas", "fw": "atacantes"}
_RAW_TO_FAMILY = {"G": "gk", "M": "mf", "F": "fw"}


def infer_family(passes: pd.DataFrame) -> pd.Series:
    """Família por passe (gk/cb/fb/mf/fw). Precisa de pos_raw (G/D/M/F), player_id, event_id, y_start."""
    fam = passes["pos_raw"].map(_RAW_TO_FAMILY)
    d = passes["pos_raw"] == "D"
    if d.any():
        sub = passes.loc[d, ["player_id", "event_id", "y_start"]].copy()
        sub["lat"] = (sub["y_start"] - FIELD_Y / 2).abs()
        per_match = sub.groupby(["player_id", "event_id"])["lat"].agg(["size", "median"])
        per_player = sub.groupby("player_id")["lat"].median()
        med = per_match["median"].where(
            per_match["size"] >= MIN_PASSES_MATCH,
            per_match.index.get_level_values(0).map(per_player).to_numpy(),
        )
        lookup = pd.Series(np.where(med >= FB_LATERAL_M, "fb", "cb"), index=per_match.index)
        keys = pd.MultiIndex.from_arrays([sub["player_id"], sub["event_id"]])
        fam.loc[d] = lookup.reindex(keys).to_numpy()
    return fam.fillna("mf")


def _cells(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    xb = np.linspace(0.0, FIELD_X, COLS + 1)
    yb = np.linspace(0.0, FIELD_Y, ROWS + 1)
    xi = np.clip(np.digitize(x, xb, right=True) - 1, 0, COLS - 1)
    yi = np.clip(np.digitize(y, yb, right=True) - 1, 0, ROWS - 1)
    return yi * COLS + xi


def design_matrix(df: pd.DataFrame) -> sparse.csr_matrix:
    """Mesmas features do xPass original: geometria + célula 12×8 de origem e de destino."""
    xs, ys = df["x_start"].to_numpy(float), df["y_start"].to_numpy(float)
    xe, ye = df["x_end"].to_numpy(float), df["y_end"].to_numpy(float)
    dx, dy = xe - xs, ye - ys
    dist = np.sqrt(dx ** 2 + dy ** 2)
    safe = np.maximum(dist, 0.5)
    progress = np.clip(dx / safe, -1.0, 1.0)
    lateral = np.abs(dy) / safe
    forward = dx / safe
    geom = np.column_stack([dist, dist ** 2, np.sqrt(dist), progress, lateral, forward, lateral * dist, forward * dist])
    n = len(df)
    rows = np.arange(n)
    n_cells = COLS * ROWS
    o = sparse.csr_matrix((np.ones(n), (rows, _cells(xs, ys))), shape=(n, n_cells))
    d = sparse.csr_matrix((np.ones(n), (rows, _cells(xe, ye))), shape=(n, n_cells))
    return sparse.hstack([sparse.csr_matrix(geom), o, d]).tocsr()


def is_cross(df: pd.DataFrame) -> np.ndarray:
    return df["action_type"].astype(str).str.lower().to_numpy() == "cross"
