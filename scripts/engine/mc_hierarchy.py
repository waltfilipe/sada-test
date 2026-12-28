"""Semantic archetype classification for Serie A meio-campistas (Wyscout + SofaScore)."""

from __future__ import annotations

import numpy as np
import pandas as pd

from .normalize import numeric_col

ARCHETYPE_LABELS = ("Contenção", "Construtor", "Box-to-box", "Híbrido")

HYBRID_Z_THRESHOLD = 0.30
# Rótulo = eixo de maior z (dez/2026). Antes Construtor exigia z ≥ 0,25 e, abaixo disso,
# caía no "menos pior" dos outros dois (sem mínimo) com bônus de parcela. Agora o mínimo
# vale para os três: maior eixo abaixo dele = perfil + qualificador "Equilibrado"
# ("Construtor | Equilibrado"), sem bônus nas parcelas. Igual a ex_hierarchy.py.
BALANCED_Z_THRESHOLD = 0.25
BALANCED_SUFFIX = "Equilibrado"
PRIMARY_SHARE_BOOST = 1.0

HYBRID_BADGE_BY_PAIR: dict[frozenset[str], tuple[str, str]] = {
    frozenset({"Contenção", "Construtor"}): ("Volante Base", "Base"),
    frozenset({"Contenção", "Box-to-box"}): ("MC Combativo", "Combativo"),
    frozenset({"Construtor", "Box-to-box"}): ("MC Projetivo", "Projetivo"),
}
HYBRID_BADGE_TRIPLE = ("MC Completo", "Completo")

DEF_COLS = ["DuelosDef", "total_clearance_p90", "interception_won_p90", "DuelosAr"]
CON_COLS = ["PassesProg", "PTF", "RecPasse", "PassesLongos"]
B2B_COLS = [
    "Finalizações",
    "ToquesArea",
    "CorridasProg",
    "DuelosOfRaw",
    "AcoesAtW",
    "DuelosDef",
    "interception_won_p90",
]


def _zscore(series: pd.Series) -> pd.Series:
    from .pool_reference import zscore_against

    return zscore_against(series)


def _axis_z(feat_df: pd.DataFrame, cols: list[str]) -> pd.Series:
    from .pool_reference import zscore_by_season

    seasons = feat_df["Temporada"] if "Temporada" in feat_df.columns else None
    return pd.DataFrame({col: zscore_by_season(feat_df[col], seasons) for col in cols}).mean(axis=1)


def _softmax_shares(scores: np.ndarray) -> np.ndarray:
    shifted = scores - scores.max(axis=1, keepdims=True)
    exp = np.exp(shifted)
    weights = exp / exp.sum(axis=1, keepdims=True)
    return weights * 100.0


def _strong_axes(z_def: float, z_con: float, z_b2b: float, thr: float = HYBRID_Z_THRESHOLD) -> list[str]:
    axes: list[tuple[str, float]] = [
        ("Contenção", z_def),
        ("Construtor", z_con),
        ("Box-to-box", z_b2b),
    ]
    return [name for name, value in axes if value >= thr]


def _hybrid_badge(strong: list[str], z_def: float, z_con: float, z_b2b: float) -> tuple[str | None, str | None]:
    if len(strong) < 2:
        return None, None
    if len(strong) >= 3:
        return HYBRID_BADGE_TRIPLE
    zmap = {"Contenção": z_def, "Construtor": z_con, "Box-to-box": z_b2b}
    ordered = sorted(strong, key=lambda name: zmap[name], reverse=True)
    key = frozenset(ordered[:2])
    badge, short = HYBRID_BADGE_BY_PAIR.get(key, (f"Híbrido {'+'.join(ordered[:2])}", ordered[0][:4]))
    return badge, short


def _primary_archetype(z_def: float, z_con: float, z_b2b: float) -> tuple[str, bool]:
    """(eixo de maior z, equilibrado = nenhum eixo chega ao mínimo)."""
    zmap = {"Contenção": z_def, "Construtor": z_con, "Box-to-box": z_b2b}
    primary = max(zmap, key=zmap.get)
    return primary, zmap[primary] < BALANCED_Z_THRESHOLD


