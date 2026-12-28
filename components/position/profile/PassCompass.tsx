"use client";

import { useId } from "react";
import { isProgressive, type ActionTuple } from "@/lib/actionMap";
import {
  isZonePass,
  QUADRANT_LABELS,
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

/** Tons dos setores (campo verde): do mais claro ao mais quente = da parcela abaixo à bem acima da média. */
export const COMPASS_TONES = ["#a8c7b1", "#f4f1e6", "#ffd166", "#ff8c42"];
const AVG_TICK = "rgba(255, 255, 255, 0.95)";
const INK = "#0f1f15";
const FAIL = "#ff6b6b";
const ARROW_OK = "#ffffff";

/** O que o polar de cada zona conta: todos os passes ou só os progressivos. */
export type CompassMode = "all" | "prog";
export const COMPASS_MODES: { id: CompassMode; label: string }[] = [
  { id: "all", label: "Passes" },
  { id: "prog", label: "Progressivos" },
];
/** Zona com menos passes progressivos que isso não desenha o polar no modo "Progressivos". */
const ZONE_MIN_PROG = 8;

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

/** Arco (setor de 90°) centrado em `mid` (radianos, tela: 0 = ataque, π/2 = baixo). */
function wedge(cx: number, cy: number, r: number, mid: number, gap = 0.06): string {
  const a0 = mid - Math.PI / 4 + gap;
  const a1 = mid + Math.PI / 4 - gap;
  const x0 = cx + r * Math.cos(a0);
  const y0 = cy + r * Math.sin(a0);
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy + r * Math.sin(a1);
  return `M${cx},${cy}L${x0.toFixed(2)},${y0.toFixed(2)}A${r},${r} 0 0 1 ${x1.toFixed(2)},${y1.toFixed(2)}Z`;
}

/** 70% numa direção = setor cheio; raiz para as parcelas pequenas aparecerem. */
const radiusOf = (share: number, r: number) => Math.min(1, Math.sqrt(share / 0.7)) * r;

/**
 * Polar de 4 setores (frente, direita, trás, esquerda do time): tamanho = parcela dos passes da
 * zona que vão para aquele lado; cor = parcela do atleta ÷ parcela da média da posição; arco
 * tracejado = média da posição.
 */
function Polar({ cx, cy, r, zone, baseline, mode }: { cx: number; cy: number; r: number; zone: ZoneAgg; baseline: ZoneAgg | null; mode: CompassMode }) {
  const counts = mode === "prog" ? zone.qp : zone.q;
  const base = baseline ? (mode === "prog" ? baseline.qp : baseline.q) : null;
  const n = Math.max(counts.reduce((a, b) => a + b, 0), 1);
  const nb = base ? Math.max(base.reduce((a, b) => a + b, 0), 1) : 1;
  return (
    <g pointerEvents="none">
      <circle cx={cx} cy={cy} r={r} className="pc-disc" />
      <line x1={cx - r} y1={cy} x2={cx + r} y2={cy} className="pc-axis" />
      <line x1={cx} y1={cy - r} x2={cx} y2={cy + r} className="pc-axis" />
      {counts.map((c, q) => {
        const share = c / n;
        const mid = (q * Math.PI) / 2;
        const bShare = base ? base[q] / nb : null;
        const tone = bShare != null ? toneOf(share / Math.max(bShare, 1e-6)) : 1;
        return (
          <g key={q}>
            {c > 0 ? <path d={wedge(cx, cy, radiusOf(share, r), mid)} fill={COMPASS_TONES[tone]} className="pc-wedge" /> : null}
            {bShare != null && bShare > 0 ? (
              <path
                d={(() => {
                  const rb = radiusOf(bShare, r);
                  const a0 = mid - Math.PI / 4 + 0.06;
                  const a1 = mid + Math.PI / 4 - 0.06;
                  return `M${(cx + rb * Math.cos(a0)).toFixed(2)},${(cy + rb * Math.sin(a0)).toFixed(2)}A${rb},${rb} 0 0 1 ${(cx + rb * Math.cos(a1)).toFixed(2)},${(cy + rb * Math.sin(a1)).toFixed(2)}`;
                })()}
                stroke={AVG_TICK}
                className="pc-avg-arc"
              />
            ) : null}
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r={0.55} fill="#ffffff" />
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
  mode?: CompassMode;
  label: string;
};

/** Campo claro com as 12 zonas, a bússola de cada uma e, com zona escolhida, os passes que saem dela. */
export function CompassPitch({ zones, refZones, actions, selected, onSelect, filter = "all", mode = "all", label }: PitchProps) {
  const uid = useId().replace(/:/g, "");
  const countOf = (z: ZoneAgg) => (mode === "prog" ? z.prog : z.n);
  const max = Math.max(1, ...zones.map(countOf));
  const shown =
    selected != null && actions
      ? actions.filter((a) => isZonePass(a) && zoneOf(a[1], a[2]) === selected && keepPass(a, filter))
      : [];
  return (
    <svg className="pc-pitch" viewBox={`-1.5 -1.5 ${W + 3} ${H + 3}`} role="img" aria-label={label}>
      <defs>
        <marker id={`pc-ok-${uid}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0,0L10,5L0,10z" fill={ARROW_OK} />
        </marker>
        <marker id={`pc-fail-${uid}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0,0L10,5L0,10z" fill={FAIL} />
        </marker>
      </defs>
      <defs>
        <pattern id={`pc-stripes-${uid}`} width={W / 10} height={H} patternUnits="userSpaceOnUse">
          <rect width={W / 20} height={H} className="pc-stripe-a" />
          <rect x={W / 20} width={W / 20} height={H} className="pc-stripe-b" />
        </pattern>
      </defs>
      <rect x={0} y={0} width={W} height={H} rx={1.2} fill={`url(#pc-stripes-${uid})`} className="pc-turf" />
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
              fill={`rgba(6, 30, 16, ${((countOf(z) / max) * 0.22).toFixed(3)})`}
              opacity={dim ? 0.35 : 1}
            />
            <title>
              {zoneLabel(i)}: {z.n} passes{z.nv ? ` · ${Math.round((100 * z.ok) / z.nv)}% certos` : ""} · {z.prog} progressivos
              {z.n ? `\n${QUADRANT_LABELS.map((l, q) => `${l}: ${Math.round((100 * (mode === "prog" ? z.qp[q] : z.q[q])) / Math.max(1, countOf(z)))}%`).join(" · ")}` : ""}
              {" — clique para ver só esta zona"}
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
              {countOf(z)}
            </text>
            {selected == null && z.n >= ZONE_MIN_PASSES && (mode === "all" || z.prog >= ZONE_MIN_PROG) ? (
              <Polar cx={(c + 0.5) * CW} cy={(r + 0.5) * RH + 0.8} r={8.8} zone={z} baseline={refZones?.zones[i] ?? null} mode={mode} />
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
                  stroke={ok ? ARROW_OK : FAIL}
                  strokeOpacity={ok ? 0.75 : 0.85}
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

export function CompassModeToggle({ mode, onChange }: { mode: CompassMode; onChange: (mode: CompassMode) => void }) {
  return (
    <span className="pc-mode" role="group" aria-label="O que o polar de cada zona conta">
      {COMPASS_MODES.map((m) => (
        <button key={m.id} type="button" className={mode === m.id ? "is-on" : ""} aria-pressed={mode === m.id} onClick={() => onChange(m.id)}>
          {m.label}
        </button>
      ))}
    </span>
  );
}

export function CompassLegend() {
  return (
    <div className="pc-legend">
      <span className="pc-legend-dirs">Setores: frente (→), direita (↓), trás (←) e esquerda (↑) do time · tamanho = parcela dos passes da zona</span>
      {COMPASS_TONES.map((c, i) => (
        <span key={c}>
          <i style={{ background: c }} />
          {TONE_LABELS[i]}
        </span>
      ))}
      <span className="pc-legend-tick">
        <b aria-hidden="true" />
        arco tracejado = média da posição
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
