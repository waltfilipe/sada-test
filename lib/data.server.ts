import "server-only";

import fs from "fs";
import path from "path";
import { SHOW_BIG_BOARD, withBigBoard } from "./bigBoard.server";
import { formatFoot } from "./feet";
import { CURRENT_SEASON, parseSeasonParam } from "./seasons";
import { DEFAULT_LEAGUE, isLeagueId, LEAGUES, type LeagueId } from "./leagues";
import { POSITION_FAMILIES } from "./positions";
import { playerStatBadges } from "./statBadges";
import { familySectionStats } from "./scatterAxis";
import { withResolvedSeasonPhoto, withResolvedSeasonPhotos } from "./playerPhotoLookup.server";
import { LEAGUE_TM_COMPS } from "./matchGrades";
import { withSadaValues } from "./valorSada.server";
import { withPlayersDepartures } from "./transfersLookup.server";
import type { PlayerHeatmapData, PlayerProfile, PlayerSearchRow, PlayerSummary, PositionFamily, SiteMeta } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");

function leagueDir(league: LeagueId, season?: string): string {
  const resolved = parseSeasonParam(season);
  if (resolved === CURRENT_SEASON) return path.join(DATA_DIR, league);
  return path.join(DATA_DIR, league, "seasons", resolved);
}

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
}

const metaCache = new Map<string, SiteMeta>();
const playersCache = new Map<string, { players: PlayerSummary[]; total: number }>();
const profileIndexCache = new Map<string, Map<string, PlayerProfile>>();
const searchRowsCache = new Map<string, PlayerSearchRow[]>();
const familyCache = new Map<string, PlayerProfile[]>();

function cacheKey(league: LeagueId, season?: string): string {
  return `${league}:${parseSeasonParam(season)}`;
}

/**
 * Coarser touch cloud for list and compare cards. Counts stay, so hotspots do not flatten.
 * Each bin sits at the weighted centroid of its touches: snapping to the bin centre laid the
 * points on a regular 8-unit lattice, which the narrow gaussian drew as rows of blobs (waves).
 */
export function compactHeatmap(heatmap: PlayerProfile["heatmap"]): PlayerProfile["heatmap"] {
  const points = heatmap?.points;
  if (!points?.length || points.length <= 90) return heatmap;
  const bins = new Map<string, { sx: number; sy: number; w: number }>();
  for (const point of points) {
    const key = `${Math.round(point.x / 8)}:${Math.round(point.y / 8)}`;
    const weight = point.w ?? 1;
    const prev = bins.get(key);
    if (prev) {
      prev.sx += point.x * weight;
      prev.sy += point.y * weight;
      prev.w += weight;
    } else bins.set(key, { sx: point.x * weight, sy: point.y * weight, w: weight });
  }
  return {
    ...heatmap,
    points: [...bins.values()].map((bin) => ({
      x: Math.round((bin.sx / bin.w) * 10) / 10,
      y: Math.round((bin.sy / bin.w) * 10) / 10,
      w: bin.w,
    })),
  };
}

function resolveLeague(league?: string): LeagueId {
  if (league && isLeagueId(league)) return league;
  return DEFAULT_LEAGUE;
}

export function getMeta(league?: string, season?: string): SiteMeta {
  const id = resolveLeague(league);
  const key = cacheKey(id, season);
  if (!metaCache.has(key)) {
    const file = path.join(leagueDir(id, season), "meta.json");
    if (!fs.existsSync(file)) {
      throw new Error(`Missing meta for league ${id} season ${parseSeasonParam(season)}. Run scripts/build_site_data.py`);
    }
    metaCache.set(key, readJson(file));
  }
  return metaCache.get(key)!;
}

const standingsFile = { data: null as Record<string, Record<string, string[]>> | null };
const standingsCache = new Map<string, string[]>();

