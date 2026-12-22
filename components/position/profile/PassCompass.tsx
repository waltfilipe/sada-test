"use client";

import { useId } from "react";
import { isProgressive, type ActionTuple } from "@/lib/actionMap";
import {
  isZonePass,
  sumZones,
  TONE_LABELS,
  toneOf,
  ZONE_COLS,
  ZONE_COUNT,
  ZONE_MIN_PASSES,
  ZONE_ROWS,
  ZONE_STAT_ROWS,
  zoneLabel,
  zoneOf,
  zoneStats,
  type ZoneAgg,
  type ZoneRef,
} from "@/lib/passZones";

const W = 105;
const H = 68;
const CW = W / ZONE_COLS;
const RH = H / ZONE_ROWS;
const px = (x: number) => (x * W) / 100;
const py = (y: number) => ((100 - y) * H) / 100;

/** Tons da bússola: quanto mais escuro, mais acima da média da posição. */
export const COMPASS_TONES = ["#d3d0c6", "#9d9a90", "#56544e", "#1b1b1a"];
const AVG_TICK = "#aaa69b";
const INK = "#1b1b1a";
const FAIL = "#d64545";

export type CompassFilter = "all" | "ok" | "fail" | "prog" | "key" | "long";
export const COMPASS_FILTERS: { id: CompassFilter; label: string; needsOutcome?: boolean }[] = [
  { id: "all", label: "Todos" },
  { id: "ok", label: "Certos", needsOutcome: true },
  { id: "fail", label: "Errados", needsOutcome: true },
  { id: "prog", label: "Progressivos" },
  { id: "key", label: "Passes-chave" },
  { id: "long", label: "Bolas longas" },
];

function keepPass(a: ActionTuple, filter: CompassFilter): boolean {
  const ok = Boolean(a[5] & 1);
  if (filter === "ok") return ok;
  if (filter === "fail") return !ok;
  if (filter === "prog") return isProgressive(a[1], a[3]);
  if (filter === "key") return Boolean(a[5] & (2 | 8));
  if (filter === "long") return Boolean(a[5] & 4);
  return true;
}

