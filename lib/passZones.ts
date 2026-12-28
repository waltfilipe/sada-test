/**
 * Bússola de passes: os passes do mapa de ações agrupados nas 12 zonas do campo (4 faixas no
 * comprimento × 3 na largura), em 8 direções e em 4 quadrantes (todos e só os progressivos), comparados com a média da posição na liga
 * (`data/action-maps/{liga}-{ano}/zones.json`, scripts/build_pass_zones.py — mesmas regras).
 */
import { isCornerKick, isKickoff, isProgressive, type ActionMapGame, type ActionTuple } from "./actionMap";

export type ZoneAgg = {
  n: number;
  /** passes por direção: 0 = para frente, 2 = para a direita do campo na tela (baixo), 4 = para trás, 6 = para o alto */
  s: number[];
  /** quadrantes de 90°: 0 = frente, 1 = direita do time (baixo na tela), 2 = trás, 3 = esquerda (alto) */
  q: number[];
  /** idem, só passes progressivos */
  qp: number[];
  nv: number;
  ok: number;
  nvn: number;
  okn: number;
  xp: number;
  xpn: number;
  xpv: number;
  prog: number;
  kp: number;
  ast: number;
  lng: number;
  cross: number;
  xkp: number;
  fwd: number;
  dist: number;
};

export type ZoneRef = { pool: number; zones: ZoneAgg[] };

export const ZONE_COLS = 4;
export const ZONE_ROWS = 3;
export const ZONE_COUNT = ZONE_COLS * ZONE_ROWS;
/** Zona com menos passes que isso mostra só o número (sem bússola). */
export const ZONE_MIN_PASSES = 20;

const COL_LABEL = ["Defesa", "Construção", "Meio ofensivo", "Último terço"];
const ROW_LABEL = ["pela esquerda", "por dentro", "pela direita"];

export function zoneLabel(z: number): string {
  return `${COL_LABEL[z % ZONE_COLS]} ${ROW_LABEL[Math.floor(z / ZONE_COLS)]}`;
}

export function emptyZone(): ZoneAgg {
  return { n: 0, s: [0, 0, 0, 0, 0, 0, 0, 0], q: [0, 0, 0, 0], qp: [0, 0, 0, 0], nv: 0, ok: 0, nvn: 0, okn: 0, xp: 0, xpn: 0, xpv: 0, prog: 0, kp: 0, ast: 0, lng: 0, cross: 0, xkp: 0, fwd: 0, dist: 0 };
}

export function isZonePass(a: ActionTuple): boolean {
  return (a[0] === "p" || a[0] === "c" || a[0] === "m") && a[3] != null && a[4] != null && !isCornerKick(a[1], a[2]) && !isKickoff(a[1], a[2]);
}

/** Zona da origem: linha 0 = alto da tela = lado esquerdo do time (y alto). */
export function zoneOf(x: number, y: number): number {
  const cx = Math.min(100, Math.max(0, x));
  const cy = Math.min(100, Math.max(0, y));
  const r = Math.min(2, Math.floor((100 - cy) / (100 / 3)));
  const c = Math.min(3, Math.floor(cx / 25));
  return r * ZONE_COLS + c;
}

/** Setor em ângulo de tela (0 = direção do ataque, sentido horário com y para baixo). */
export function sectorOf(x: number, y: number, ex: number, ey: number): number {
  const ang = Math.atan2((y - ey) * 0.68, (ex - x) * 1.05);
  const twoPi = Math.PI * 2;
  return Math.floor((((ang + Math.PI / 8) % twoPi) + twoPi) % twoPi / (Math.PI / 4)) % 8;
}

/** Quadrante de 90° (0 = frente, 1 = direita do time/baixo na tela, 2 = trás, 3 = esquerda/alto). */
export function quadrantOf(x: number, y: number, ex: number, ey: number): number {
  const ang = Math.atan2((y - ey) * 0.68, (ex - x) * 1.05);
  const twoPi = Math.PI * 2;
  return Math.floor((((ang + Math.PI / 4) % twoPi) + twoPi) % twoPi / (Math.PI / 2)) % 4;
}

export const QUADRANT_LABELS = ["Para frente", "Para a direita", "Para trás", "Para a esquerda"];