/** Ordem final da tabela por liga/temporada (fonte: classificação oficial). */
export function getStandings(league?: string, season?: string): string[] {
  const id = resolveLeague(league);
  const key = cacheKey(id, season);
  if (!standingsCache.has(key)) {
    if (!standingsFile.data) {
      const file = path.join(DATA_DIR, "cross-season", "standings.json");
      standingsFile.data = fs.existsSync(file)
        ? readJson<Record<string, Record<string, string[]>>>(file)
        : {};
    }
    standingsCache.set(key, standingsFile.data[id]?.[parseSeasonParam(season)] ?? []);
  }
  return standingsCache.get(key)!;
}

/**
 * Cartão canônico do atleta: quando a linha traz `name_display` (override
 * curado — ex.: registro "João Vitor" → nome de guerra "Dantas"), o nome
 * exibido passa a ser o canônico em TODAS as competições. O nome cru da
 * fonte fica em `name_raw` para busca/match (matchers usam `name_raw ?? name`).
 */
function withDisplayName<T extends PlayerSummary>(player: T): T {
  const display = player.name_display;
  if (!display || display === player.name) return player;
  return { ...player, name: display, name_raw: player.name_raw ?? player.name };
}

export function getPlayers(league?: string, season?: string): PlayerSummary[] {
  const id = resolveLeague(league);
  const key = cacheKey(id, season);
  if (!playersCache.has(key)) {
    const file = path.join(leagueDir(id, season), "players.json");
    const payload = readJson<{ players: PlayerSummary[]; total: number }>(file);
    const resolved =
      parseSeasonParam(season) === CURRENT_SEASON
        ? payload.players
        : withResolvedSeasonPhotos(id, season ?? CURRENT_SEASON, payload.players);
    playersCache.set(key, {
      ...payload,
      players: withSadaValues(resolved, id, parseSeasonParam(season)).map(withDisplayName),
    });
  }
  return playersCache.get(key)!.players;
}

export function getSearchRows(league?: string, season?: string): PlayerSearchRow[] {
  const id = resolveLeague(league);
  const key = cacheKey(id, season);
  if (!searchRowsCache.has(key)) {
    const meta = getMeta(id, season);
    searchRowsCache.set(
      key,
      getPlayers(id, season).map((player) => {
        const profile = getPlayerProfile(player.player_id, id, season);
        const heatmap = meta.heatmaps_enabled ? profile?.heatmap : undefined;
        return {
          ...player,
          transfermarkt: player.transfermarkt ?? profile?.transfermarkt ?? null,
          goals: profile?.goals ?? 0,
          assists: profile?.assists ?? 0,
          tendencies: profile?.tendencies ?? {
            construcao: 0,
            ofensividade: 0,
            def1v1: 0,
            contencao: 0,
            duelo_aereo: 0,
          },
          badges: profile ? playerStatBadges(profile).map((badge) => badge.key) : [],
          scatter: profile?.scatter,
          stats: profile
            ? Object.fromEntries(
                familySectionStats(profile, player.position_family)
                  .filter((stat) => stat.value != null)
                  .map((stat) => [stat.label, stat.value as number]),
              )
            : {},
          heatmap: compactHeatmap(heatmap),
        };
      }),
    );
  }
  return searchRowsCache.get(key)!;
}

/** Campos que os quadros de escalação (elenco/prévios/time sombra) não consomem. */
const SQUAD_ROW_OMIT = new Set([
  "stats",
  "scatter",
  "heatmap",
  "cluster",
  "discipline",
  "hybrid_lean",
  "minutes_pct",
  "athlete_id",
  "person_key",
]);

/** Search rows enxutos para os boards — sem aspectos achatados nem clusters. */
export function getSquadRows(league?: string, season?: string): PlayerSearchRow[] {
  return getSearchRows(league, season).map(
    (row) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => !SQUAD_ROW_OMIT.has(key))) as PlayerSearchRow,
  );
}

/** Índice clube → contagem de atletas por liga (alimenta o picker sem serializar linhas). */
export function getClubIndex(): { leagueId: LeagueId; club: string; count: number }[] {
  const index: { leagueId: LeagueId; club: string; count: number }[] = [];
  for (const league of LEAGUES) {
    let players: PlayerSummary[];
    try {
      players = getPlayers(league.id);
    } catch {
      continue;
    }
    const counts = new Map<string, number>();
    for (const player of players) {
      if (!player.club) continue;
      counts.set(player.club, (counts.get(player.club) ?? 0) + 1);
    }
    for (const [club, count] of counts) {
      index.push({ leagueId: league.id, club, count });
    }
  }
  return index;
}

