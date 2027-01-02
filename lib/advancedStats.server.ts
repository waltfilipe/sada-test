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
  // xG por placar: 270+ min em campo naquele placar
  { key: "ctx.npxg90_l", minutes: "min", ok: (row) => (num(row, "ctx.min_l") ?? 0) >= 270 },
  { key: "ctx.npxg90_d", minutes: "min", ok: (row) => (num(row, "ctx.min_d") ?? 0) >= 270 },
  { key: "ctx.npxg90_w", minutes: "min", ok: (row) => (num(row, "ctx.min_w") ?? 0) >= 270 },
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

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
  } catch {
    return null;
  }
}

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const per90 = (v: number | null, min: number | null) => (v != null && min ? (v / min) * 90 : null);

/**
 * Junta na linha os números do mapa de ações (bloco `map`: conduções, dribles, defesa) e das
 * finalizações (bloco `sh`), com os percentis que esses arquivos já trazem (família do xPass, 450+ min).
 */
function attachMapAndShots(row: RawRow, ins: Record<string, unknown> | null | undefined, shot: Record<string, unknown> | undefined): void {
  const pct: Record<string, number> = { ...(row.pct ?? {}) };
  if (ins) {
    const { clusters: _c, pct: insPct, def_n: _d, ...rest } = ins as Record<string, unknown>;
    row.map = rest;
    for (const [k, v] of Object.entries((insPct as Record<string, number>) ?? {})) if (n(v) != null) pct[`map.${k}`] = v;
  }
  if (shot) {
    const min = n(shot.min);
    const shots = n(shot.n);
    const xg = n(shot.npxg) ?? n(shot.xg);
    row.sh = {
      shots_p90: per90(shots, min),
      xg_p90: per90(xg, min),
      xg_shot: xg != null && shots ? xg / shots : null,
      ot_pct: shots ? ((n(shot.ot) ?? 0) / shots) * 100 : null,
      xg00_p90: per90(n(shot.xg00), n(shot.min00)),
      gxg: xg != null ? (n(shot.g) ?? 0) - (n(shot.gp) ?? 0) - xg : null,
      dec_p90: per90(n(shot.dec), min),
      pts: n(shot.pts),
    };
    for (const [k, v] of Object.entries((shot.pct as Record<string, number>) ?? {})) if (n(v) != null) pct[`sh.${k}`] = v;
  }
  row.pct = pct;
}

const shotsCache = new Map<string, Record<string, { c?: Record<string, unknown> }>>();
function shotsFor(key: string, file: string): Record<string, { c?: Record<string, unknown> }> {
  let hit = shotsCache.get(key);
  if (!hit) {
    hit = readJson<{ p?: Record<string, { c?: Record<string, unknown> }> }>(file)?.p ?? {};
    shotsCache.set(key, hit);
  }
  return hit;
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
      (row as RawRow & { ss?: string }).ss = ss;
      bySs.set(ss, row);
      if (row.pid) byPid.set(String(row.pid), row);
    }
    entry = { mtime, byPid, bySs };
    cache.set(key, entry);
  }
  const row = (entry.byPid.get(playerId) ?? (ssId ? entry.bySs.get(String(ssId)) : undefined) ?? null) as
    | (RawRow & { ss?: string; _att?: boolean })
    | null;
  if (row && !row._att && row.ss) {
    // mapa de ações e finalizações só do atleta pedido (ler os ~750 arquivos de uma vez pesa no servidor)
    const maps = path.join(process.cwd(), "data", "action-maps", key);
    const shots = shotsFor(key, path.join(maps, "shots.json"));
    attachMapAndShots(row, readJson<{ ins?: Record<string, unknown> }>(path.join(maps, `${row.ss}.json`))?.ins, shots[row.ss]?.c);
    row._att = true;
  }
  return row;
}