function Compass({ cx, cy, r, zone, baseline }: { cx: number; cy: number; r: number; zone: ZoneAgg; baseline: ZoneAgg | null }) {
  const n = Math.max(zone.n, 1);
  const nb = Math.max(baseline?.n ?? 0, 1);
  return (
    <g pointerEvents="none">
      <circle cx={cx} cy={cy} r={r + 1.1} className="pc-ring" />
      {zone.s.map((c, s) => {
        const share = c / n;
        const base = baseline ? baseline.s[s] / nb : null;
        const a = (s * Math.PI) / 4;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        // raiz para pequenas parcelas aparecerem; 42% numa direção = haste cheia
        const len = Math.min(1, Math.sqrt(share / 0.42)) * r;
        const tone = base ? toneOf(share / Math.max(base, 1e-6)) : 1;
        const color = COMPASS_TONES[tone];
        return (
          <g key={s}>
            {c > 0 ? (
              <>
                <line x1={cx + 1.3 * ca} y1={cy + 1.3 * sa} x2={cx + len * ca} y2={cy + len * sa} stroke={color} strokeWidth={0.85} strokeLinecap="round" />
                <circle cx={cx + len * ca} cy={cy + len * sa} r={0.95} fill={color} />
              </>
            ) : null}
            {base != null ? (
              (() => {
                const lb = Math.min(1, Math.sqrt(base / 0.42)) * r;
                return (
                  <line
                    x1={cx + lb * ca + 1 * sa}
                    y1={cy + lb * sa - 1 * ca}
                    x2={cx + lb * ca - 1 * sa}
                    y2={cy + lb * sa + 1 * ca}
                    stroke={AVG_TICK}
                    strokeWidth={0.35}
                  />
                );
              })()
            ) : null}
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r={0.65} fill={INK} />
    </g>
  );
}

type PitchProps = {
  zones: ZoneAgg[];
  refZones: ZoneRef | null;
  actions?: ActionTuple[];
  selected: number | null;
  onSelect: (zone: number | null) => void;
  filter?: CompassFilter;
  label: string;
};

/** Campo claro com as 12 zonas, a bússola de cada uma e, com zona escolhida, os passes que saem dela. */
export function CompassPitch({ zones, refZones, actions, selected, onSelect, filter = "all", label }: PitchProps) {
  const uid = useId().replace(/:/g, "");
  const max = Math.max(1, ...zones.map((z) => z.n));
  const shown =
    selected != null && actions
      ? actions.filter((a) => isZonePass(a) && zoneOf(a[1], a[2]) === selected && keepPass(a, filter))
      : [];
  return (
    <svg className="pc-pitch" viewBox={`-1.5 -1.5 ${W + 3} ${H + 3}`} role="img" aria-label={label}>
      <defs>
        <marker id={`pc-ok-${uid}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0,0L10,5L0,10z" fill={INK} />
        </marker>
        <marker id={`pc-fail-${uid}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0,0L10,5L0,10z" fill={FAIL} />
        </marker>
      </defs>
      <rect x={0} y={0} width={W} height={H} rx={1.2} className="pc-turf" />
      {zones.map((z, i) => {
        const c = i % ZONE_COLS;
        const r = Math.floor(i / ZONE_COLS);
        const dim = selected != null && selected !== i;
        return (
          <g key={i} className="pc-zone" onClick={() => onSelect(selected === i ? null : i)}>
            <rect
              x={c * CW}
              y={r * RH}
              width={CW}
              height={RH}
              fill={`rgba(27, 27, 26, ${((z.n / max) * 0.09).toFixed(3)})`}
              opacity={dim ? 0.35 : 1}
            />
            <title>
              {zoneLabel(i)}: {z.n} passes{z.nv ? ` · ${Math.round((100 * z.ok) / z.nv)}% certos` : ""} — clique para ver só esta zona
            </title>
          </g>
        );
      })}
      <g className="pc-lines">
        <rect x={0} y={0} width={W} height={H} rx={1.2} />
        <line x1={W / 2} y1={0} x2={W / 2} y2={H} />
        <circle cx={W / 2} cy={H / 2} r={9.15} />
        <rect x={0} y={13.85} width={16.5} height={40.3} />
        <rect x={W - 16.5} y={13.85} width={16.5} height={40.3} />
        <rect x={0} y={24.85} width={5.5} height={18.3} />
        <rect x={W - 5.5} y={24.85} width={5.5} height={18.3} />
      </g>
      <g className="pc-grid">
        {[1, 3].map((k) => (
          <line key={`v${k}`} x1={k * CW} y1={0} x2={k * CW} y2={H} />
        ))}
        {[1, 2].map((k) => (
          <line key={`h${k}`} x1={0} y1={k * RH} x2={W} y2={k * RH} />
        ))}
      </g>
      {zones.map((z, i) => {
        const c = i % ZONE_COLS;
        const r = Math.floor(i / ZONE_COLS);
        return (
          <g key={`z${i}`} pointerEvents="none">
            <text x={c * CW + 1.4} y={r * RH + 3.4} className="pc-count">
              {z.n}
            </text>
            {selected == null && z.n >= ZONE_MIN_PASSES ? (
              <Compass cx={(c + 0.5) * CW} cy={(r + 0.5) * RH + 0.8} r={8.6} zone={z} baseline={refZones?.zones[i] ?? null} />
            ) : null}
          </g>
        );
      })}
      {selected != null ? (
        <>
          <rect
            x={(selected % ZONE_COLS) * CW}
            y={Math.floor(selected / ZONE_COLS) * RH}
            width={CW}
            height={RH}
            className="pc-selected"
            pointerEvents="none"
          />
          <g pointerEvents="none">
            {shown.map((a, i) => {
              const ok = Boolean(a[5] & 1);
              return (
                <line
                  key={i}
                  x1={px(a[1])}
                  y1={py(a[2])}
                  x2={px(a[3] as number)}
                  y2={py(a[4] as number)}
                  stroke={ok ? INK : FAIL}
                  strokeOpacity={ok ? 0.55 : 0.75}
                  strokeWidth={0.22}
                  strokeDasharray={ok ? undefined : "0.7 0.5"}
                  markerEnd={`url(#pc-${ok ? "ok" : "fail"}-${uid})`}
                />
              );
            })}
          </g>
        </>
      ) : null}
    </svg>
  );
}

export function CompassLegend() {
  return (
    <div className="pc-legend">
      {COMPASS_TONES.map((c, i) => (
        <span key={c}>
          <i style={{ background: c }} />
          {TONE_LABELS[i]}
        </span>
      ))}
      <span className="pc-legend-tick">
        <b aria-hidden="true" />
        média da posição
      </span>
    </div>
  );
}

function fmt(v: number | null, digits: number): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export type ZoneColumn = { name: string; zones: ZoneAgg[]; refZones: ZoneRef | null };

/**
 * Números da zona escolhida (ou do campo inteiro, sem zona) por atleta, com a média da posição
 * de cada um ao lado. Verde/vermelho só onde mais é melhor e a diferença passa de 10%.
 */
export function ZoneStatsTable({ columns, zone, famLabel }: { columns: ZoneColumn[]; zone: number | null; famLabel: string }) {
  const rows = columns.map((col) => {
    const total = col.zones.reduce((s, z) => s + z.n, 0);
    const z = zone == null ? sumZones(col.zones) : col.zones[zone];
    const refAll = col.refZones ? col.refZones.zones : null;
    const refTotal = refAll ? refAll.reduce((s, q) => s + q.n, 0) : 0;
    const rz = refAll ? (zone == null ? sumZones(refAll) : refAll[zone]) : null;
    return { col, z, stats: zoneStats(z, total), ref: rz ? zoneStats(rz, refTotal) : null };
  });
  const single = columns.length === 1;
  const visible = ZONE_STAT_ROWS.filter((r) => zone != null || r.key !== "share");
  return (
    <div className="pc-table-wrap">
      <table className="pc-table">
        <thead>
          <tr>
            <th>{zone == null ? "Campo inteiro" : zoneLabel(zone)}</th>
            {rows.map(({ col }) => (
              <th key={col.name}>{single ? "Atleta" : col.name}</th>
            ))}
            {single ? <th>Média</th> : null}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Passes</td>
            {rows.map(({ col, z }) => (
              <td key={col.name}>
                {z.n}
                {z.ast ? <small> · {z.ast} assist.</small> : null}
              </td>
            ))}
            {single ? <td>—</td> : null}
          </tr>
          {visible.map((row) => (
            <tr key={row.key}>
              <td>{row.label}</td>
              {rows.map(({ col, stats, ref }) => {
                const v = stats[row.key];
                const a = ref?.[row.key] ?? null;
                const diff = v != null && a != null ? v - a : null;
                const cls =
                  !row.better || diff == null || Math.abs(diff) < Math.abs(a ?? 0) * 0.1 + 1e-9 ? "" : diff > 0 ? "is-up" : "is-down";
                return (
                  <td key={col.name} className={cls} title={single || a == null ? undefined : `Média: ${fmt(a, row.digits)}${row.unit}`}>
                    {fmt(v, row.digits)}
                    {v == null ? "" : row.unit}
                  </td>
                );
              })}
              {single ? (
                <td className="pc-avg">
                  {fmt(rows[0].ref?.[row.key] ?? null, row.digits)}
                  {rows[0].ref?.[row.key] == null ? "" : row.unit}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pc-note">
        Média = {famLabel} da liga com 450+ min, mesmos passes {zone == null ? "do campo" : "da zona"}
        {single ? "" : " (cada atleta contra a própria liga; passe o mouse para ver)"}. Verde/vermelho onde mais é melhor e a diferença
        passa de 10%. Sem escanteios e saídas do meio; acerto só nos jogos com certo/errado.
      </p>
    </div>
  );
}

export { ZONE_COUNT };