/**
 * Profiles live inside each `family-*.json`. Reading `profiles/*.json` as well
 * traced a second copy (~110 MB) into every serverless function and pushed each
 * route over Vercel's bundling budget, so Hobby created one function per route.
 */
function profileIndex(league: LeagueId, season?: string): Map<string, PlayerProfile> {
  const key = cacheKey(league, season);
  const cached = profileIndexCache.get(key);
  if (cached) return cached;
  const index = new Map<string, PlayerProfile>();
  for (const family of POSITION_FAMILIES) {
    for (const player of getFamilyPlayers(family.key, league, season)) {
      index.set(player.player_id, player);
    }
  }
  profileIndexCache.set(key, index);
  return index;
}

/** Campos da ficha que não mudam com a posição avaliada: ficam os da ficha original. */
const ALT_KEEP_HOME = new Set([
  "player_id",
  "name",
  "name_raw",
  "name_display",
  "club",
  "label",
  "transfermarkt",
  "sada_value",
  "photo",
  "athlete_id",
  "person_key",
  "departure",
]);
/** Blocos calculados só para a posição de origem: saem da ficha adaptada. */
const ALT_DROP = ["xprog", "role_fit", "pass_value", "big_board"] as const;

export type AltPositionEntry = { family: PositionFamily; minutes: number; share: number };

/** Segundas posições do atleta na temporada corrente (scripts/build_alt_positions.py). */
export function getAltPositions(playerId: string, league?: string): AltPositionEntry[] {
  const file = path.join(leagueDir(resolveLeague(league)), "alt-positions", "index.json");
  try {
    return readJson<Record<string, AltPositionEntry[]>>(file)[playerId] ?? [];
  } catch {
    return [];
  }
}

/**
 * Ficha do atleta avaliado em outra posição: percentis, aspectos, perfil e nota contra o
 * pool daquela família; identidade, foto, valor e blocos sem posição vêm da ficha original.
 * Id composto `{player_id}--{família}` (o PDF e o /api/similar usam assim).
 */
export function getAltPositionProfile(playerId: string, family: string, league?: string): PlayerProfile | null {
  if (!/^[a-z0-9-]+$/.test(family)) return null;
  const home = profileIndex(resolveLeague(league), undefined).get(playerId);
  if (!home) return null;
  const file = path.join(leagueDir(resolveLeague(league)), "alt-positions", `${playerId}--${family}.json`);
  if (!fs.existsSync(file)) return null;
  const alt = readJson<Record<string, unknown>>(file);
  const merged: Record<string, unknown> = { ...home };
  for (const key of ALT_DROP) delete merged[key];
  for (const [key, value] of Object.entries(alt)) if (!ALT_KEEP_HOME.has(key)) merged[key] = value;
  return merged as unknown as PlayerProfile;
}

export function getPlayerProfile(playerId: string, league?: string, season?: string): PlayerProfile | null {
  const alt = /^(.+)--([a-z-]+)$/.exec(playerId);
  if (alt && parseSeasonParam(season) === CURRENT_SEASON) return getAltPositionProfile(alt[1], alt[2], league);
  const player = profileIndex(resolveLeague(league), season).get(playerId) ?? null;
  if (!player) return null;
  return parseSeasonParam(season) === CURRENT_SEASON
    ? player
    : (withResolvedSeasonPhoto(resolveLeague(league), season ?? CURRENT_SEASON, player) as PlayerProfile);
}

