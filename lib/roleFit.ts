/** Protótipo Perfil · Função: estrelas por perfil/função e função exercida jogo a jogo. */
export type RoleFitStar = 1 | 2 | 3 | 4 | 5;

export type RoleFit = {
  fam: string;
  games: number;
  profiles: { p: string; pct: number; st: RoleFitStar }[];
  roles: { r: string; fm: string; pct: number | null; st: RoleFitStar | null }[];
  all: Record<string, { fm: string; st: RoleFitStar | null }>;
  dist: { r: string; n: number }[];
  /** posição média de cada jogo: x (0 próprio gol → 100), y (0 direita → 100 esquerda), função */
  pts: [number, number, string][];
};

export const ROLE_COLORS: Record<string, string> = {
  Lateral: "#8b9bb0",
  "Lateral por dentro": "#8980f5",
  "Ala por dentro": "#f36fa0",
  "Ala armador": "#31e981",
  Ala: "#1be7ff",
  "Ala avançado": "#ff8c42",
  Volante: "#8b9bb0",
  "Volante entre zagueiros": "#8980f5",
  "Armador recuado": "#31e981",
  "Meio-campista": "#1be7ff",
  "Armador de meio-campo": "#f36fa0",
  "Box-to-box": "#ff8c42",
  "Meia de corredor": "#fed766",
};

/** Ligas+temporadas com o protótipo calculado. */
export const ROLE_FIT_SEASONS: Record<string, string[]> = { "serie-a": ["2026"] };

export function hasRoleFit(league: string, season: string): boolean {
  return Boolean(ROLE_FIT_SEASONS[league]?.includes(season));
}
