/**
 * Mapa de ações (coordenadas do SofaScore `rating-breakdown`), jogo a jogo.
 * Arquivos: data/action-maps/{liga}-{ano}/{ss}.json (scripts/build_action_maps.py).
 * x = direção de ataque do time do atleta (0 → 100), y = 0 direita → 100 esquerda.
 */

/**
 * [tipo, x, y, fimX|null, fimY|null, bits, ...leituras] — bits: 1 certo, 2 passe-chave, 4 bola longa,
 * 8 assistência. Leituras (scripts/engine/action_insights.py): passe/cruzamento → xPass, xPV, xKP,
 * padrão (0–4, -1 fora); condução → xT ganho; drible → xT do local.
 */
export type ActionTuple = [string, number, number, number | null, number | null, number, ...(number | null)[]];

export const passXp = (a: ActionTuple) => (a[6] ?? null) as number | null;
export const passXpv = (a: ActionTuple) => (a[7] ?? null) as number | null;
export const passXkp = (a: ActionTuple) => (a[8] ?? null) as number | null;
export const passCluster = (a: ActionTuple) => (a[9] ?? -1) as number;
/** Condução: xT(fim) − xT(início). Drible: xT do local. */
export const actionXt = (a: ActionTuple) => (a[6] ?? null) as number | null;

export type PassCluster = {
  id: number;
  n: number;
  share: number;
  x: number;
  y: number;
  ex: number;
  ey: number;
  from: string;
  to: string;
  kind: string;
  m: number;
  acc?: number;
  xpv?: number;
};

export type ActionInsightMetric =
  | "carry_xt_p90"
  | "carry_box_p90"
  | "carry_val_p90"
  | "carry_prog_p90"
  | "carry_prog_m"
  | "carry_prog_gain_p90"
  | "drib_rec100"
  | "carry_prog_rec100"
  | "drib_ft_p90"
  | "def_p90"
  | "def_height"
  | "cs_p90"
  | "rp_p90";

/** Leituras da temporada do atleta (percentil na família do xPass, 450+ min da liga+temporada). */
export type ActionInsights = {
  fam: string | null;
  min: number;
  carry_xt_p90: number;
  carry_box_p90: number;
  carry_val_p90: number;
  /** Conduções progressivas (régua Wyscout) por 90, distância média (m, 8+) e metros ganhos rumo ao gol por 90. */
  carry_prog_p90?: number;
  carry_prog_m?: number | null;
  carry_prog_gain_p90?: number;
  carry_prog_n?: number;
  /** Passes recebidos/90 (Wyscout) e, por 100 deles, dribles e conduções progressivas. */
  rec_p90?: number | null;
  drib_n?: number;
  drib_rec100?: number | null;
  carry_prog_rec100?: number | null;
  drib_ft_p90: number;
  drib_ft_ok: number | null;
  drib_ft_n: number;
  def_p90: number;
  def_height: number | null;
  def_n: Record<string, number>;
  clusters: PassCluster[];
  pct?: Partial<Record<ActionInsightMetric, number>>;
  ref: number;
};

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
  ins?: ActionInsights | null;
  games: ActionMapGame[];
  /** Média da posição por zona (data/action-maps/{liga}-{ano}/zones.json), anexada pela API. */
  zref?: import("./passZones").ZoneRef | null;
  /** Finalizações da temporada (data/action-maps/{liga}-{ano}/shots.json), anexadas pela API. */
  shots?: ShotData | null;
  /** Ligações entre ações (data/action-maps/{liga}-{ano}/links.json), anexadas pela API. */
  links?: ActionLinks | null;
};

/**
 * Ligações pelo encaixe das coordenadas (scripts/build_action_links.py). Índices em `games[].a`;
 * o do chute é a posição em `shots.s`. -1 = não há.
 */
