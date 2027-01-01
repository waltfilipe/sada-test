import fs from "node:fs";
import path from "node:path";
import type { AdvancedPremiumRow } from "@/lib/advancedStats";

type RawRow = AdvancedPremiumRow & { pid?: string; fam?: string; map_min?: number };

/**
 * Percentis que o build_premium_stats.py não grava, na mesma régua dele: mesma posição,
 * 450+ min (do mapa de ações), 8+ atletas de referência; toques só com 100+ pontos.
 */
const EXTRA_PCT: { key: string; minutes: "min" | "map_min"; ok?: (row: RawRow) => boolean }[] = [
  { key: "shot.n", minutes: "min" },
  { key: "shot.gx", minutes: "min", ok: (row) => num(row, "shot.n") != null && num(row, "shot.n")! >= 10 },
  { key: "prog.carry_share", minutes: "map_min" },
  { key: "recv.z14_pct", minutes: "map_min", ok: (row) => (num(row, "recv.n") ?? 0) >= 100 },
  { key: "recv.hs_pct", minutes: "map_min", ok: (row) => (num(row, "recv.n") ?? 0) >= 100 },
];
const REF_MINUTES = 450;

function num(row: RawRow, key: string): number | null {
  const [block, field] = key.split(".");
  const data = row[block];
  const value = data && typeof data === "object" ? (data as Record<string, unknown>)[field] : undefined;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function addExtraPercentiles(rows: RawRow[]): void {
  for (const { key, minutes, ok } of EXTRA_PCT) {
    const byFam = new Map<string, number[]>();
    for (const row of rows) {
      const value = num(row, key);
      if (value == null || !row.fam || (ok && !ok(row)) || (row[minutes] ?? 0) < REF_MINUTES) continue;
      (byFam.get(row.fam) ?? byFam.set(row.fam, []).get(row.fam)!).push(value);
    }
    for (const row of rows) {
      const value = num(row, key);
      const ref = row.fam ? byFam.get(row.fam) : undefined;
      if (value == null || !ref || ref.length < 8 || (ok && !ok(row)) || row.pct?.[key] != null) continue;
      const below = ref.filter((v) => v < value).length;
      const ties = ref.filter((v) => v === value).length;
      row.pct = { ...(row.pct ?? {}), [key]: Math.round(((below + 0.5 * ties) / ref.length) * 100) };
    }
  }
}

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
    const data = JSON.parse(fs.readFileSync(file, "utf-8")) as { p?: Record<string, RawRow> };
    addExtraPercentiles(Object.values(data.p ?? {}));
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