export function addPass(z: ZoneAgg, a: ActionTuple, v2: boolean): void {
  const [t, x, y, ex, ey, f] = a;
  if (ex == null || ey == null) return;
  z.n += 1;
  z.s[sectorOf(x, y, ex, ey)] += 1;
  const quad = quadrantOf(x, y, ex, ey);
  z.q[quad] += 1;
  const xp = a[6] ?? null;
  const xpv = a[7] ?? null;
  const xkp = a[8] ?? null;
  const ok = Boolean(f & 1);
  if (v2) {
    z.nv += 1;
    if (ok) z.ok += 1;
    if (t !== "c" && xp != null) {
      z.nvn += 1;
      if (ok) z.okn += 1;
      z.xp += xp;
      z.xpn += 1;
    }
    if (ok && xpv != null) z.xpv += xpv;
  }
  if (xkp != null) z.xkp += xkp;
  if (isProgressive(x, ex)) {
    z.prog += 1;
    z.qp[quad] += 1;
  }
  if (f & 2) z.kp += 1;
  if (f & 8) z.ast += 1;
  if (f & 4) z.lng += 1;
  if (t === "c") z.cross += 1;
  if (ex > x) z.fwd += 1;
  z.dist += Math.hypot((ex - x) * 1.05, (ey - y) * 0.68);
}

export function zonesFromGames(games: ActionMapGame[]): ZoneAgg[] {
  const zones = Array.from({ length: ZONE_COUNT }, emptyZone);
  for (const g of games) {
    const v2 = !g.no_outcome;
    for (const a of g.a) if (isZonePass(a)) addPass(zones[zoneOf(a[1], a[2])], a, v2);
  }
  return zones;
}

export function sumZones(zones: ZoneAgg[]): ZoneAgg {
  const out = emptyZone();
  for (const z of zones) {
    (Object.keys(out) as (keyof ZoneAgg)[]).forEach((k) => {
      const v = z[k];
      if (Array.isArray(v)) v.forEach((c, i) => ((out[k] as number[])[i] += c));
      else if (typeof v === "number") (out[k] as number) += v;
    });
  }
  return out;
}

/** 0 bem abaixo · 1 na média · 2 acima · 3 bem acima (parcela do atleta ÷ parcela da média). */
export function toneOf(ratio: number): 0 | 1 | 2 | 3 {
  return ratio < 0.8 ? 0 : ratio < 1.25 ? 1 : ratio < 1.6 ? 2 : 3;
}

export const TONE_LABELS = ["Bem abaixo da média", "Na média", "Acima da média", "Bem acima da média"];

export type ZoneStats = {
  share: number | null;
  acc: number | null;
  accn: number | null;
  xp: number | null;
  oe: number | null;
  xpvPerOk: number | null;
  xpv100: number | null;
  prog: number | null;
  fwd: number | null;
  dist: number | null;
  kp100: number | null;
  xkp100: number | null;
  lng: number | null;
  cross: number | null;
};

const ratio = (a: number, b: number, k = 100) => (b > 0 ? (k * a) / b : null);

export function zoneStats(z: ZoneAgg, total: number): ZoneStats {
  const accn = ratio(z.okn, z.nvn);
  const xp = ratio(z.xp, z.xpn);
  return {
    share: ratio(z.n, total),
    acc: ratio(z.ok, z.nv),
    accn,
    xp,
    oe: accn != null && xp != null ? accn - xp : null,
    xpvPerOk: z.ok > 0 ? z.xpv / z.ok : null,
    xpv100: ratio(z.xpv, z.n),
    prog: ratio(z.prog, z.n),
    fwd: ratio(z.fwd, z.n),
    dist: z.n > 0 ? z.dist / z.n : null,
    kp100: ratio(z.kp, z.n),
    xkp100: ratio(z.xkp, z.n),
    lng: ratio(z.lng, z.n),
    cross: ratio(z.cross, z.n),
  };
}

export type ZoneStatRow = { key: keyof ZoneStats; label: string; digits: number; unit: string; better?: "up" | "down" };

export const ZONE_STAT_ROWS: ZoneStatRow[] = [
  { key: "share", label: "Parcela dos passes do atleta", digits: 1, unit: "%" },
  { key: "acc", label: "Acerto", digits: 1, unit: "%", better: "up" },
  { key: "accn", label: "Acerto sem cruzamentos", digits: 1, unit: "%", better: "up" },
  { key: "xp", label: "Esperado (xPass)", digits: 1, unit: "%" },
  { key: "oe", label: "Acima do esperado", digits: 1, unit: " p.p.", better: "up" },
  { key: "xpvPerOk", label: "xPV por passe certo", digits: 3, unit: "", better: "up" },
  { key: "xpv100", label: "xPV a cada 100 passes", digits: 1, unit: "", better: "up" },
  { key: "prog", label: "Progressivos", digits: 1, unit: "%", better: "up" },
  { key: "fwd", label: "Para frente", digits: 1, unit: "%" },
  { key: "dist", label: "Distância média", digits: 1, unit: " m" },
  { key: "kp100", label: "Passes-chave a cada 100", digits: 1, unit: "", better: "up" },
  { key: "xkp100", label: "xKP a cada 100", digits: 1, unit: "", better: "up" },
  { key: "lng", label: "Bolas longas", digits: 1, unit: "%" },
  { key: "cross", label: "Cruzamentos", digits: 1, unit: "%" },
];