export type ActionLinks = {
  /** Condução que terminou em finalização: [jogo, condução, chute, drible no caminho]. */
  cs: [number, number, number, number][];
  /** Bola recuperada que virou progressão: [jogo, ação defensiva, condução, passe, bits 1 condução / 2 passe]. */
  rp: [number, number, number, number, number][];
  /** Bolas ganhas (desarme, interceptação, recuperação). */
  wins: number;
  cs_p90: number;
  rp_p90: number;
  pct: Partial<Record<"cs_p90" | "rp_p90", number>>;
};

/**
 * Finalização (scripts/build_shot_maps.py): [jogo, minuto, acréscimo, x, y, xG, xGOT, resultado,
 * situação, corpo, gol_y, gol_z]. x/y na orientação do mapa; gol_y/gol_z = boca do gol do SofaScore
 * (traves ≈45 e ≈55, travessão ≈38; y > 50 = canto esquerdo de quem chuta).
 */
export type ShotTuple = [
  number, number, number | null, number, number, number | null, number | null,
  ShotResult, string, string, number | null, number | null,
];
export type ShotResult = "g" | "s" | "m" | "b" | "p" | "l";

export type ShotMetric = "shots_p90" | "xg_p90" | "xg_shot" | "ot_pct" | "gxg" | "xg00_p90" | "dec_p90" | "pts";

/** Números da temporada (contexto do placar refeito chute a chute — build_shot_context.py). */
export type ShotContext = {
  min: number;
  n: number;
  ot: number;
  g: number;
  gp: number;
  xg?: number;
  npxg?: number;
  xgot_ot?: number;
  xg_ot?: number;
  /** Minutos em campo com o jogo 0 a 0, chutes e xG nesse trecho. */
  min00: number;
  n00: number;
  xg00?: number;
  /** Gols decisivos: empataram (deq) ou puseram à frente (dfr). */
  dec: number;
  deq: number;
  dfr: number;
  /** Pelo resultado final: gol da vitória (gw), gol do empate (gd) e pontos somados (+2 / +1). */
  gw: number;
  gd: number;
  pts: number;
  fam: string | null;
  pct: Partial<Record<ShotMetric, number>>;
  ref: number;
};

export type ShotData = { s: ShotTuple[]; c: ShotContext; has_xg: boolean };

export const ACTION_OK = 1;
export const ACTION_KEYPASS = 2;
export const ACTION_LONG = 4;
export const ACTION_ASSIST = 8;

/**
 * Versão dos dados do mapa na URL de /api/action-map: o navegador guarda a resposta em cache,
 * então mude este valor quando o formato ou o conteúdo servido mudar (ex.: entrada de `shots`).
 */
export const ACTION_MAP_DATA_VERSION = "3";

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
  clr: "Rebatida",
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

/**
 * Condução progressiva (dez/2026): avança ≥15 m dentro do campo próprio, ≥10 m cruzando o
 * meio ou ≥5 m dentro do campo ofensivo. Passes seguem a régua do Wyscout (isProgressive).
 */
export function isProgressiveCarry(x: number, ex: number | null): boolean {
  if (ex == null || ex <= x) return false;
  const gain = ex - x;
  if (x < 50 && ex < 50) return gain >= 14.3;
  if (x < 50) return gain >= 9.5;
  return gain >= 4.8;
}

/** Passe cobrado da bandeirinha (escanteio) — fica fora de progressivos/terço final. */
export function isCornerKick(x: number, y: number): boolean {
  return x >= 99 && (y <= 1 || y >= 99);
}

/** Área adversária (16,5 m × 40,3 m em campo de 105 × 68). */
export function inBox(x: number, y: number): boolean {
  return x >= 100 - (16.5 / 105) * 100 && Math.abs(y - 50) <= (40.3 / 68) * 50;
}

/** Saída de bola do meio-campo. */
export function isKickoff(x: number, y: number): boolean {
  return Math.abs(x - 50) < 1.2 && Math.abs(y - 50) < 1.2;
}

/** Fim do lance no terço final (x ≥ 66,7) vindo de fora dele. */
export function entersFinalThird(x: number, ex: number | null): boolean {
  return ex != null && x < 66.7 && ex >= 66.7;
}
