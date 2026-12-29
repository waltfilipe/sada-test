import fs from "node:fs";
import path from "node:path";
import { hasRoleFit, type RoleFit } from "./roleFit";

const ROOT = path.join(process.cwd(), "data", "role-fit");
const cache = new Map<string, Record<string, RoleFit> | null>();

export function getRoleFit(league: string, season: string, playerId: string): RoleFit | null {
  if (!hasRoleFit(league, season)) return null;
  const key = `${league}-${season}`;
  if (!cache.has(key)) {
    try {
      cache.set(key, JSON.parse(fs.readFileSync(path.join(ROOT, `${key}.json`), "utf-8")).p);
    } catch {
      cache.set(key, null);
    }
  }
  return cache.get(key)?.[playerId] ?? null;
}