export function getFamilyPlayers(family: PositionFamily, league?: string, season?: string): PlayerProfile[] {
  const id = resolveLeague(league);
  const key = `${cacheKey(id, season)}:${family}`;
  const cached = familyCache.get(key);
  if (cached) return cached;
  const filePath = path.join(leagueDir(id, season), `family-${family}.json`);
  if (!fs.existsSync(filePath)) return [];
  const payload = readJson<{ players: PlayerProfile[] }>(filePath);
  const resolved =
    parseSeasonParam(season) === CURRENT_SEASON
      ? payload.players
      : withResolvedSeasonPhotos(id, season ?? CURRENT_SEASON, payload.players);
  const withTransfers = withPlayersDepartures(id, parseSeasonParam(season), resolved);
  const withValues = withSadaValues(withTransfers, id, parseSeasonParam(season)).map(withDisplayName);
  const ranked = SHOW_BIG_BOARD && parseSeasonParam(season) === CURRENT_SEASON ? withBigBoard(id, family, withValues) : withValues;
  familyCache.set(key, ranked);
  return ranked;
}

export function filterPlayers(
  players: PlayerSummary[],
  filters: {
    family?: PositionFamily;
    club?: string;
    nationality?: string;
    foot?: string;
    profiles?: string[];
    height?: [number, number];
    minutes?: [number, number];
    birthYear?: [number, number];
    rating?: [number, number];
    tendencies?: Partial<Record<keyof PlayerProfile["tendencies"], [number, number]>>;
    search?: string;
  },
  league?: string,
  season?: string,
): PlayerSummary[] {
  return players.filter((player) => {
    if (filters.family && player.position_family !== filters.family) return false;
    if (filters.club && filters.club !== "all" && player.club !== filters.club) return false;
    if (filters.nationality && filters.nationality !== "all" && player.nationality !== filters.nationality) return false;
    if (filters.foot && filters.foot !== "all" && formatFoot(player.foot) !== filters.foot) return false;
    if (filters.profiles?.length && !filters.profiles.includes(player.profile)) return false;
    if (filters.height && player.height != null) {
      if (player.height < filters.height[0] || player.height > filters.height[1]) return false;
    }
    if (filters.minutes) {
      if (player.minutes < filters.minutes[0] || player.minutes > filters.minutes[1]) return false;
    }
    if (filters.birthYear && player.birth_year != null) {
      if (player.birth_year < filters.birthYear[0] || player.birth_year > filters.birthYear[1]) return false;
    }
    if (filters.rating) {
      if (player.rating < filters.rating[0] || player.rating > filters.rating[1]) return false;
    }
    if (filters.tendencies) {
      const profile = getPlayerProfile(player.player_id, league, season);
      if (!profile) return false;
      for (const [key, range] of Object.entries(filters.tendencies) as [
        keyof PlayerProfile["tendencies"],
        [number, number],
      ][]) {
        const value = profile.tendencies[key];
        if (value < range[0] || value > range[1]) return false;
      }
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      const hay = `${player.name} ${player.name_raw ?? ""} ${player.club} ${player.position}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export type MatchLogGame = {
  d: string;
  cid?: string | null;
  comp?: string | null;
  rd?: number | null;
  min?: number | null;
  xi?: number;
  in?: number | null;
  out?: number | null;
  g?: number;
  a?: number;
  yc?: number;
  rc?: number;
  yrc?: number;
  opp?: string | null;
  sc?: string | null;
  v?: "h" | "a";
  st?: string | null;
  season?: number;
  /** Partida no SofaScore (mesma data): nota, função e posição média. */
  ss?: MatchLogSofascore;
};

export type MatchLogSofascore = {
  /** nota SofaScore */
  r?: number;
  /** código da função (engine/match_roles.py) e rótulo PT */
  role?: string;
  rl?: string;
  form?: string;
  x?: number;
  y?: number;
  /** nível do adversário na classificação da temporada: 1 = terço de cima, 2 = meio, 3 = terço de baixo */
  ot?: 1 | 2 | 3;
  /** posição do adversário e nº de times (data/match-ratings/standings.json) */
  op?: number;
  on?: number;
};

export type MatchLogInjury = {
  /** início (ISO) */
  s: string;
  /** fim (ISO) — ausente se em aberto */
  e?: string;
  /** nome da lesão em inglês (Transfermarkt) */
  n?: string;
  /** jogos perdidos */
  mg?: number;
  /** dias fora */
  d?: number;
};

export type MatchLogFile = {
  tm_id: string;
  fetched_at: number;
  games: MatchLogGame[];
  inj?: MatchLogInjury[];
  /** "sofascore" quando o histórico vem só do SofaScore (sem Transfermarkt) */
  source?: "transfermarkt" | "sofascore";
};

type Standings = Record<string, Record<string, { n: number; teams: Record<string, [number, 1 | 2 | 3, number, number]> }>>;
let oppTableCache: { mtime: number; data: Standings } | null = null;

/** Classificação por liga + temporada (scripts/build_opponent_tiers.py). */
function oppTables(): Standings {
  const file = path.join(DATA_DIR, "match-ratings", "standings.json");
  try {
    const mtime = fs.statSync(file).mtimeMs;
    if (!oppTableCache || oppTableCache.mtime !== mtime) {
      oppTableCache = { mtime, data: JSON.parse(fs.readFileSync(file, "utf-8")) };
    }
    return oppTableCache.data;
  } catch {
    return {};
  }
}

function sofascoreRole(hit: SofascoreGame): MatchLogSofascore {
  const ss: MatchLogSofascore = {};
  const table = hit.lg && hit.season ? oppTables()[hit.lg]?.[String(hit.season)] : undefined;
  const opp = table && hit.opp ? table.teams[hit.opp] : undefined;
  if (opp) {
    ss.op = opp[0];
    ss.ot = opp[1];
    ss.on = table!.n;
  }
  if (hit.r) ss.r = hit.r;
  if (hit.role) {
    ss.role = hit.role;
    ss.rl = MATCH_ROLE_LABELS[hit.role] ?? hit.role;
  }
  if (hit.form && !hit.sub) ss.form = hit.form;
  if (hit.x != null && hit.y != null) {
    ss.x = hit.x;
    ss.y = hit.y;
  }
  return ss;
}

/**
 * Histórico da temporada só pelo SofaScore (data/match-ratings/{ss}.json, coleta v2 com gols, cartões
 * e banco) — competições sem Transfermarkt (Paulista A2/A3/A4, Copa Paulista) ou atleta sem tm.
 * Mesmo formato do match log do TM; o placar vira o do ponto de vista do time do atleta.
 */
export function getSofascoreMatchLog(ssId: string, league: string | null, leagueLabel?: string): MatchLogFile | null {
  let blob: { games?: SofascoreGame[] };
  try {
    blob = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "match-ratings", `${ssId}.json`), "utf-8"));
  } catch {
    return null;
  }
  const games: MatchLogGame[] = [];
  for (const hit of blob.games ?? []) {
    if (!hit.d || (league && hit.lg !== league)) continue;
    const [home, away] = (hit.sc ?? "").split("-");
    const sc = home != null && away != null && hit.sc ? (hit.v === "a" ? `${away}-${home}` : `${home}-${away}`) : null;
    const base: MatchLogGame = {
      d: hit.d,
      cid: hit.lg ?? null,
      comp: leagueLabel ?? hit.lg ?? null,
      rd: hit.rd ?? null,
      opp: hit.opp ?? null,
      sc,
      v: hit.v,
    };
    if (hit.bench) {
      games.push({ ...base, st: "in squad" });
      continue;
    }
    const game: MatchLogGame = { ...base, st: "played", min: hit.min ?? null };
    if (!hit.sub) game.xi = 1;
    if (hit.sub && hit.in != null) game.in = hit.in;
    if (hit.out != null) {
      game.out = hit.out;
      // titular substituído: minutos até a saída (o SofaScore soma acréscimos), como no TM
      if (!hit.sub) game.min = hit.out;
    }
    for (const key of ["g", "a", "yc", "rc", "yrc"] as const) if (hit[key]) game[key] = hit[key];
    const ss = sofascoreRole(hit);
    if (Object.keys(ss).length) game.ss = ss;
    games.push(game);
  }
  if (!games.length) return null;
  games.sort((a, b) => a.d.localeCompare(b.d));
  return { tm_id: `ss:${ssId}`, fetched_at: 0, games, source: "sofascore" };
}

/** Match log compacto do atleta (data/match-logs/{tm_id}.json) — montado por scripts/build_match_logs.py. */
export function getMatchLog(tmId: string): MatchLogFile | null {
  const file = path.join(DATA_DIR, "match-logs", `${tmId}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    return withMatchRatings(JSON.parse(fs.readFileSync(file, "utf-8")) as MatchLogFile);
  } catch {
    return null;
  }
}

const MATCH_ROLE_LABELS: Record<string, string> = {
  GK: "Goleiro",
  RB: "Lateral-direito",
  LB: "Lateral-esquerdo",
  RWB: "Ala direito",
  LWB: "Ala esquerdo",
  CB_R: "Zagueiro pela direita",
  CB_C: "Zagueiro central",
  CB_L: "Zagueiro pela esquerda",
  DM: "Volante",
  CM: "Meio-campista",
  RM: "Meia pela direita",
  LM: "Meia pela esquerda",
  AM: "Meia ofensivo",
  RW: "Ponta-direita",
  LW: "Ponta-esquerda",
  ST: "Centroavante",
};

type SofascoreGame = {
  d?: string;
  lg?: string;
  season?: string;
  rd?: number;
  team?: string;
  opp?: string;
  v?: "h" | "a";
  /** placar mandante-visitante */
  sc?: string;
  min?: number;
  r?: number;
  role?: string;
  form?: string;
  x?: number;
  y?: number;
  sub?: number;
  bench?: number;
  g?: number;
  a?: number;
  yc?: number;
  rc?: number;
  yrc?: number;
  in?: number;
  out?: number;
};

/** Liga do SofaScore → competições do TM em que o jogo pode estar (temporada regular + play-off). */
const SS_LEAGUE_TM_COMPS: Record<string, ReadonlySet<string>> = Object.fromEntries(
  Object.entries(LEAGUE_TM_COMPS).map(([league, comps]) => [league, new Set(comps)]),
);

let byTmCache: { mtime: number; map: Record<string, string[]> } | null = null;

function sofascoreIdsForTm(tmId: string): string[] {
  const file = path.join(DATA_DIR, "match-ratings", "by-tm.json");
  try {
    const mtime = fs.statSync(file).mtimeMs;
    if (!byTmCache || byTmCache.mtime !== mtime) {
      byTmCache = { mtime, map: JSON.parse(fs.readFileSync(file, "utf-8")) };
    }
    return byTmCache.map[tmId] ?? [];
  } catch {
    return [];
  }
}

const shiftDay = (iso: string, days: number) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/**
 * Junta a nota/posição SofaScore (data/match-ratings/{ss}.json) a cada jogo do TM pela data (±1 dia)
 * E pela competição: um jogo de Série C do SofaScore só entra num jogo de Série C do TM — sem isso,
 * uma âncora tm errada (homônimo) colava a nota de um atleta no jogo de outro.
 */
function withMatchRatings(log: MatchLogFile): MatchLogFile {
  const byDate = new Map<string, SofascoreGame>();
  for (const ss of sofascoreIdsForTm(log.tm_id)) {
    try {
      const blob = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "match-ratings", `${ss}.json`), "utf-8")) as {
        games?: SofascoreGame[];
      };
      for (const game of blob.games ?? []) if (game.d) byDate.set(game.d, game);
    } catch {
      /* sem arquivo SofaScore para este id */
    }
  }
  if (!byDate.size) return log;
  const used = new Set<string>();
  const games = log.games.map((game) => {
    if (game.st !== "played") return game;
    const fits = (d: string) => {
      const hit = byDate.get(d);
      if (!hit || used.has(d)) return false;
      const comps = hit.lg ? SS_LEAGUE_TM_COMPS[hit.lg] : undefined;
      return Boolean(comps && game.cid && comps.has(game.cid));
    };
    const key = [game.d, shiftDay(game.d, -1), shiftDay(game.d, 1)].find(fits);
    if (!key) return game;
    used.add(key);
    return { ...game, ss: sofascoreRole(byDate.get(key)!) };
  });
  return { ...log, games };
}
