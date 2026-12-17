import { compactHeatmap, getFamilyPlayers } from "@/lib/data.server";
import { isLeagueId, leaguePath, type LeagueId } from "@/lib/leagues";
import { exportLeagues, peerJson } from "@/lib/peerPool.server";
import {
  isPeerToken,
  localLeagueOptions,
  PEER_NAME,
  PEER_ORIGIN,
  PEER_PREFIX,
  peerLeagueId,
} from "@/lib/peerSite";
import { CURRENT_SEASON, withSeasonQuery } from "@/lib/seasons";
import type { CompareOption } from "@/lib/compareSources";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

/**
 * Comparar com atletas de outra liga deste site ou do outro site SADA.
 *
 * Cada linha mantém os próprios percentis (contra a posição na liga dela) — a
 * mesma régua dos similares entre ligas. Os ranks de perfil são recalculados
 * contra o pool da liga dela e `pool_size` diz o tamanho desse pool, porque o
 * Comparar só tem o elenco da liga da página.
 */


function absolute(origin: string, value: string | null | undefined): string | null | undefined {
  return value && value.startsWith("/") ? `${origin}${value}` : value;
}

function familyRows(family: PositionFamily, league: string): PlayerProfile[] {
  if (!isLeagueId(league)) return [];
  try {
    return getFamilyPlayers(family, league as LeagueId);
  } catch {
    return [];
  }
}

function toOption(row: PlayerProfile): CompareOption {
  return {
    player_id: row.player_id,
    name: row.name,
    club: row.display_club ?? row.club,
    minutes: row.minutes,
    position: row.position,
  };
}

/** Linha completa de uma liga deste site, pronta para outra página (ranks + pool + ficha). */
function localRow(
  family: PositionFamily,
  league: string,
  playerId: string,
  origin: string | null,
  leagueName: string,
): PlayerProfile | null {
  const pool = familyRows(family, league);
  const row = pool.find((item) => item.player_id === playerId);
  if (!row) return null;
  const out: PlayerProfile = { ...row, ranks: { ...row.ranks } };
  out.heatmap = compactHeatmap(row.heatmap);
  const ratings = (row.cluster?.ratings ?? {}) as Record<string, number>;
  for (const [slug, value] of Object.entries(ratings)) {
    if (value == null) continue;
    out.ranks[slug] =
      1 +
      pool.filter((other) => {
        const v = (other.cluster?.ratings as Record<string, number> | undefined)?.[slug];
        return v != null && v > value;
      }).length;
  }
  out.pool_size = pool.length;
  out.competition = row.competition ?? leagueName;
  out.ext_league = league;
  out.ext_league_name = leagueName;
  out.ext_site = null;
  const path = leaguePath(
    league as LeagueId,
    withSeasonQuery(`/posicao/${row.position_family}?atleta=${encodeURIComponent(row.player_id)}`, CURRENT_SEASON),
  );
  out.ext_url = origin ? `${origin}${path}` : path;
  if (origin && out.transfermarkt) {
    out.transfermarkt = { ...out.transfermarkt, photo: absolute(origin, out.transfermarkt.photo) ?? null };
  }
  return out;
}

// ---- Exportado para o outro site --------------------------------------------

export function exportCompareList(family: PositionFamily, league: string): CompareOption[] | null {
  if (!exportLeagues().some((l) => l.id === league)) return null;
  return familyRows(family, league).map(toOption);
}

export function exportCompareRow(
  family: PositionFamily,
  league: string,
  playerId: string,
  origin: string,
): PlayerProfile | null {
  const info = exportLeagues().find((l) => l.id === league);
  if (!info) return null;
  return localRow(family, league, playerId, origin, info.name);
}

// ---- Lado da página ---------------------------------------------------------

export async function compareList(family: PositionFamily, league: string): Promise<CompareOption[]> {
  if (isPeerToken(league)) {
    const qs = new URLSearchParams({ family, league: peerLeagueId(league) });
    const data = await peerJson<{ players?: CompareOption[] }>(`/api/compare-export?${qs}`);
    return data?.players ?? [];
  }
  return familyRows(family, league).map(toOption);
}

export async function compareRow(
  family: PositionFamily,
  league: string,
  playerId: string,
): Promise<PlayerProfile | null> {
  if (isPeerToken(league)) {
    const qs = new URLSearchParams({ family, league: peerLeagueId(league), id: playerId });
    const data = await peerJson<{ player?: PlayerProfile }>(`/api/compare-export?${qs}`);
    const row = data?.player;
    if (!row) return null;
    // Registros de atleta independentes entre os sites.
    if (row.athlete_id) row.athlete_id = `${PEER_PREFIX}${row.athlete_id}`;
    if (row.person_key) row.person_key = `${PEER_PREFIX}${row.person_key}`;
    row.ext_league = league;
    row.ext_site = PEER_NAME;
    row.ext_url = row.ext_url && row.ext_url.startsWith("/") ? `${PEER_ORIGIN}${row.ext_url}` : row.ext_url;
    return row;
  }
  const name = localLeagueOptions().find((l) => l.id === league)?.name ?? league;
  return localRow(family, league, playerId, null, name);
}
