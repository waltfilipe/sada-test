"""Perfis dos atacantes por eixos (mesmo desenho de extremos/laterais/meio-campistas).

Três eixos de estilo, cada um = média dos z das colunas contra a amostra
qualificada do pool, re-padronizada (eixos com 1 ou 4 colunas ficam na mesma
régua — sem isso o eixo de 1 coluna venceria o argmax por ter mais variância):

- **Finalizador** — presença e volume de finalização: toques na área, xG/90,
  finalizações/90.
- **Alvo** — referência aérea: duelos aéreos *ganhos*/90 (volume × % ganhos).
  "Passes longos recebidos" ficou de fora: também marca quem ataca a
  profundidade (Rony, Yuri Alberto viravam Alvo).
- **Móvel** — mobilidade com bola e sem bola: acelerações, corridas
  progressivas, dribles e recepções em profundidade.

Eficiência de gol (gols/toque, gols − xG) e criação (xA, passes-chave) ficam
fora dos eixos: medem qualidade/função, não estilo, e aproximavam Alvo de
Finalizador no modelo antigo (índice + 2 normalizado → parcelas ~33/33/33,
rótulo decidido por 3 pontos).

Dois eixos com z ≥ ``HYBRID_Z_THRESHOLD`` = Híbrido, com selo do par
("Finalizador Móvel" etc.). Parcelas = softmax(z × ``SHARE_TEMPERATURE``).
Calibração (A/B/C 2026, 900+ min, dez/2026): diferença mediana entre a 1ª e a
2ª parcela 47 pts (antes 7) e ~16% de híbridos.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from .normalize import numeric_col

ARCHETYPE_LABELS = ("Finalizador", "Alvo", "Móvel", "Híbrido")
SHARE_KEYS = {"Finalizador": "finalizador", "Alvo": "alvo", "Móvel": "movel"}

HYBRID_Z_THRESHOLD = 0.75
SHARE_TEMPERATURE = 1.6

FIN_COLS = ["ToquesArea", "npxG", "Finalizações"]
ALVO_COLS = ["DuelosArW"]
MOV_COLS = ["Acelerações", "CorridasProg", "Dribles", "Rec.PassesPrf."]

HYBRID_BADGE_BY_PAIR: dict[frozenset[str], tuple[str, str]] = {
    frozenset({"Finalizador", "Móvel"}): ("Finalizador Móvel", "Fin. Móvel"),
    frozenset({"Finalizador", "Alvo"}): ("Finalizador de Área", "Fin. Área"),
    frozenset({"Alvo", "Móvel"}): ("Referência Móvel", "Ref. Móvel"),
}
HYBRID_BADGE_TRIPLE = ("Atacante Completo", "Completo")


def _zscore(series: pd.Series) -> pd.Series:
    from .pool_reference import zscore_against

    return zscore_against(series, clip=2.5, fillna=0.0)


def _axis_z(feat_df: pd.DataFrame, cols: list[str]) -> pd.Series:
    raw = pd.DataFrame({col: _zscore(feat_df[col]) for col in cols}).mean(axis=1)
    return _zscore(raw)


def build_at_feature_df(pool: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame(index=pool.index)
    out["ToquesArea"] = numeric_col(pool, "ToquesArea")
    out["npxG"] = numeric_col(pool, "npxG")
    out["Finalizações"] = numeric_col(pool, "Finalizações")
    duelos = numeric_col(pool, "DuelosAr")
    pct = numeric_col(pool, "%DuelosAr")
    out["DuelosArW"] = duelos * pct
    out["Acelerações"] = pd.to_numeric(pool.get("Acelerações/90", pool.get("Acelerações")), errors="coerce").fillna(0)
    out["CorridasProg"] = pd.to_numeric(pool.get("Corridas progressivas/90", pool.get("Cond.Prog")), errors="coerce").fillna(0)
    out["Dribles"] = numeric_col(pool, "Dribles")
    out["Rec.PassesPrf."] = numeric_col(pool, "Rec.PassesPrf.")
    return out.fillna(0.0)


def _classify(feat_df: pd.DataFrame) -> pd.DataFrame:
    z = pd.DataFrame(
        {
            "Finalizador": _axis_z(feat_df, FIN_COLS),
            "Alvo": _axis_z(feat_df, ALVO_COLS),
            "Móvel": _axis_z(feat_df, MOV_COLS),
        },
        index=feat_df.index,
    )
    primaries: list[str] = []
    badges: list[str | None] = []
    badge_short: list[str | None] = []
    for idx in z.index:
        zmap = {name: float(z.at[idx, name]) for name in z.columns}
        strong = sorted((n for n, v in zmap.items() if v >= HYBRID_Z_THRESHOLD), key=lambda n: zmap[n], reverse=True)
        if len(strong) >= 2:
            primaries.append("Híbrido")
            badge = HYBRID_BADGE_TRIPLE if len(strong) >= 3 else HYBRID_BADGE_BY_PAIR[frozenset(strong[:2])]
            badges.append(badge[0])
            badge_short.append(badge[1])
        else:
            primaries.append(max(zmap, key=zmap.get))
            badges.append(None)
            badge_short.append(None)

    scores = z.to_numpy() * SHARE_TEMPERATURE
    scores = scores - scores.max(axis=1, keepdims=True)
    weights = np.exp(scores)
    shares = weights / weights.sum(axis=1, keepdims=True) * 100.0

    out = pd.DataFrame(
        {
            "cluster_archetype": primaries,
            "cluster_archetype_label": primaries,
            "cluster_hybrid_badge": badges,
            "cluster_hybrid_badge_short": badge_short,
            "at_z_fin": z["Finalizador"],
            "at_z_alvo": z["Alvo"],
            "at_z_mov": z["Móvel"],
        },
        index=feat_df.index,
    )
    for i, name in enumerate(z.columns):
        out[f"cluster_share_{SHARE_KEYS[name]}"] = np.round(shares[:, i], 1)
    return out


def apply_at_hierarchical_clusters(pool: pd.DataFrame) -> pd.DataFrame:
    out = pool.copy()
    classified = _classify(build_at_feature_df(out))
    for col in classified.columns:
        out[col] = classified[col]
    return out
