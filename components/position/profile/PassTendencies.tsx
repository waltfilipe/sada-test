"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLoading } from "@/components/LoadingProvider";
import { Tooltip } from "@/components/ui/Tooltip";
import { flattenAspects } from "@/lib/aspectLookup";
import { crossingReading, formatPer90 } from "@/lib/crossingTendency";
import { centeredTendencyPosition } from "@/lib/tendencyScale";
import type { AspectItem, PassValue, PlayerProfile, XProg } from "@/lib/types";
import { StatWindow } from "./ScoutStatsSections";

function parseDisplay(value?: string | null): number | null {
  if (!value) return null;
  const normalized = value.trim().replace("%", "").replace(/\s/g, "").replace(",", ".");
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function exactItem(player: PlayerProfile, label: string): number | null {
  const item = flattenAspects(player).find((row) => row.label === label);
  return parseDisplay(item?.display_value);
}

function exactSub(player: PlayerProfile, parent: string, label: string): number | null {
  const item = flattenAspects(player).find((row) => row.label === parent);
  const sub = item?.sub_metrics?.find((row) => row.label === label);
  return parseDisplay(sub?.display_value);
}

function storedShare(player: PlayerProfile, key: "pass_tendency"): AspectItem | null {
  return (player.aspects.perfil_construcao ?? []).find((item) => item.bar_key === key) ?? null;
}

function longPassShare(player: PlayerProfile): number | null {
  const stored = storedShare(player, "pass_tendency");
  if (stored?.share_pct != null) return stored.share_pct;
  const long = exactItem(player, "Passes Longos");
  const total = exactSub(player, "Distribuição", "Passes");
  if (long == null || total == null || total <= 0) return null;
  return (long / total) * 100;
}

function mean(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function formatPct(value: number): string {
  return `${Math.round(value)}%`;
}

type Direction = "up" | "down" | "neutral";

type TendencyRow = {
  key: string;
  icon: string;
  title: string;
  tip: string;
  unit: "pct" | "per90";
  value: number;
  average: number;
  scale: number;
  leftEnd: string;
  rightEnd: string;
};

function format(value: number, unit: "pct" | "per90"): string {
  return unit === "pct" ? formatPct(value) : formatPer90(value);
}

function direction(value: number, average: number, unit: "pct" | "per90"): Direction {
  const gap = value - average;
  if (Math.abs(gap) < (unit === "pct" ? 1.5 : 0.15)) return "neutral";
  return gap > 0 ? "up" : "down";
}

function deltaText(value: number, average: number, unit: "pct" | "per90"): string {
  const dir = direction(value, average, unit);
  if (dir === "neutral") return "Na média";
  const abs = Math.abs(value - average);
  const sign = dir === "up" ? "+" : "−";
  return unit === "pct" ? `${sign}${Math.round(abs)} p.p.` : `${sign}${formatPer90(abs)} /90`;
}

function markerInset(value: number): number {
  return Math.min(96, Math.max(4, value));
}

function TendencyCard({ row }: { row: TendencyRow }) {
  const dir = direction(row.value, row.average, row.unit);
  const pos = markerInset(centeredTendencyPosition(row.value, row.average, row.scale));
  const from = Math.min(pos, 50);
  const to = Math.max(pos, 50);
  return (
    <article className={`tend-card tend-${dir}`}>
      <header className="tend-card-head">
        <span className="tend-card-icon" aria-hidden="true">
          <i className={`fa-solid ${row.icon}`} />
        </span>
        <h4 className="tend-card-title">{row.title}</h4>
        <Tooltip content={row.tip}>
          <button type="button" className="tendency-info-btn" aria-label="Mais informações">
            <i className="fa-solid fa-circle-info" aria-hidden="true" />
          </button>
        </Tooltip>
        <span className={`tend-delta tend-delta-${dir}`}>
          {dir !== "neutral" ? (
            <i className={`fa-solid ${dir === "up" ? "fa-arrow-up" : "fa-arrow-down"}`} aria-hidden="true" />
          ) : null}
          {deltaText(row.value, row.average, row.unit)}
        </span>
      </header>

      <div className="tend-card-main">
        <strong className="tend-card-value tabular">{format(row.value, row.unit)}</strong>
        <span className="tend-card-avg">
          média da posição <b className="tabular">{format(row.average, row.unit)}</b>
        </span>
      </div>

      <div className="tend-track" aria-hidden="true">
        <span className="tend-track-rail" />
        <span className="tend-track-fill" style={{ left: `${from}%`, width: `${to - from}%` }} />
        <span className="tend-track-mid" />
        <span className="tend-track-dot" style={{ left: `${pos}%` }} />
      </div>
      <div className="tend-track-ends" aria-hidden="true">
        <span>{row.leftEnd}</span>
        <span>média</span>
        <span>{row.rightEnd}</span>
      </div>

    </article>
  );
}

function fmt1(value: number): string {
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function fmtSigned(value: number, digits = 1): string {
  const abs = Math.abs(value).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${value >= 0 ? "+" : "−"}${abs}`;
}

function xprogDirection(x: XProg): Direction {
  if (Math.abs(x.delta) < Math.max(0.25, x.sd * 0.35)) return "neutral";
  return x.delta > 0 ? "up" : "down";
}

const XPROG_VERDICT: Record<Direction, string> = {
  up: "acima do esperado",
  down: "abaixo do esperado",
  neutral: "dentro do esperado",
};

function XProgChart({ player, pool }: { player: PlayerProfile; pool: PlayerProfile[] }) {
  const me = player.xprog as XProg;
  const dir = xprogDirection(me);
  const dots = pool
    .filter((p) => p.player_id !== player.player_id && p.xprog && !p.xprog.low_sample)
    .map((p) => ({ x: (p.xprog as XProg).expected, y: (p.xprog as XProg).actual }));
  const values = [...dots.flatMap((d) => [d.x, d.y]), me.expected, me.actual];
  const lo = Math.max(0, Math.floor(Math.min(...values)));
  const hi = Math.ceil(Math.max(...values)) + 1;
  const W = 300;
  const L = 38;
  const T = 10;
  const R = 10;
  const B = 36;
  const pw = W - L - R;
  const ph = W - T - B;
  const sx = (v: number) => L + ((v - lo) / (hi - lo)) * pw;
  const sy = (v: number) => T + ph - ((v - lo) / (hi - lo)) * ph;
  const step = Math.max(1, Math.ceil((hi - lo) / 5));
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += step) ticks.push(t);

  return (
    <svg
      className={`xp-chart xp-${dir}`}
      viewBox={`0 0 ${W} ${W}`}
      role="img"
      aria-label={`Progressivos por 90 minutos: real ${fmt1(me.actual)} contra esperado ${fmt1(me.expected)}`}
    >
      <polygon className="xp-zone-up" points={`${sx(lo)},${sy(lo)} ${sx(lo)},${sy(hi)} ${sx(hi)},${sy(hi)}`} />
      <polygon className="xp-zone-down" points={`${sx(lo)},${sy(lo)} ${sx(hi)},${sy(lo)} ${sx(hi)},${sy(hi)}`} />
      {ticks.map((t) => (
        <g key={t}>
          <line className="xp-grid" x1={sx(t)} x2={sx(t)} y1={T} y2={T + ph} />
          <line className="xp-grid" x1={L} x2={L + pw} y1={sy(t)} y2={sy(t)} />
          <text className="xp-tick" x={sx(t)} y={T + ph + 13} textAnchor="middle">
            {t}
          </text>
          <text className="xp-tick" x={L - 6} y={sy(t) + 3} textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      <line className="xp-diagonal" x1={sx(lo)} y1={sy(lo)} x2={sx(hi)} y2={sy(hi)} />
      {dots.map((d, i) => (
        <circle key={i} className="xp-dot" cx={sx(d.x)} cy={sy(d.y)} r={2.6} />
      ))}
      <line className="xp-resid" x1={sx(me.expected)} y1={sy(me.expected)} x2={sx(me.expected)} y2={sy(me.actual)} />
      <circle className="xp-me-ring" cx={sx(me.expected)} cy={sy(me.actual)} r={9} />
      <circle className="xp-me" cx={sx(me.expected)} cy={sy(me.actual)} r={5.2} />
      <text className="xp-zone-label" x={L + 6} y={T + 13}>
        Acima do esperado
      </text>
      <text className="xp-zone-label" x={L + pw - 6} y={T + ph - 8} textAnchor="end">
        Abaixo do esperado
      </text>
      <text className="xp-axis" x={L + pw / 2} y={W - 4} textAnchor="middle">
        Progressivos/90 esperado
      </text>
      <text className="xp-axis" transform={`translate(11 ${T + ph / 2}) rotate(-90)`} textAnchor="middle">
        Progressivos/90 real
      </text>
    </svg>
  );
}

function accDirection(delta: number): Direction {
  if (Math.abs(delta) < 3) return "neutral";
  return delta > 0 ? "up" : "down";
}

function XProgMetric({
  label,
  tip,
  actual,
  expected,
  delta,
  dir,
  suffix,
  deltaUnit,
  expLabel = "esperado",
  band,
}: {
  label: string;
  tip: string;
  actual: string;
  expected: string;
  delta: string;
  dir: Direction;
  suffix: string;
  deltaUnit: string;
  expLabel?: string;
  band?: ReactNode;
}) {
  return (
    <div className={`xp-metric xp-${dir}`}>
      <div className="xp-metric-head">
        <span>{label}</span>
        <Tooltip content={tip}>
          <button type="button" className="tendency-info-btn" aria-label="Mais informações">
            <i className="fa-solid fa-circle-info" aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
      <div className="xp-metric-body">
        <strong className="tabular">
          {actual}
          <small>{suffix}</small>
        </strong>
        <span className="xp-metric-exp">
          {expLabel} <b className="tabular">{expected}</b>
          {suffix}
        </span>
      </div>
      <span className="xp-metric-delta">
        {dir !== "neutral" ? (
          <i className={`fa-solid ${dir === "up" ? "fa-arrow-up" : "fa-arrow-down"}`} aria-hidden="true" />
        ) : null}
        <b className="tabular">{delta}</b> {deltaUnit}
      </span>
      {band}
    </div>
  );
}

function XProgPanel({ player, pool }: { player: PlayerProfile; pool: PlayerProfile[] }) {
  const x = player.xprog;
  if (!x) return <p className="pass-tendencies-note">Sem dados de xProgressão para esta temporada.</p>;
  const dir = xprogDirection(x);
  const hasAcc = x.acc_actual != null && x.acc_expected != null && x.acc_delta != null;
  return (
    <div className={`xp-panel xp-${dir}`}>
      <div className="xp-metrics">
        <XProgMetric
          label="Passes progressivos"
          tip="Passes progressivos por 90 minutos, comparados ao esperado para o volume de passes, a precisão e o estilo do time do atleta."
          actual={fmt1(x.actual)}
          expected={fmt1(x.expected)}
          delta={fmtSigned(x.delta)}
          dir={dir}
          suffix=" /90"
          deltaUnit={XPROG_VERDICT[dir]}
        />
        {hasAcc ? (
          <XProgMetric
            label="Acerto nos progressivos"
            tip="Precisão nos passes progressivos comparada ao esperado dado o % de passe e o volume progressivo."
            actual={`${Math.round(x.acc_actual as number)}`}
            expected={`${Math.round(x.acc_expected as number)}`}
            delta={fmtSigned(x.acc_delta as number, 0)}
            dir={accDirection(x.acc_delta as number)}
            suffix="%"
            deltaUnit={`p.p. ${XPROG_VERDICT[accDirection(x.acc_delta as number)]}`}
          />
        ) : null}
      </div>

      <XProgChart player={player} pool={pool} />
      {x.low_sample ? <p className="xp-caption">Amostra curta (menos de 600 minutos).</p> : null}
    </div>
  );
}

function pctRank(values: number[], value: number): number {
  if (!values.length) return 50;
  const below = values.filter((v) => v < value).length;
  const equal = values.filter((v) => v === value).length;
  return Math.round(((below + equal / 2) / values.length) * 100);
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

const fmt3 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmt2 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Faixa de 80% do valor ajustado contra a média da posição, na escala do grupo. */
function BandBar({
  value,
  lo,
  hi,
  pos,
  scale,
  fmt,
  unit,
}: {
  value: number;
  lo: number;
  hi: number;
  pos: number | null;
  scale: [number, number];
  fmt: (v: number) => string;
  unit: string;
}) {
  const [a, b] = scale;
  const x = (v: number) => Math.max(0, Math.min(100, ((v - a) / ((b - a) || 1)) * 100));
  return (
    <div className="pv-band">
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
        <line className="pv-band-axis" x1="0" x2="100" y1="5" y2="5" />
        <rect className="pv-band-range" x={x(lo)} y="2" width={Math.max(0.8, x(hi) - x(lo))} height="6" rx="2" />
        {pos != null ? <line className="pv-band-pos" x1={x(pos)} x2={x(pos)} y1="0" y2="10" /> : null}
        <circle className="pv-band-dot" cx={x(value)} cy="5" r="2.2" />
      </svg>
      <span>
        faixa <b className="tabular">{fmt(lo)}</b> a <b className="tabular">{fmt(hi)}</b>
        {unit}
      </span>
    </div>
  );
}

/** Acima/abaixo só quando a faixa de 80% inteira fica de um lado da média da posição. */
function bandDirection(lo: number | undefined, hi: number | undefined, pos: number | null | undefined): Direction {
  if (lo == null || hi == null || pos == null) return "neutral";
  if (lo > pos) return "up";
  if (hi < pos) return "down";
  return "neutral";
}

const POS_VERDICT: Record<Direction, string> = {
  up: "acima da média da posição",
  down: "abaixo da média da posição",
  neutral: "na média da posição",
};

const XPASS_FAMILY_LABEL: Record<string, string> = {
  gk: "goleiros",
  cb: "zagueiros",
  fb: "laterais",
  mf: "meio-campistas",
  fw: "atacantes",
};


type PvItem = { id: string; name: string; team: string; v: PassValue; me: boolean };

type ScatterPreset = {
  key: string;
  label: string;
  x: (v: PassValue) => number | null;
  y: (v: PassValue) => number | null;
  xLabel: string;
  yLabel: string;
  fx: (n: number) => string;
  fy: (n: number) => string;
  quads: { tl: string; tr: string; bl: string; br: string };
};

const SCATTER_PRESETS: ScatterPreset[] = [
  {
    key: "risk",
    label: "Risco × valor",
    x: (v) => 100 - v.acc_exp,
    y: (v) => v.xpv_adj ?? v.xpv_pass,
    xLabel: "Risco do passe (dificuldade média, %)",
    yLabel: "Valor por passe certo (xPV)",
    fx: (n) => fmt1(n),
    fy: (n) => fmt3(n),
    quads: { tl: "Valor sem risco", tr: "Arrisca e agrega", bl: "Circulação segura", br: "Arrisca sem retorno" },
  },
  {
    key: "danger",
    label: "Perigo × precisão",
    x: (v) => v.danger_p90 ?? null,
    y: (v) => v.coe_adj ?? v.coe,
    xLabel: "Passes de perigo por 90",
    yLabel: "Acerto acima do esperado (p.p.)",
    fx: (n) => fmt2(n),
    fy: (n) => fmtSigned(n),
    quads: { tl: "Preciso, pouco perigo", tr: "Cria e acerta", bl: "Discreto", br: "Cria arriscando" },
  },
  {
    key: "tries",
    label: "Tentativas × acerto",
    x: (v) => v.danger_try_p90 ?? null,
    y: (v) => v.danger_acc_adj ?? v.danger_acc ?? null,
    xLabel: "Tentativas de perigo por 90",
    yLabel: "Acerto nas tentativas (%, ajustado)",
    fx: (n) => fmt2(n),
    fy: (n) => fmt1(n),
    quads: { tl: "Escolhe bem", tr: "Tenta muito e acerta", bl: "Pouca criação", br: "Tenta muito, erra muito" },
  },
];

function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Number(t.toFixed(6)));
  return out;
}

/** Dispersão da posição com três leituras, quadrantes pela mediana e rótulos dos extremos. */
function PassScatter({ items, preset }: { items: PvItem[]; preset: ScatterPreset }) {
  const [hover, setHover] = useState<string | null>(null);
  const pts = items
    .map((it) => ({ ...it, x: preset.x(it.v), y: preset.y(it.v) }))
    .filter((p): p is PvItem & { x: number; y: number } => p.x != null && p.y != null && Number.isFinite(p.x) && Number.isFinite(p.y));
  const me = pts.find((p) => p.me);
  if (pts.length < 8 || !me) return <p className="pass-tendencies-note">Amostra curta para esta leitura.</p>;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const padR = (lo: number, hi: number) => [lo - (hi - lo) * 0.06, hi + (hi - lo) * 0.06] as const;
  const [x0, x1] = padR(Math.min(...xs), Math.max(...xs));
  const [y0, y1] = padR(Math.min(...ys), Math.max(...ys));
  const W = 560, H = 400, L = 52, T = 16, R = 16, B = 44;
  const pw = W - L - R, ph = H - T - B;
  const sx = (v: number) => L + ((v - x0) / ((x1 - x0) || 1)) * pw;
  const sy = (v: number) => T + ph - ((v - y0) / ((y1 - y0) || 1)) * ph;
  const mx = median(xs.filter((_, i) => !pts[i].me)) ?? me.x;
  const my = median(ys.filter((_, i) => !pts[i].me)) ?? me.y;
  // rótulos: atleta + o mais distante da mediana em cada quadrante
  const zx = (p: { x: number }) => (p.x - mx) / ((x1 - x0) || 1);
  const zy = (p: { y: number }) => (p.y - my) / ((y1 - y0) || 1);
  const labeled = new Set<string>();
  for (const [sxn, syn] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const q = pts.filter((p) => !p.me && Math.sign(zx(p)) === sxn && Math.sign(zy(p)) === syn);
    q.sort((a, b) => Math.hypot(zx(b), zy(b)) - Math.hypot(zx(a), zy(a)));
    if (q[0]) labeled.add(q[0].id);
  }
  const hov = hover ? pts.find((p) => p.id === hover) : null;
  const xt = niceTicks(x0, x1);
  const yt = niceTicks(y0, y1);
  return (
    <div className="xr-scatter">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${preset.label}: ${me.name} contra a posição`}>
        <rect className="xr-q xr-q-tr" x={sx(mx)} y={T} width={L + pw - sx(mx)} height={sy(my) - T} />
        <rect className="xr-q xr-q-bl" x={L} y={sy(my)} width={sx(mx) - L} height={T + ph - sy(my)} />
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line className="xr-grid" x1={sx(t)} x2={sx(t)} y1={T} y2={T + ph} />
            <text className="xr-tick" x={sx(t)} y={T + ph + 14} textAnchor="middle">{preset.fx(t)}</text>
          </g>
        ))}
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line className="xr-grid" x1={L} x2={L + pw} y1={sy(t)} y2={sy(t)} />
            <text className="xr-tick" x={L - 6} y={sy(t) + 3} textAnchor="end">{preset.fy(t)}</text>
          </g>
        ))}
        <rect className="xr-frame" x={L} y={T} width={pw} height={ph} />
        <line className="xr-median" x1={sx(mx)} x2={sx(mx)} y1={T} y2={T + ph} />
        <line className="xr-median" x1={L} x2={L + pw} y1={sy(my)} y2={sy(my)} />
        <text className="xr-quad" x={L + 8} y={T + 14}>{preset.quads.tl}</text>
        <text className="xr-quad" x={L + pw - 8} y={T + 14} textAnchor="end">{preset.quads.tr}</text>
        <text className="xr-quad" x={L + 8} y={T + ph - 8}>{preset.quads.bl}</text>
        <text className="xr-quad" x={L + pw - 8} y={T + ph - 8} textAnchor="end">{preset.quads.br}</text>
        {pts.filter((p) => !p.me).map((p) => (
          <circle
            key={p.id}
            className={`xr-dot${hover === p.id ? " is-hover" : ""}`}
            cx={sx(p.x)}
            cy={sy(p.y)}
            r={hover === p.id ? 5 : 3.4}
            onMouseEnter={() => setHover(p.id)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        {pts.filter((p) => labeled.has(p.id)).map((p) => (
          <text key={`l${p.id}`} className="xr-peer-label" x={sx(p.x) + (zx(p) > 0 ? -7 : 7)} y={Math.min(T + ph - 22, Math.max(T + 30, sy(p.y) - 7))} textAnchor={zx(p) > 0 ? "end" : "start"}>
            {p.name}
          </text>
        ))}
        {preset.key === "risk" && me.v.xpv_lo != null && me.v.xpv_hi != null ? (
          <line className="xr-me-band" x1={sx(me.x)} x2={sx(me.x)} y1={sy(me.v.xpv_lo)} y2={sy(me.v.xpv_hi)} />
        ) : null}
        <circle className="xr-me-ring" cx={sx(me.x)} cy={sy(me.y)} r={11} />
        <circle className="xr-me" cx={sx(me.x)} cy={sy(me.y)} r={6} />
        <text className="xr-me-label" x={sx(me.x) + (sx(me.x) > L + pw * 0.7 ? -14 : 14)} y={sy(me.y) + 4} textAnchor={sx(me.x) > L + pw * 0.7 ? "end" : "start"}>
          {me.name}
        </text>
        <text className="xr-axis" x={L + pw / 2} y={H - 6} textAnchor="middle">{preset.xLabel} →</text>
        <text className="xr-axis" transform={`translate(13 ${T + ph / 2}) rotate(-90)`} textAnchor="middle">{preset.yLabel} →</text>
      </svg>
      {hov ? (
        <div className="xr-hover" style={{ left: `${(sx(hov.x) / W) * 100}%`, top: `${(sy(hov.y) / H) * 100}%` }}>
          <b>{hov.name}</b>
          <span>{hov.team}</span>
          <span>
            {preset.fx(hov.x)} · {preset.fy(hov.y)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

type SwarmMetric = { key: string; label: string; get: (v: PassValue) => number | null | undefined; fmt: (n: number) => string; hint: string };

const SWARM_METRICS: SwarmMetric[] = [
  { key: "coe", label: "Acerto acima do esperado", get: (v) => v.coe_adj ?? v.coe, fmt: (n) => `${fmtSigned(n)} p.p.`, hint: "encolhido para a posição" },
  { key: "xpv", label: "Valor do passe", get: (v) => v.xpv_adj ?? v.xpv_pass, fmt: fmt3, hint: "xPV por passe certo" },
  { key: "danger", label: "Passes de perigo", get: (v) => v.danger_p90, fmt: (n) => `${fmt2(n)}/90`, hint: "chance ≥ 13,6% de finalização" },
  { key: "tries", label: "Tentativas de perigo", get: (v) => v.danger_try_p90, fmt: (n) => `${fmt2(n)}/90`, hint: "inclui as erradas" },
  { key: "dacc", label: "Acerto nas tentativas", get: (v) => v.danger_acc_adj ?? null, fmt: (n) => `${fmt1(n)}%`, hint: "encolhido para a posição" },
  { key: "xkp", label: "Criação esperada", get: (v) => v.xkp_p90, fmt: (n) => `${fmt2(n)}/90`, hint: "soma das chances de finalização" },
  { key: "hard", label: "Progressão difícil", get: (v) => v.hard_prog_p90, fmt: (n) => `${fmt2(n)}/90`, hint: "avança 20 m+ com xPass < 85%" },
  { key: "risk", label: "Risco do passe", get: (v) => 100 - v.acc_exp, fmt: (n) => `${fmt1(n)}%`, hint: "dificuldade média" },
];

function beeswarm(xs: { id: string; x: number }[], r: number, maxDy: number) {
  const placed: { id: string; x: number; y: number }[] = [];
  const gap = r * 2 + 0.5;
  for (const item of [...xs].sort((a, b) => a.x - b.x)) {
    const near = placed.filter((p) => Math.abs(p.x - item.x) < gap);
    let y = 0;
    for (let step = 0; step < 40; step += 1) {
      const dy = step === 0 ? 0 : Math.ceil(step / 2) * gap * 0.6 * (step % 2 ? -1 : 1);
      if (Math.abs(dy) > maxDy) break;
      y = dy;
      if (near.every((p) => Math.hypot(p.x - item.x, p.y - dy) >= gap)) break;
    }
    placed.push({ ...item, y });
  }
  return placed;
}

/** Enxame na liga: uma faixa por métrica, o atleta em destaque, mediana tracejada e posição no ranking. */
function PassSwarm({ items }: { items: PvItem[] }) {
  const [hover, setHover] = useState<{ id: string; row: string } | null>(null);
  const W = 560, ROW = 50, LBL = 168, RK = 74, r = 3;
  const track = W - LBL - RK - 16;
  const rows = SWARM_METRICS.map((m) => {
    const vals = items.map((it) => ({ id: it.id, x: m.get(it.v) })).filter((e): e is { id: string; x: number } => e.x != null && Number.isFinite(e.x));
    const me = items.find((it) => it.me);
    const mine = me ? m.get(me.v) : null;
    if (vals.length < 8 || mine == null) return null;
    const lo = Math.min(...vals.map((e) => e.x));
    const hi = Math.max(...vals.map((e) => e.x));
    const px = (v: number) => LBL + 8 + ((v - lo) / ((hi - lo) || 1)) * track;
    const laid = beeswarm(vals.map((e) => ({ id: e.id, x: px(e.x) })), r, ROW / 2 - 6);
    const rank = vals.filter((e) => e.x > mine).length + 1;
    return { m, laid, mine, mx: px(mine), med: px(median(vals.map((e) => e.x)) ?? mine), rank, n: vals.length, vals: new Map(vals.map((e) => [e.id, e.x])) };
  }).filter((x): x is NonNullable<typeof x> => x != null);
  const names = new Map(items.map((it) => [it.id, it]));
  const meId = items.find((it) => it.me)?.id;
  const H = rows.length * ROW + 8;
  const hv = hover ? rows.find((row) => row.m.key === hover.row) : null;
  const hItem = hover ? names.get(hover.id) : null;
  return (
    <div className="xr-swarm">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Enxame da posição na liga, métrica a métrica">
        {rows.map((row, i) => {
          const cy = 4 + i * ROW + ROW / 2;
          return (
            <g key={row.m.key}>
              {i > 0 ? <line className="xr-swarm-sep" x1={0} x2={W} y1={cy - ROW / 2} y2={cy - ROW / 2} /> : null}
              <text className="xr-swarm-title" x={0} y={cy - 3}>{row.m.label}</text>
              <text className="xr-swarm-hint" x={0} y={cy + 11}>{row.m.hint}</text>
              <line className="xr-median" x1={row.med} x2={row.med} y1={cy - ROW / 2 + 5} y2={cy + ROW / 2 - 5} />
              {row.laid.filter((p) => p.id !== meId).map((p) => (
                <circle
                  key={p.id}
                  className={`xr-dot${hover?.id === p.id ? " is-hover" : ""}`}
                  cx={p.x}
                  cy={cy + p.y}
                  r={hover?.id === p.id ? 4.5 : r}
                  onMouseEnter={() => setHover({ id: p.id, row: row.m.key })}
                  onMouseLeave={() => setHover(null)}
                />
              ))}
              <circle className="xr-me-ring" cx={row.mx} cy={cy} r={9} />
              <circle className="xr-me" cx={row.mx} cy={cy} r={5} />
              <text className="xr-swarm-val" x={W - RK + 6} y={cy - 2}>{row.m.fmt(row.mine)}</text>
              <text className="xr-swarm-rank" x={W - RK + 6} y={cy + 12}>{row.rank}º de {row.n}</text>
            </g>
          );
        })}
      </svg>
      {hv && hItem ? (
        <div className="xr-hover is-static">
          <b>{hItem.name}</b>
          <span>{hItem.team}</span>
          <span>
            {hv.m.label}: {hv.m.fmt(hv.vals.get(hItem.id) as number)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Área do gráfico: dispersão (três leituras) ou enxame na liga. */
function PassValueChart({ player, pool }: { player: PlayerProfile; pool: PlayerProfile[] }) {
  const [view, setView] = useState<"scatter" | "swarm">("scatter");
  const [presetKey, setPresetKey] = useState("risk");
  const items: PvItem[] = pool
    .filter((p) => p.pass_value && (p.player_id === player.player_id || !p.pass_value.low_sample))
    .map((p) => ({ id: p.player_id, name: p.name, team: p.club, v: p.pass_value as PassValue, me: p.player_id === player.player_id }));
  if (!items.some((it) => it.me) && player.pass_value) {
    items.push({ id: player.player_id, name: player.name, team: player.club, v: player.pass_value, me: true });
  }
  const preset = SCATTER_PRESETS.find((p) => p.key === presetKey) ?? SCATTER_PRESETS[0];
  return (
    <div className="xr-chart-card">
      <div className="xr-chart-bar">
        <div className="xr-seg" role="tablist" aria-label="Tipo de gráfico">
          <button type="button" className={view === "scatter" ? "is-active" : ""} onClick={() => setView("scatter")}>
            <i className="fa-solid fa-braille" aria-hidden="true" /> Dispersão
          </button>
          <button type="button" className={view === "swarm" ? "is-active" : ""} onClick={() => setView("swarm")}>
            <i className="fa-solid fa-grip-lines" aria-hidden="true" /> Enxame na liga
          </button>
        </div>
        {view === "scatter" ? (
          <div className="xr-chips">
            {SCATTER_PRESETS.map((p) => (
              <button key={p.key} type="button" className={p.key === preset.key ? "is-active" : ""} onClick={() => setPresetKey(p.key)}>
                {p.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {view === "scatter" ? <PassScatter items={items} preset={preset} /> : <PassSwarm items={items} />}
      <p className="xr-chart-note">
        {items.length} atletas da posição com amostra completa. Linhas tracejadas = mediana; passe o mouse para ver os nomes.
      </p>
    </div>
  );
}

function PassValuePanel({ player, pool }: { player: PlayerProfile; pool: PlayerProfile[] }) {
  const v = player.pass_value;
  if (!v) {
    return (
      <p className="pass-tendencies-note">
        Sem dados de risco e valor do passe para esta temporada (por enquanto Série A e Série B 2026, com 50+ passes).
      </p>
    );
  }
  const peers = pool
    .filter((p) => p.player_id !== player.player_id && p.pass_value && !p.pass_value.low_sample)
    .map((p) => p.pass_value as PassValue);
  const all = [...peers, v];
  const coe = v.coe_adj ?? v.coe;
  const coeDir = bandDirection(v.coe_lo, v.coe_hi, v.coe_pos);
  const coeVals = all.map((p) => p.coe_adj ?? p.coe);
  const xpv = v.xpv_adj ?? v.xpv_pass;
  const xpvDir = bandDirection(v.xpv_lo, v.xpv_hi, v.xpv_pos);
  const xpvVals = all.map((p) => p.xpv_adj ?? p.xpv_pass).filter((x): x is number => x != null);
  const xpvPct = xpv != null ? pctRank(peers.map((p) => p.xpv_adj ?? p.xpv_pass).filter((x): x is number => x != null), xpv) : null;
  const pctDir = (pct: number): Direction => (pct >= 65 ? "up" : pct <= 35 ? "down" : "neutral");
  const dangerPeers = peers.map((p) => p.danger_p90).filter((x): x is number => x != null);
  const dangerPct = v.danger_p90 != null ? pctRank(dangerPeers, v.danger_p90) : null;
  const triesPeers = peers.map((p) => p.danger_try_p90).filter((x): x is number => x != null);
  const triesPct = v.danger_try_p90 != null ? pctRank(triesPeers, v.danger_try_p90) : null;
  const daccDir = bandDirection(v.danger_acc_lo, v.danger_acc_hi, v.danger_acc_pos);
  const hardPeers = peers.map((p) => p.hard_prog_p90).filter((x): x is number => x != null);
  const hardPct = v.hard_prog_p90 != null ? pctRank(hardPeers, v.hard_prog_p90) : null;
  const showHard = player.position_family === "zagueiros" || player.position_family === "laterais";
  const riskPct = pctRank(peers.map((p) => 100 - p.acc_exp), 100 - v.acc_exp);
  const hasCross = v.cross_adj != null && v.cross_lo != null && v.cross_hi != null;
  const crossDir = bandDirection(v.cross_lo, v.cross_hi, v.cross_pos);
  const crossVals = all.map((p) => p.cross_acc).filter((x): x is number => x != null && Number.isFinite(x));
  const range = (vals: number[], extra: number[]): [number, number] => {
    const xs = [...vals, ...extra].filter((x) => Number.isFinite(x));
    return [Math.min(...xs), Math.max(...xs)];
  };
  const pp = (x: number) => fmtSigned(x);
  const modelLabel = v.xpass_family ? XPASS_FAMILY_LABEL[v.xpass_family] : null;
  return (
    <div className="xr-pv">
      <div className="xr-pv-chart">
        <PassValueChart player={player} pool={pool} />
      </div>
      <div className="xr-pv-side">
        <XProgMetric
          label="Acerto acima do esperado"
          tip={`Acerto real comparado ao esperado pela dificuldade de cada passe (xPass: chance de o passe chegar pela origem, destino, distância e direção, num modelo próprio da posição${modelLabel ? ` — ${modelLabel}` : ""}). Cruzamentos ficam fora. O número é encolhido para a média da posição conforme o tamanho da amostra; a faixa mostra onde o valor real deve estar (80%).`}
          actual={fmtSigned(coe)}
          expected={v.coe_pos != null ? fmtSigned(v.coe_pos) : "–"}
          delta={POS_VERDICT[coeDir]}
          dir={coeDir}
          suffix=" p.p."
          expLabel="média da posição"
          deltaUnit=""
          band={
            v.coe_lo != null && v.coe_hi != null ? (
              <BandBar value={coe} lo={v.coe_lo} hi={v.coe_hi} pos={v.coe_pos ?? null} scale={range(coeVals, [v.coe_lo, v.coe_hi])} fmt={pp} unit=" p.p." />
            ) : null
          }
        />
        {xpv != null ? (
          <XProgMetric
            label="Valor do passe"
            tip="Valor médio de cada passe certo (xPV, 0 a 1): quão raro e perigoso é chegar àquele destino saindo daquela origem, com peso para o avanço e para a facilidade de receber. Passe para trás ou no próprio campo vale pouco. Encolhido para a média da posição conforme a amostra."
            actual={fmt3(xpv)}
            expected={v.xpv_pos != null ? fmt3(v.xpv_pos) : "–"}
            delta={xpvPct != null ? `P${xpvPct} · ${POS_VERDICT[xpvDir]}` : POS_VERDICT[xpvDir]}
            dir={xpvDir}
            suffix=""
            expLabel="média da posição"
            deltaUnit=""
            band={
              v.xpv_lo != null && v.xpv_hi != null ? (
                <BandBar value={xpv} lo={v.xpv_lo} hi={v.xpv_hi} pos={v.xpv_pos ?? null} scale={range(xpvVals, [v.xpv_lo, v.xpv_hi])} fmt={fmt3} unit="" />
              ) : null
            }
          />
        ) : null}
        <div className="xr-minis">
          {v.danger_p90 != null && dangerPct != null ? (
            <MiniStat
              label="Passes de perigo"
              tip={`Passes certos com chance de 13,6% ou mais de virar finalização (modelo xKP, treinado em 2,3 mi de passes europeus; corte fixo = top 4% da Europa). ${v.danger_n ?? 0} na temporada. Criação esperada: ${fmt2(v.xkp_p90 ?? 0)} finalizações geradas por 90 se cada passe virasse chute na taxa média.`}
              value={fmt2(v.danger_p90)}
              unit="/90"
              sub={`P${dangerPct} · ${v.danger_n ?? 0} passes · xKP ${fmt2(v.xkp_p90 ?? 0)}/90`}
              dir={pctDir(dangerPct)}
            />
          ) : null}
          {v.danger_try_p90 != null && triesPct != null ? (
            <MiniStat
              label="Tentativas de perigo"
              tip={`Passes tentados para destinos de perigo, contando os errados — o número mais estável do estudo (mede intenção e visão). Acerto nelas: ${v.danger_acc != null ? fmt1(v.danger_acc) : "–"}% bruto${v.danger_acc_adj != null ? `, ${fmt1(v.danger_acc_adj)}% ajustado (faixa ${fmt1(v.danger_acc_lo as number)}–${fmt1(v.danger_acc_hi as number)}%)` : ""}; média da posição ${v.danger_acc_pos != null ? fmt1(v.danger_acc_pos) : "–"}%. O acerto oscila muito entre jogos, por isso é encolhido para a média.`}
              value={fmt2(v.danger_try_p90)}
              unit="/90"
              sub={`P${triesPct} · acerto ${v.danger_acc_adj != null ? fmt1(v.danger_acc_adj) : "–"}% (posição ${v.danger_acc_pos != null ? fmt1(v.danger_acc_pos) : "–"}%)`}
              dir={daccDir === "neutral" ? pctDir(triesPct) : daccDir}
            />
          ) : null}
          {showHard && v.hard_prog_p90 != null && hardPct != null ? (
            <MiniStat
              label="Progressão difícil"
              tip="Passes certos que avançam 20 m ou mais com chance abaixo de 85% de chegar — o progressivo que exige qualidade. Para zagueiros é mais estável que os antigos passes de impacto."
              value={fmt2(v.hard_prog_p90)}
              unit="/90"
              sub={`P${hardPct} · ${v.hard_prog_n ?? 0} passes`}
              dir={pctDir(hardPct)}
            />
          ) : null}
          {hasCross ? (
            <MiniStat
              label="Cruzamento"
              tip={`Acerto nos cruzamentos, à parte do acerto esperado (só ~22% chegam no Brasileirão). Faixa provável ${fmt1(v.cross_lo as number)}% a ${fmt1(v.cross_hi as number)}% em ${v.cross_n} cruzamentos; média da posição ${v.cross_pos != null ? fmt1(v.cross_pos) : "–"}%.`}
              value={fmt1(v.cross_acc as number)}
              unit="%"
              sub={`${v.cross_n} cruz. · posição ${v.cross_pos != null ? fmt1(v.cross_pos) : "–"}%`}
              dir={crossDir}
            />
          ) : null}
          <MiniStat
            label="Risco"
            tip="Dificuldade média dos passes que o atleta tenta (100 − acerto esperado), em percentil na posição. Alto = arrisca mais."
            value={`P${riskPct}`}
            unit=""
            sub={`acerto ${fmt1(v.acc)}% · esperado ${fmt1(v.acc_exp)}%`}
            dir="neutral"
          />
          {v.coe_short != null || v.coe_long != null ? (
            <MiniStat
              label="Curto × longo"
              tip="Acerto acima do esperado separado em passes até 30 m e acima de 30 m (sem encolhimento)."
              value={v.coe_long != null ? fmtSigned(v.coe_long) : "–"}
              unit=" longos"
              sub={v.coe_short != null ? `curtos ${fmtSigned(v.coe_short)} p.p.` : ""}
              dir={v.coe_long != null ? accDirection(v.coe_long) : "neutral"}
            />
          ) : null}
        </div>
      </div>
      <p className="xp-caption xr-pv-caption">
        {v.passes} passes{v.until ? ` até ${v.until.split("-").reverse().join("/")}` : ""}. xPass com um modelo por posição
        (~2,8 mi de passes europeus); números encolhidos para a média da posição conforme a amostra; faixa = 80%.
        {v.low_sample ? " Amostra curta (menos de 100 passes ou 450 minutos)." : ""}
      </p>
    </div>
  );
}

function MiniStat({
  label,
  tip,
  value,
  unit,
  sub,
  dir,
}: {
  label: string;
  tip: string;
  value: string;
  unit: string;
  sub: string;
  dir: Direction;
}) {
  return (
    <Tooltip content={tip}>
      <div className={`xr-mini xp-${dir}`} tabIndex={0}>
        <span className="xr-mini-label">{label}</span>
        <strong className="tabular">
          {value}
          <small>{unit}</small>
        </strong>
        <span className="xr-mini-sub">{sub}</span>
      </div>
    </Tooltip>
  );
}

function PassDistanceCard({ player, pool }: { player: PlayerProfile; pool: PlayerProfile[] }) {
  const value = player.pass_distance_m;
  if (value == null) return null;
  const average = mean(
    pool.map((p) => p.pass_distance_m).filter((v): v is number => v != null && Number.isFinite(v)),
  );
  const gap = average != null ? value - average : 0;
  const dir: Direction = average == null || Math.abs(gap) < 0.5 ? "neutral" : gap > 0 ? "up" : "down";
  const x0 = 20;
  const end = Math.min(x0 + value, 100);
  const avgEnd = average != null ? Math.min(x0 + average, 100) : null;
  const head = (xe: number, y: number) => `${xe},${y} ${xe - 3.2},${y - 2.1} ${xe - 3.2},${y + 2.1}`;
  return (
    <article className={`tend-card pd-card tend-${dir}`}>
      <header className="tend-card-head">
        <span className="tend-card-icon" aria-hidden="true">
          <i className="fa-solid fa-ruler-horizontal" />
        </span>
        <h4 className="tend-card-title">Distância média do passe</h4>
        <Tooltip content="Comprimento médio dos passes do atleta, comparado à média da posição. Quanto maior, mais direto e vertical é o passe.">
          <button type="button" className="tendency-info-btn" aria-label="Mais informações">
            <i className="fa-solid fa-circle-info" aria-hidden="true" />
          </button>
        </Tooltip>
        {average != null ? (
          <span className={`tend-delta tend-delta-${dir}`}>
            {dir !== "neutral" ? (
              <i className={`fa-solid ${dir === "up" ? "fa-arrow-up" : "fa-arrow-down"}`} aria-hidden="true" />
            ) : null}
            {dir === "neutral" ? "Na média" : `${fmtSigned(gap)} m`}
          </span>
        ) : null}
      </header>

      <div className="tend-card-main">
        <strong className="tend-card-value tabular">{fmt1(value)} m</strong>
        {average != null ? (
          <span className="tend-card-avg">
            média da posição <b className="tabular">{fmt1(average)} m</b>
          </span>
        ) : null}
      </div>

      <svg
        className="pd-pitch"
        viewBox="0 0 105 68"
        role="img"
        aria-label={`Distância média de passe de ${fmt1(value)} metros`}
      >
        <rect className="pd-turf" x="0" y="0" width="105" height="68" rx="2.5" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={i} className={i % 2 ? "pd-stripe" : "pd-stripe-alt"} x={i * 15} y="0" width="15" height="68" />
        ))}
        <g className="pd-lines">
          <rect x="1" y="1" width="103" height="66" rx="1.5" />
          <line x1="52.5" y1="1" x2="52.5" y2="67" />
          <circle cx="52.5" cy="34" r="9.15" />
          <rect x="1" y="13.85" width="16.5" height="40.3" />
          <rect x="87.5" y="13.85" width="16.5" height="40.3" />
          <rect x="1" y="24.85" width="5.5" height="18.3" />
          <rect x="98.5" y="24.85" width="5.5" height="18.3" />
        </g>
        {avgEnd != null ? (
          <g className="pd-avg">
            <circle cx={x0} cy="46" r="1.4" />
            <line x1={x0} y1="46" x2={avgEnd - 2} y2="46" />
            <polygon points={head(avgEnd, 46)} />
            <text x={x0 + (avgEnd - x0) / 2} y="53" textAnchor="middle">
              média {fmt1(average as number)} m
            </text>
          </g>
        ) : null}
        <g className="pd-me">
          <circle className="pd-ball" cx={x0} cy="30" r="1.9" />
          <line x1={x0} y1="30" x2={end - 2} y2="30" />
          <polygon points={head(end, 30)} />
          <text x={x0 + (end - x0) / 2} y="24" textAnchor="middle">
            {fmt1(value)} m
          </text>
        </g>
      </svg>
    </article>
  );
}

type TabKey = "value" | "prog" | "style";

const TABS: { key: TabKey; icon: string; label: string; hint: string }[] = [
  { key: "value", icon: "fa-bullseye", label: "Risco e valor", hint: "dificuldade e destino de cada passe" },
  { key: "prog", icon: "fa-forward", label: "Progressão", hint: "passes progressivos × esperado" },
  { key: "style", icon: "fa-ruler-horizontal", label: "Estilo", hint: "curto ou longo, cruzamentos" },
];

type Verdict = { key: TabKey; label: string; word: string; sub: string; dir: Direction };

/** Quatro leituras em uma linha cada, e a frase-resumo que junta as que fogem da média. */
function PassSummary({
  player,
  longRow,
  onPick,
  active,
}: {
  player: PlayerProfile;
  longRow: TendencyRow | null;
  onPick: (key: TabKey) => void;
  active: TabKey;
}) {
  const verdicts: Verdict[] = [];
  const phrases: string[] = [];
  if (longRow) {
    const d = direction(longRow.value, longRow.average, longRow.unit);
    verdicts.push({
      key: "style",
      label: "Estilo",
      word: d === "up" ? "Mais longo" : d === "down" ? "Mais curto" : "Equilibrado",
      sub: `${format(longRow.value, "pct")} de passes longos · posição ${format(longRow.average, "pct")}`,
      dir: "neutral",
    });
    if (d === "up") phrases.push("joga mais longo que a posição");
    if (d === "down") phrases.push("prefere o passe curto");
  }
  if (player.xprog) {
    const d = xprogDirection(player.xprog);
    verdicts.push({
      key: "prog",
      label: "Progressão",
      word: d === "up" ? "Acima" : d === "down" ? "Abaixo" : "No esperado",
      sub: `${fmt1(player.xprog.actual)} progressivos/90 · esperado ${fmt1(player.xprog.expected)}`,
      dir: d,
    });
    if (d === "up") phrases.push("progride mais do que o esperado");
    if (d === "down") phrases.push("progride menos do que o esperado");
  }
  const v = player.pass_value;
  if (v) {
    const cd = bandDirection(v.coe_lo, v.coe_hi, v.coe_pos);
    verdicts.push({
      key: "value",
      label: "Precisão",
      word: cd === "up" ? "Acima" : cd === "down" ? "Abaixo" : "Na média",
      sub: `${fmtSigned(v.coe_adj ?? v.coe)} p.p. sobre o esperado · posição ${v.coe_pos != null ? fmtSigned(v.coe_pos) : "–"}`,
      dir: cd,
    });
    if (cd === "up") phrases.push("acerta mais do que a dificuldade dos passes sugere");
    if (cd === "down") phrases.push("erra mais do que a dificuldade dos passes sugere");
    const xd = bandDirection(v.xpv_lo, v.xpv_hi, v.xpv_pos);
    const xpv = v.xpv_adj ?? v.xpv_pass;
    if (xpv != null) {
      verdicts.push({
        key: "value",
        label: "Valor",
        word: xd === "up" ? "Alto" : xd === "down" ? "Baixo" : "Na média",
        sub: `${fmt3(xpv)} por passe certo · posição ${v.xpv_pos != null ? fmt3(v.xpv_pos) : "–"}`,
        dir: xd,
      });
      if (xd === "up") phrases.push("leva a bola a zonas valiosas");
      if (xd === "down") phrases.push("circula mais do que agrega");
    }
  }
  const first = (player.name || "").trim();
  const sentence = phrases.length
    ? `${first} ${phrases.length > 1 ? `${phrases.slice(0, -1).join(", ")} e ${phrases[phrases.length - 1]}` : phrases[0]}.`
    : `${first} tem um passe dentro do padrão da posição em todas as leituras.`;
  return (
    <header className="xr-summary">
      <p className="xr-headline">{sentence}</p>
      <div className="xr-verdicts">
        {verdicts.map((item) => (
          <button
            key={item.label}
            type="button"
            className={`xr-verdict xp-${item.dir}${active === item.key ? " is-active" : ""}`}
            onClick={() => onPick(item.key)}
          >
            <span className="xr-verdict-label">{item.label}</span>
            <strong>
              {item.dir !== "neutral" ? (
                <i className={`fa-solid ${item.dir === "up" ? "fa-arrow-up" : "fa-arrow-down"}`} aria-hidden="true" />
              ) : null}
              {item.word}
            </strong>
            <span className="xr-verdict-sub">{item.sub}</span>
          </button>
        ))}
      </div>
    </header>
  );
}

export function PassTendencies({ player, players }: { player: PlayerProfile; players: PlayerProfile[] }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<TabKey>(player.pass_value ? "value" : "prog");
  const { beginLoad, endLoad } = useLoading();
  const pool = players.length ? players : [player];

  useEffect(() => {
    setOpen(false);
    setTab(player.pass_value ? "value" : player.xprog ? "prog" : "style");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao trocar de atleta
  }, [player.player_id]);

  const reading = useMemo(() => {
    const pool = players.length ? players : [player];
    const longStored = storedShare(player, "pass_tendency");
    const long = longPassShare(player);
    const longAverage =
      longStored?.pool_avg_pct ??
      mean(pool.map(longPassShare).filter((value): value is number => value != null));

    const rows: TendencyRow[] = [];

    if (long != null && longAverage != null) {
      rows.push({
        key: "long",
        icon: "fa-ruler-horizontal",
        title: "Passe curto ↔ longo",
        tip: "Parcela de passes longos no total de passes, comparada à média da posição.",
        unit: "pct",
        value: long,
        average: longAverage,
        scale: Math.max(40, long, longAverage, 1),
        leftEnd: "Mais curto",
        rightEnd: "Mais longo",
      });
    }
    const crossing = crossingReading(player, pool);
    if (crossing) {
      rows.push({
        key: "cross",
        icon: "fa-arrow-right-arrow-left",
        title: "Cruzamentos",
        tip: "Volume de cruzamentos por 90 minutos, comparado à média da posição nesta série.",
        unit: "per90",
        value: crossing.volume,
        average: crossing.average,
        scale: crossing.scale,
        leftEnd: "Menos",
        rightEnd: "Mais",
      });
    }
    return { rows };
  }, [player, players]);

  const openModal = () => {
    beginLoad();
    setOpen(true);
    window.setTimeout(() => endLoad(), 120);
  };

  return (
    <>
      <Tooltip content="Raio-X do passe: estilo (curto ou longo, cruzamentos, distância), progressão além do esperado e, onde há coordenadas, o risco e o valor de cada passe.">
        <button
          type="button"
          className={`btn btn-ghost btn-sm${open ? " is-open" : ""}`}
          aria-expanded={open}
          onClick={openModal}
        >
          <i className="fa-solid fa-chart-line" aria-hidden="true" /> Raio-X do passe
        </button>
      </Tooltip>
      {open ? (
        <StatWindow title="Raio-X do passe" onClose={() => setOpen(false)}>
          <div className="xr-modal">
            <PassSummary player={player} longRow={reading.rows.find((r) => r.key === "long") ?? null} onPick={setTab} active={tab} />
            <div className="xr-tabs" role="tablist" aria-label="Partes do Raio-X do passe">
              {TABS.filter((t) => t.key !== "value" || player.pass_value).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  className={`xr-tab${tab === t.key ? " is-active" : ""}`}
                  onClick={() => setTab(t.key)}
                >
                  <i className={`fa-solid ${t.icon}`} aria-hidden="true" />
                  <span>{t.label}</span>
                  <small>{t.hint}</small>
                </button>
              ))}
            </div>
            <section className="xr-panel" role="tabpanel">
              {tab === "style" ? (
                reading.rows.length || player.pass_distance_m != null ? (
                  <div className="xr-style">
                    <PassDistanceCard player={player} pool={pool} />
                    <div className="tend-grid">
                      {reading.rows.map((row) => (
                        <TendencyCard key={row.key} row={row} />
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="pass-tendencies-note">Sem amostra de passes para esta posição.</p>
                )
              ) : null}
              {tab === "prog" ? <XProgPanel player={player} pool={pool} /> : null}
              {tab === "value" && player.pass_value ? <PassValuePanel player={player} pool={pool} /> : null}
            </section>
          </div>
        </StatWindow>
      ) : null}
    </>
  );
}
