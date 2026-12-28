import "server-only";

import fs from "fs";
import path from "path";
import type { BigBoardRank, PlayerProfile, PositionFamily } from "./types";

/**
 * Colocação do atleta no Big Board (nível na régua da Série A). O arquivo é
 * gerado pelo SADA-Elencos: `scripts/build_big_board.py`.
 */
type RankFile = {
  min_minutes: number;
  boards: Record<string, { n: number; fam: Record<string, number> }>;
  leagues: Record<
    string,
    {
      board: string;
      n: number;
      fam: Record<string, number>;
      /** player_id → [nível, board, liga, posição no board, posição na liga] */
      players: Record<string, [number, number, number, number, number]>;
    }
  >;
};

const FILE = path.join(process.cwd(), "data", "big-board", "ranks.json");
let cache: RankFile | null | undefined;

function ranks(): RankFile | null {
  if (cache === undefined) {
    cache = fs.existsSync(FILE) ? (JSON.parse(fs.readFileSync(FILE, "utf-8")) as RankFile) : null;
  }
  return cache;
}

const BOARD_LABEL: Record<string, string> = { "serie-a": "Série A", "serie-b": "Série B", "serie-c": "Série C" };

function rankOf(league: string, family: PositionFamily, playerId: string): BigBoardRank | null {
  const file = ranks();
  const entry = file?.leagues[league];
  const row = entry?.players[playerId];
  if (!file || !entry || !row) return null;
  const board = file.boards[entry.board];
  return {
    level: row[0],
    board: BOARD_LABEL[entry.board] ?? entry.board,
    overall: [row[1], board.n],
    league: [row[2], entry.n],
    position: [row[3], board.fam[family] ?? 0],
    position_league: [row[4], entry.fam[family] ?? 0],
  };
}

/** Colocação na ficha desligada enquanto o cálculo é ajustado; `true` mostra de novo. */
export const SHOW_BIG_BOARD: boolean = false;

/** Só a temporada atual tem Big Board. */
export function withBigBoard<T extends PlayerProfile>(league: string, family: PositionFamily, players: T[]): T[] {
  if (!ranks()?.leagues[league]) return players;
  return players.map((player) => {
    const rank = rankOf(league, family, player.player_id);
    return rank ? { ...player, big_board: rank } : player;
  });
}
