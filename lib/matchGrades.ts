/**
 * Letras de desempenho por jogo (nota SofaScore → F…A+) e perfil de
 * consistência do atleta numa competição/temporada.
 *
 * Calibração (estudo sobre 144 mil atuações com nota, Séries A/B/C 2022–26,
 * jogos com 45+ min): as três séries têm a mesma distribuição (mediana 6,9;
 * P90 ~7,55; P99 ~8,5), então a régua é única. Fatia de jogos por letra:
 * A+ 2% · A 4% · B+ 12% · B 18% · C+ 16% · C 26% · D 16% · F 6%.
 *
 * Consistência (temporadas com 8+ jogos de 45+ min, 5.133 casos): piso =
 * P10, típico = mediana, teto = P90 das notas. Queda (típico − piso) e pico
 * (teto − típico) são quase independentes (r = 0,17), então o perfil cruza
 * os dois eixos contra a régua da posição (atacantes/extremos têm teto
 * natural maior que meias e zagueiros). Jogos curtos (<45 min) têm nota
 * achatada (mediana 6,6, dp 0,36) e ficam fora do perfil.
 */

export type Grade = "A+" | "A" | "B+" | "B" | "C+" | "C" | "D" | "F";

/** Corte inferior de cada letra (nota SofaScore). */
export const GRADE_CUTS: ReadonlyArray<readonly [Grade, number]> = [
  ["A+", 8.3],
  ["A", 7.8],
  ["B+", 7.4],
  ["B", 7.1],
  ["C+", 6.85],
  ["C", 6.6],
  ["D", 6.3],
  ["F", 0],
];

/** Faixas de letra do gráfico (letras vizinhas agrupadas: C/C+, B/B+). */
export const GRADE_ZONES: ReadonlyArray<{ label: string; from: number; to: number; grade: Grade }> = [
  { label: "F", from: 0, to: 6.3, grade: "F" },
  { label: "D", from: 6.3, to: 6.6, grade: "D" },
  { label: "C", from: 6.6, to: 7.1, grade: "C" },
  { label: "B", from: 7.1, to: 7.8, grade: "B" },
  { label: "A", from: 7.8, to: 8.3, grade: "A" },
  { label: "A+", from: 8.3, to: 99, grade: "A+" },
];

export function gradeOf(rating: number): Grade {
  for (const [grade, cut] of GRADE_CUTS) if (rating >= cut) return grade;
  return "F";
}

/** Classe CSS da letra (cor): g-ap, g-a, g-bp, g-b, g-cp, g-c, g-d, g-f. */
export function gradeClass(grade: Grade): string {
  return `g-${grade.toLowerCase().replace("+", "p")}`;
}

/** Ligas do site → competições do match log Transfermarkt (cid). */
export const LEAGUE_TM_COMPS: Record<string, readonly string[]> = {
  "serie-a": ["BRA1"],
  "serie-b": ["BRA2", "BR2P"],
  "serie-c": ["BRA3"],
  "serie-d": ["BRA4", "BR4P"],
  "est-paulista-a1": ["BCP1", "BCPF"],
  "est-carioca": ["BRCG", "BRCF", "BRCR", "BRP5"],
  "est-mineiro": ["BRCM"],
  "est-gaucho": ["BRRS", "BRga", "RSFF", "BRQR"],
  "est-paranaense": ["BRPR", "BRP1"],
  "est-catarinense": ["BRSC", "BRP3"],
  "est-baiano": ["BRCB"],
  "est-pernambucano": ["BRPE"],
  "est-cearense": ["BRCE", "BCE1"],
  "est-goiano": ["BRGO", "BRP2"],
  "est-paraense": ["BRPA"],
  "est-alagoano": ["BRAL"],
  "est-potiguar": ["BRRN"],
  // sem cobertura no Transfermarkt: histórico vazio
  "est-paulista-a2": [],
  "est-paulista-a3": [],
  "est-paulista-a4": [],
  "est-copa-paulista": [],
};

export const CONSISTENCY_MIN_MINUTES = 45;
export const CONSISTENCY_MIN_GAMES = 6;

type FamilyScale = { up: [number, number]; down: [number, number]; sd: number[] };

/**
 * Régua por posição (Séries A/B/C 2022–26, temporadas com 6+ jogos de 45+ min, ~98 mil atuações):
 * P35/P75 de pico (teto − típico) e queda (típico − piso); decis do desvio com as pontas presas
 * ao piso/teto (P10/P90) — um jogo isolado (um 9,4) não infla o índice.
 */
