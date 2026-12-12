import "server-only";

import fs from "fs";
import path from "path";
import { hasActionMap, type ActionMapFile } from "./actionMap";

const ROOT = path.join(process.cwd(), "data", "action-maps");

type ActionMapIndex = { ss: Record<string, number>; ath: Record<string, string> };
const indexCache = new Map<string, ActionMapIndex | null>();

function loadIndex(dir: string): ActionMapIndex | null {
  if (!indexCache.has(dir)) {
    try {
      indexCache.set(dir, JSON.parse(fs.readFileSync(path.join(ROOT, dir, "index.json"), "utf-8")));
    } catch {
      indexCache.set(dir, null);
    }
  }
  return indexCache.get(dir) ?? null;
}

/**
 * Ações jogo a jogo do atleta na liga+temporada. Resolve pelo id SofaScore da linha e,
 * sem ele (ou sem mapa para ele), pela âncora do registro (`athlete_id` → ss no index).
 */
export function getActionMap(
  league: string,
  season: string,
  ss: string | null,
  athleteId: string | null,
): ActionMapFile | null {
  if (!hasActionMap(league, season)) return null;
  const dir = `${league}-${season}`;
  const index = loadIndex(dir);
  if (!index) return null;
  let id = ss && index.ss[ss] ? ss : null;
  if (!id && athleteId) id = index.ath[athleteId] ?? null;
  if (!id) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, dir, `${id}.json`), "utf-8")) as ActionMapFile;
  } catch {
    return null;
  }
}
