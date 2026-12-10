import "server-only";

import fs from "fs";
import path from "path";
import { CURRENT_SEASON } from "./seasons";
import { POSITION_FAMILIES } from "./positions";
import type { LeagueId } from "./leagues";
import type { PlayerSearchRow } from "./types";

/**
 * Leitura crua dos arquivos de dados para o Valor SADA v5. Não passa por
 * data.server (getPlayers injeta sada_value — usar aqui criaria um ciclo).
 * Gols/assistências vêm das famílias (players.json não traz).
 */
const DATA_DIR = path.join(process.cwd(), "data");
const cache = new Map<string, PlayerSearchRow[]>();

function dirOf(league: string, season?: string): string {
  const s = season ?? CURRENT_SEASON;
  return s === CURRENT_SEASON ? path.join(DATA_DIR, league) : path.join(DATA_DIR, league, "seasons", s);
}

function read<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
  } catch {
    return null;
  }
}

export function rawPlayers(league: LeagueId | string, season?: string): PlayerSearchRow[] {
  const key = `${league}:${season ?? CURRENT_SEASON}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const dir = dirOf(league, season);
  const players = read<{ players: PlayerSearchRow[] }>(path.join(dir, "players.json"))?.players ?? [];
  const extra = new Map<string, { goals: number; assists: number }>();
  for (const family of POSITION_FAMILIES) {
    const rows =
      read<{ players: { player_id: string; goals?: number; assists?: number }[] }>(
        path.join(dir, `family-${family.key}.json`),
      )?.players ?? [];
    for (const row of rows) extra.set(row.player_id, { goals: row.goals ?? 0, assists: row.assists ?? 0 });
  }
  const rows = players.map((p) => ({ ...p, goals: extra.get(p.player_id)?.goals ?? 0, assists: extra.get(p.player_id)?.assists ?? 0 }));
  cache.set(key, rows);
  return rows;
}

let standings: Record<string, Record<string, string[]>> | null = null;
export function rawStandings(league: string, season: string): string[] {
  standings ??= read(path.join(DATA_DIR, "cross-season", "standings.json")) ?? {};
  return standings[league]?.[season] ?? [];
}
