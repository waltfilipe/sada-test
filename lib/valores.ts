import type { LeagueId } from "./leagues";
import type { PositionFamily } from "./types";

/**
 * Valor SADA v5 — "espelho de mercado" por ATLETA.
 *
 * ln(V) = intercepto + Σ coef·variável, ajustado (ridge) sobre ln(valor TM) dos
 * atletas com ≥400 min no ano. O atleta é avaliado uma vez: minutos somados em
 * todas as competições do ano, nota ponderada por minutos e divisão nacional do
 * clube — o mesmo valor aparece em todas as páginas (Série A, estadual…).
 *
 * Coeficientes: data/cross-season/valor-model.json, gerado por
 * scripts/calibrate_valor_v5.py a partir de /api/valores/features. O valor TM
 * **não** entra como insumo — é a referência externa contra a qual o modelo é
 * comparado.
 */

export type ValorSide = "acima" | "neutro" | "abaixo" | "sem_tm";

/** Grupos de variáveis (prefixo do nome da variável no modelo). */
export const VALOR_GROUPS = [
  "liga",
  "nota",
  "idade",
  "min",
  "pos",
  "perfil",
  "contrato",
  "carreira",
  "reput",
  "clube",
] as const;
export type ValorGroup = (typeof VALOR_GROUPS)[number];

export const VALOR_GROUP_LABEL: Record<ValorGroup, string> = {
  liga: "Divisão",
  nota: "Desempenho",
  idade: "Idade",
  min: "Minutos",
  pos: "Posição",
  perfil: "Perfil",
  contrato: "Contrato",
  carreira: "Carreira",
  reput: "Reputação",
  clube: "Clube",
};

/** Efeito de cada grupo em ln(€), relativo ao atleta médio da base de treino. */
export type ValorFactors = Record<ValorGroup, number>;

export type ValorModel = {
  version: string;
  trained_at: string;
  n: number;
  alpha: number;
  intercept: number;
  coef: Record<string, number>;
  /** Média de cada variável na base de treino — referência dos fatores. */
  mean: Record<string, number>;
  /** Quantis 10% e 90% do resíduo em validação cruzada (ln). */
  interval: { lo: number; hi: number };
  metrics: Record<string, number>;
};

export type ValorCompetition = { league: LeagueId; minutes: number };

export type ValorPlayer = {
  playerId: string;
  athleteId: string | null;
  name: string;
  club: string;
  position: string;
  positionFamily: PositionFamily | null;
  profile: string | null;
  age: number | null;
  /** Nota do ano (ponderada por minutos entre as competições). */
  rating: number;
  /** Minutos do ano (todas as competições). */
  minutes: number;
  /** Competições do ano, mais minutos primeiro. */
  competitions: ValorCompetition[];
  /** Divisão nacional do clube usada no modelo (null = sem divisão nacional). */
  division: LeagueId | null;
  photo: string | null;
  /** Jogos de seleção principal (perfil TM). null = perfil não verificado. */
  caps: number | null;
  capsTeam: string | null;
  contractUntil: string | null;
  /** Anos restantes de contrato na data-base do modelo. */
  contractYears: number | null;
  /** Veio do exterior na última movimentação registrada (clube de origem fora do BR). */
  exAbroad: string | null;
  /** Minutos de Série A nas temporadas anteriores (2022–2025). */
  serieAMinutes: number;
  /** Clube G12 dono do passe quando o atleta está emprestado. */
  loanOwner: string | null;
  /** Valor de mercado Transfermarkt em € (referência — não alimenta o modelo). */
  marketValueEur: number | null;
  /** Estimativa SADA em €. */
  sadaValue: number;
  /** Faixa de 80% da estimativa (resíduos da validação cruzada). */
  sadaLow: number;
  sadaHigh: number;
  /** sadaValue / marketValueEur (>1 = mercado abaixo da produção). */
  ratio: number | null;
  side: ValorSide;
  /**
   * Probabilidade de "salto" (divisão acima ou exterior) na próxima
   * temporada — modelo logístico treinado em A/B/C 2022–2024 (AUC 0,65).
   * 0–100; null para posições fora das famílias de campo.
   */
  resaleScore: number | null;
  factors: ValorFactors;
  /** O que o atleta tem em cada grupo (texto curto que explica o fator). */
  reasons: Record<ValorGroup, string>;
};

export type ResaleModel = {
  version: string;
  auc: number;
  base_rate: number;
  coef: Record<string, number>;
  upsider_profiles: string[];
};

export type ValorSummary = {
  total: number;
  comTm: number;
  acima: number;
  abaixo: number;
  medianSada: number;
  /** Valor do atleta médio da base de treino — ponto de partida da explicação. */
  baseValue: number;
};

/** Formata valor em € estilo TM: 38M€ / 400mil€ / 50mil€. */
export function formatEur(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".", ",").replace(",0", "")}M€`;
  return `${Math.round(value / 1_000)}mil€`;
}
