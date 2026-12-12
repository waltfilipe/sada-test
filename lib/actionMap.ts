/**
 * Mapa de ações (coordenadas do SofaScore `rating-breakdown`), jogo a jogo.
 * Arquivos: data/action-maps/{liga}-{ano}/{ss}.json (scripts/build_action_maps.py).
 * x = direção de ataque do time do atleta (0 → 100), y = 0 direita → 100 esquerda.
 */

/** [tipo, x, y, fimX|null, fimY|null, bits] — bits: 1 certo, 2 passe-chave, 4 bola longa, 8 assistência. */
export type ActionTuple = [string, number, number, number | null, number | null, number];

export type ActionMapGame = {
  e: number;
  d: string | null;
  rd?: number | null;
  opp?: string | null;
  v: "h" | "a";
  sc?: string | null;
  min?: number | null;
  a: ActionTuple[];
  /** Coleta v1: o bit "certo" não vale (o SofaScore omite o resultado no erro). */
  no_outcome?: boolean;
};

export type ActionMapFile = {
  ss: number;
  lg: string;
  season: string;
  games: ActionMapGame[];
};

export const ACTION_OK = 1;
export const ACTION_KEYPASS = 2;
export const ACTION_LONG = 4;
export const ACTION_ASSIST = 8;

/** Ligas+temporadas com coordenadas coletadas (allmatch/fetch_action_coords.py). */
export const ACTION_MAP_SEASONS: Record<string, string[]> = {
  "serie-a": ["2026"],
  "serie-b": ["2026"],
};

export function hasActionMap(league: string | null | undefined, season: string | null | undefined): boolean {
  if (!league || !season) return false;
  return ACTION_MAP_SEASONS[league]?.includes(season) ?? false;
}

export type ActionGroup = "passes" | "carries" | "defensive" | "dribbles";

export function actionGroup(type: string): ActionGroup | null {
  if (type === "p" || type === "c" || type === "m") return "passes";
  if (type === "bc") return "carries";
  if (type === "dr") return "dribbles";
  if (type === "rec" || type === "tk" || type === "int" || type === "clr" || type === "blk") return "defensive";
  return null;
}

export const DEFENSIVE_LABELS: Record<string, string> = {
  rec: "Recuperação",
  tk: "Desarme",
  int: "Interceptação",
  clr: "Corte",
  blk: "Bloqueio",
};

/**
 * Progressivo (régua do Wyscout, campo de 105 m → 1 un. = 1,05 m): avança ≥30 m dentro
 * do campo próprio, ≥15 m cruzando o meio ou ≥10 m dentro do campo ofensivo.
 */
export function isProgressive(x: number, ex: number | null): boolean {
  if (ex == null || ex <= x) return false;
  const gain = ex - x;
  if (x < 50 && ex < 50) return gain >= 28.5;
  if (x < 50) return gain >= 14.3;
  return gain >= 9.5;
}

/** Passe cobrado da bandeirinha (escanteio) — fica fora de progressivos/terço final. */
export function isCornerKick(x: number, y: number): boolean {
  return x >= 99 && (y <= 1 || y >= 99);
}

/** Fim do lance no terço final (x ≥ 66,7) vindo de fora dele. */
export function entersFinalThird(x: number, ex: number | null): boolean {
  return ex != null && x < 66.7 && ex >= 66.7;
}
