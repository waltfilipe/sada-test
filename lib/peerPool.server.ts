import { gpsFeatureValues, positionFeatureValues } from "@/lib/crossLeagueSimilarity";
import { getFamilyPlayers } from "@/lib/data.server";
import { BRASILEIRAO_LEAGUES, isLeagueId, leaguePath, type LeagueId } from "@/lib/leagues";
import { PEER_ORIGIN, PEER_PREFIX, type PeerLeague } from "@/lib/peerSite";
import { parseSeasonParam, withSeasonQuery } from "@/lib/seasons";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

/** Ligas deste site que o outro pode consultar. */
export function exportLeagues(): PeerLeague[] {
  return BRASILEIRAO_LEAGUES.map((league) => ({ id: league.id, name: league.name, group: "Brasil" }));
}

/** Campos que o cálculo de similares e os cartões não usam (heatmap sozinho é ~60% da linha). */
const HEAVY_FIELDS = [
  "heatmap",
  "cross_season",
  "match_positions",
  "pass_value",
  "physical_run",
  "scatter",
  "tendencies",
  "discipline",
  "xprog",
  "ranks",
  "ratings",
  "profiles_available",
] as const;

/** Linha do pool exportado: sem campos pesados, com o caminho da ficha e o posicionamento pré-calculado. */
export type PeerPoolRow = PlayerProfile & {
  profile_path?: string;
  position_features?: { key: string; value: number }[];
  gps_features?: { key: string; value: number }[];
};

function absolute(origin: string, value: string | null | undefined): string | null | undefined {
  return value && value.startsWith("/") ? `${origin}${value}` : value;
}

export function exportSimilarPool(
  family: PositionFamily,
  league: string,
  season: string | null,
  origin: string,
): { league: string; season: string; players: PeerPoolRow[] } | null {
  if (!isLeagueId(league) || !exportLeagues().some((l) => l.id === league)) return null;
  const parsed = parseSeasonParam(season);
  let rows: PlayerProfile[] = [];
  // Temporada que este site não tem: pool vazio (parseSeasonParam cairia na corrente).
  if (!season || parsed === season) {
    try {
      rows = getFamilyPlayers(family, league as LeagueId, parsed);
    } catch {
      rows = [];
    }
  }
  const leagueName = exportLeagues().find((l) => l.id === league)?.name ?? league;
  const players = rows.map((row) => {
    const out = { ...row } as PeerPoolRow & Record<string, unknown>;
    const position = positionFeatureValues(row);
    const gps = gpsFeatureValues(row);
    for (const key of HEAVY_FIELDS) delete out[key];
    if (position.length) out.position_features = position;
    if (gps.length) out.gps_features = gps;
    if (row.cluster) {
      out.cluster = {
        archetype_label: row.cluster.archetype_label,
        hybrid_badge: (row.cluster as { hybrid_badge?: string | null }).hybrid_badge ?? null,
      } as PlayerProfile["cluster"];
    }
    if (row.transfermarkt) out.transfermarkt = { ...row.transfermarkt, photo: absolute(origin, row.transfermarkt.photo) ?? null };
    out.competition = row.competition ?? leagueName;
    out.profile_path = leaguePath(
      league as LeagueId,
      withSeasonQuery(`/posicao/${row.position_family}?atleta=${encodeURIComponent(row.player_id)}`, parsed),
    );
    return out as PeerPoolRow;
  });
  return { league, season: season ?? parsed, players };
}

// ---- Lado que consulta ------------------------------------------------------

const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; data: unknown }>();

export async function peerJson<T>(path: string): Promise<T | null> {
  if (!PEER_ORIGIN) return null;
  const key = path;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data as T;
  const headers: Record<string, string> = {};
  if (process.env.SADA_PEER_TOKEN) headers["x-sada-peer"] = process.env.SADA_PEER_TOKEN;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${PEER_ORIGIN}${path}`, { headers, cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (!res.ok) {
        console.warn(`[peer] ${path}: HTTP ${res.status}`);
        return null;
      }
      const data = (await res.json()) as T;
      cache.set(key, { at: Date.now(), data });
      return data;
    } catch (error) {
      console.warn(`[peer] ${path}: ${(error as Error).message}`);
    }
  }
  return null;
}

export async function fetchPeerLeagues(): Promise<PeerLeague[]> {
  const data = await peerJson<{ leagues?: PeerLeague[] }>("/api/similar-pool?list=1");
  return data?.leagues ?? [];
}

/**
 * Pool do outro site, pronto para entrar no ranking: ids de atleta/pessoa com prefixo
 * (os registros dos dois sites são independentes) e a URL absoluta da ficha.
 */
export async function fetchPeerPool(
  family: PositionFamily,
  league: string,
  season: string,
): Promise<{ row: PlayerProfile; url: string | null }[]> {
  const qs = new URLSearchParams({ family, league, season });
  const data = await peerJson<{ players?: PeerPoolRow[] }>(`/api/similar-pool?${qs}`);
  return (data?.players ?? []).map((raw) => {
    const row = { ...raw } as PeerPoolRow;
    if (row.athlete_id) row.athlete_id = `${PEER_PREFIX}${row.athlete_id}`;
    if (row.person_key) row.person_key = `${PEER_PREFIX}${row.person_key}`;
    return { row, url: row.profile_path ? `${PEER_ORIGIN}${row.profile_path}` : null };
  });
}