def _branch_scores(feat_df: pd.DataFrame) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "Contenção": _axis_z(feat_df, DEF_COLS),
            "Construtor": _axis_z(feat_df, CON_COLS),
            "Box-to-box": _axis_z(feat_df, B2B_COLS),
        },
        index=feat_df.index,
    )[list(ARCHETYPE_LABELS[:3])]


def _mix_shares(feat_df: pd.DataFrame, primaries: list[str], balanced: list[bool] | None = None) -> pd.DataFrame:
    branches = _branch_scores(feat_df).copy()
    flags = balanced or [False] * len(primaries)
    for idx, primary, flat in zip(feat_df.index, primaries, flags):
        if primary in branches.columns and not flat:
            branches.loc[idx, primary] += PRIMARY_SHARE_BOOST
    share_matrix = _softmax_shares(branches.to_numpy())
    return pd.DataFrame(share_matrix, columns=list(ARCHETYPE_LABELS[:3]), index=feat_df.index)


def build_mc_feature_df(pool: pd.DataFrame) -> pd.DataFrame:
    out = pool.copy()
    if "CorridasProg" not in out.columns:
        out["CorridasProg"] = pd.to_numeric(out.get("Corridas progressivas/90"), errors="coerce").fillna(0)
    if "DuelosOfRaw" not in out.columns:
        out["DuelosOfRaw"] = pd.to_numeric(out.get("Duelos ofensivos/90"), errors="coerce").fillna(0)
    if "AcoesAtW" not in out.columns:
        out["AcoesAtW"] = pd.to_numeric(out.get("Acções atacantes com sucesso/90"), errors="coerce").fillna(0)
    if "RecPasse" not in out.columns:
        out["RecPasse"] = pd.to_numeric(out.get("Passes recebidos/90"), errors="coerce").fillna(0)
    if "interception_won_p90" not in out.columns:
        out["interception_won_p90"] = pd.to_numeric(out.get("Interseções/90", out.get("Interseções")), errors="coerce").fillna(0)
    for col in dict.fromkeys(DEF_COLS + CON_COLS + B2B_COLS):
        out[col] = numeric_col(out, col)
    unique_cols = list(dict.fromkeys(DEF_COLS + CON_COLS + B2B_COLS))
    if "Temporada" in out.columns:
        unique_cols.append("Temporada")
    return out[unique_cols].copy()


def _classify_archetypes(feat_df: pd.DataFrame) -> pd.DataFrame:
    z_def = _axis_z(feat_df, DEF_COLS)
    z_con = _axis_z(feat_df, CON_COLS)
    z_b2b = _axis_z(feat_df, B2B_COLS)

    primaries: list[str] = []
    balanced: list[bool] = []
    labels: list[str] = []
    badges: list[str | None] = []
    badge_short: list[str | None] = []

    for idx in feat_df.index:
        zd = float(z_def.loc[idx])
        zc = float(z_con.loc[idx])
        zb = float(z_b2b.loc[idx])
        strong = _strong_axes(zd, zc, zb)
        flat = False
        if len(strong) >= 2:
            primary = "Híbrido"
            badge, short = _hybrid_badge(strong, zd, zc, zb)
        else:
            primary, flat = _primary_archetype(zd, zc, zb)
            badge, short = None, None
        primaries.append(primary)
        balanced.append(flat)
        labels.append(f"{primary} | {BALANCED_SUFFIX}" if flat else primary)
        badges.append(badge)
        badge_short.append(short)

    shares = _mix_shares(feat_df, primaries, balanced)

    return pd.DataFrame(
        {
            "cluster_archetype": primaries,
            "cluster_archetype_label": labels,
            "cluster_hybrid_badge": badges,
            "cluster_hybrid_badge_short": badge_short,
            "cluster_share_contencao": shares["Contenção"].round(1),
            "cluster_share_construtor": shares["Construtor"].round(1),
            "cluster_share_boxtobox": shares["Box-to-box"].round(1),
            "mc_z_cont": z_def,
            "mc_z_con": z_con,
            "mc_z_b2b": z_b2b,
        },
        index=feat_df.index,
    )


def apply_mc_hierarchical_clusters(pool: pd.DataFrame) -> pd.DataFrame:
    """Add cluster_archetype, hybrid badge and per-axis share columns."""
    out = pool.copy()
    feat_df = build_mc_feature_df(out)
    classified = _classify_archetypes(feat_df)
    for col in classified.columns:
        out[col] = classified[col]
    return out
