import type { PeerLeague } from "@/lib/peerSite";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

/** Opção leve da busca do Comparar (outra liga ou outro site). */
export type CompareOption = {
  player_id: string;
  name: string;
  club: string;
  minutes: number;
  position: string;
};

/**
 * Id de atleta de outra liga no Comparar: `ext:<liga>|<player_id>`, com `<liga>` = id
 * local ou `peer:<id>` (outro site). Vai na URL como os ids da liga da página.
 */
const EXT_PREFIX = "ext:";

export function externalId(league: string, playerId: string): string {
  return `${EXT_PREFIX}${league}|${playerId}`;
}

export function parseExternalId(value: string | null | undefined): { league: string; id: string } | null {
  if (!value?.startsWith(EXT_PREFIX)) return null;
  const rest = value.slice(EXT_PREFIX.length);
  const cut = rest.indexOf("|");
  if (cut <= 0) return null;
  return { league: rest.slice(0, cut), id: rest.slice(cut + 1) };
}

let peerLeagues: Promise<{ site: string; leagues: PeerLeague[] }> | null = null;

export function loadPeerLeagues(): Promise<{ site: string; leagues: PeerLeague[] }> {
  peerLeagues ??= fetch("/api/similar-peer-leagues")
    .then((res) => (res.ok ? res.json() : { site: "", leagues: [] }))
    .then((data: { site?: string; leagues?: PeerLeague[] }) => ({ site: data.site ?? "", leagues: data.leagues ?? [] }))
    .catch(() => {
      peerLeagues = null;
      return { site: "", leagues: [] };
    });
  return peerLeagues;
}

const lists = new Map<string, Promise<CompareOption[]>>();

export function loadCompareList(family: PositionFamily, league: string): Promise<CompareOption[]> {
  const key = `${family}|${league}`;
  let hit = lists.get(key);
  if (!hit) {
    hit = fetch(`/api/compare-pool?${new URLSearchParams({ family, league })}`)
      .then((res) => (res.ok ? res.json() : { players: [] }))
      .then((data: { players?: CompareOption[] }) => data.players ?? [])
      .catch(() => {
        lists.delete(key);
        return [];
      });
    lists.set(key, hit);
  }
  return hit;
}

export async function loadCompareRow(
  family: PositionFamily,
  league: string,
  playerId: string,
): Promise<PlayerProfile | null> {
  try {
    const res = await fetch(`/api/compare-row?${new URLSearchParams({ family, league, id: playerId })}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { player?: PlayerProfile };
    return data.player ?? null;
  } catch {
    return null;
  }
}
