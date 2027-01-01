import fs from "node:fs";
import path from "node:path";
import type { AdvancedPremiumRow } from "@/lib/advancedStats";

const cache = new Map<string, { mtime: number; byPid: Map<string, AdvancedPremiumRow>; bySs: Map<string, AdvancedPremiumRow> }>();

/** Linha de coordenadas do atleta (data/premium-stats/{liga}-{ano}.json), por player_id ou id SofaScore. */
export function getAdvancedRow(league: string, season: string, playerId: string, ssId?: string | null): AdvancedPremiumRow | null {
  const file = path.join(process.cwd(), "data", "premium-stats", `${league}-${season}.json`);
  let mtime: number;
  try {
    mtime = fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
  const key = `${league}-${season}`;
  let entry = cache.get(key);
  if (!entry || entry.mtime !== mtime) {
    const data = JSON.parse(fs.readFileSync(file, "utf-8")) as { p?: Record<string, AdvancedPremiumRow & { pid?: string }> };
    const byPid = new Map<string, AdvancedPremiumRow>();
    const bySs = new Map<string, AdvancedPremiumRow>();
    for (const [ss, row] of Object.entries(data.p ?? {})) {
      bySs.set(ss, row);
      if (row.pid) byPid.set(String(row.pid), row);
    }
    entry = { mtime, byPid, bySs };
    cache.set(key, entry);
  }
  return entry.byPid.get(playerId) ?? (ssId ? entry.bySs.get(String(ssId)) : undefined) ?? null;
}