const SCALES: Record<string, FamilyScale> = {
  todos: { up: [0.44, 0.7], down: [0.36, 0.55], sd: [0.225, 0.266, 0.296, 0.322, 0.35, 0.377, 0.41, 0.456, 0.53] },
  atacantes: { up: [0.48, 0.8], down: [0.3, 0.5], sd: [0.217, 0.258, 0.291, 0.322, 0.354, 0.385, 0.42, 0.472, 0.556] },
  extremos: { up: [0.5, 0.77], down: [0.35, 0.54], sd: [0.23, 0.275, 0.31, 0.34, 0.365, 0.398, 0.43, 0.472, 0.546] },
  laterais: { up: [0.44, 0.68], down: [0.4, 0.58], sd: [0.248, 0.281, 0.312, 0.333, 0.355, 0.38, 0.405, 0.446, 0.499] },
  "meio-campistas": { up: [0.38, 0.6], down: [0.3, 0.48], sd: [0.19, 0.233, 0.257, 0.282, 0.304, 0.322, 0.346, 0.376, 0.424] },
  zagueiros: { up: [0.4, 0.6], down: [0.4, 0.58], sd: [0.234, 0.268, 0.293, 0.318, 0.343, 0.365, 0.388, 0.421, 0.465] },
};

/** Pico ou queda só definem o perfil quando superam o outro lado por esta margem (em nota). */
const ASYMMETRY = 0.15;
/** Destaque = A ou A+; jogo ruim = D ou F. */
const HIGHLIGHT_MIN = 7.8;
const LOW_BELOW = 6.6;

export type ConsistencyKind = "constante" | "picos" | "normal" | "oscila" | "imprevisivel";

export const CONSISTENCY_LABEL: Record<ConsistencyKind, string> = {
  constante: "Constante",
  picos: "Regular com picos",
  normal: "Variação normal",
  oscila: "Oscila para baixo",
  imprevisivel: "Imprevisível",
};

const CONSISTENCY_TEXT: Record<ConsistencyKind, string> = {
  constante: "Mesmo nível quase todo jogo.",
  picos: "Piso firme, com jogos de destaque.",
  normal: "Varia o esperado para a posição.",
  oscila: "Bom padrão, mas com jogos bem abaixo.",
  imprevisivel: "Alterna destaques e jogos fracos.",
};

export type Consistency = {
  kind: ConsistencyKind;
  label: string;
  text: string;
  /** 0–100: quanto maior, menos a nota varia (contra a posição). */
  index: number;
  games: number;
  floor: Grade;
  typical: Grade;
  ceiling: Grade;
  highlights: number; // jogos A/A+
  lows: number; // jogos D/F (abaixo de 6,6)
  /** Notas de referência (P10, mediana, P90) — desenham a faixa no gráfico. */
  p10: number;
  median: number;
  p90: number;
};

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Perfil de consistência a partir das notas de jogos com 45+ minutos. */
export function consistencyOf(ratings: number[], family?: string | null): Consistency | null {
  if (ratings.length < CONSISTENCY_MIN_GAMES) return null;
  const scale = SCALES[family ?? ""] ?? SCALES.todos;
  const sorted = [...ratings].sort((a, b) => a - b);
  const med = quantile(sorted, 0.5);
  const p10 = quantile(sorted, 0.1);
  const p90 = quantile(sorted, 0.9);
  const up = p90 - med;
  const down = med - p10;
  // desvio com as pontas presas ao piso/teto: robusto a um jogo isolado
  const clipped = ratings.map((r) => Math.min(p90, Math.max(p10, r)));
  const mean = clipped.reduce((s, r) => s + r, 0) / clipped.length;
  const sd = Math.sqrt(clipped.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, clipped.length - 1));
  const highlights = ratings.filter((r) => r >= HIGHLIGHT_MIN).length;
  const lows = ratings.filter((r) => r < LOW_BELOW).length;
  const level = (value: number, [low, high]: [number, number]) => (value >= high ? 2 : value < low ? 0 : 1);
  const u = level(up, scale.up);
  const d = level(down, scale.down);
  // percentil do desvio na posição (interpolado entre decis) → índice invertido
  const deciles = scale.sd;
  let pct = 100;
  for (let i = 0; i < deciles.length; i += 1) {
    if (sd <= deciles[i]) {
      const prev = i === 0 ? deciles[0] - (deciles[1] - deciles[0]) : deciles[i - 1];
      const frac = Math.max(0, Math.min(1, (sd - prev) / (deciles[i] - prev || 1)));
      pct = i * 10 + frac * 10;
      break;
    }
  }
  const index = Math.round(100 - pct);
  // Pico/queda só viram perfil quando dominam o outro lado e os jogos confirmam:
  // "picos" pede ao menos um jogo A; "oscila" pede mais jogos D/F que jogos A
  // (um zagueiro com três A e nenhum F não "oscila para baixo" por 0,01 de corte).
  let kind: ConsistencyKind = "normal";
  if (u === 2 && d === 2) kind = "imprevisivel";
  else if (u === 2 && up - down >= ASYMMETRY && highlights >= 1) kind = "picos";
  else if (d === 2 && down - up >= ASYMMETRY && lows > highlights) kind = "oscila";
  else if (u < 2 && d < 2 && ((u === 0 && d === 0) || index >= 70)) kind = "constante";
  return {
    kind,
    label: CONSISTENCY_LABEL[kind],
    text: CONSISTENCY_TEXT[kind],
    index,
    games: ratings.length,
    floor: gradeOf(p10),
    typical: gradeOf(med),
    ceiling: gradeOf(p90),
    highlights,
    lows,
    p10,
    median: med,
    p90,
  };
}
