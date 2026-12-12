"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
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

/** Risco (dificuldade média pelo xPass) × valor (xPV por passe certo) contra a posição. */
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
        faixa provável <b className="tabular">{fmt(lo)}</b> a <b className="tabular">{fmt(hi)}</b>
        {unit}
        {pos != null ? (
          <>
            {" "}· média da posição <b className="tabular">{fmt(pos)}</b>
            {unit}
          </>
        ) : null}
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

/** Risco (dificuldade média pelo xPass) × valor (xPV ajustado por passe certo) contra a posição. */
function PassValueChart({ me, pool }: { me: PassValue; pool: PassValue[] }) {
  const val = (p: PassValue) => p.xpv_adj ?? p.xpv_pass;
  const pts = pool.filter((p) => val(p) != null).map((p) => ({ x: 100 - p.acc_exp, y: val(p) as number }));
  const mine = { x: 100 - me.acc_exp, y: val(me) ?? 0 };
  const xs = [...pts.map((p) => p.x), mine.x];
  const ys = [...pts.map((p) => p.y), mine.y];
  const pad = (lo: number, hi: number) => [lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.08] as const;
  const [x0, x1] = pad(Math.min(...xs), Math.max(...xs));
  const [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
  const W = 300, H = 230, L = 38, T = 10, R = 10, B = 34;
  const pw = W - L - R, ph = H - T - B;
  const sx = (v: number) => L + ((v - x0) / ((x1 - x0) || 1)) * pw;
  const sy = (v: number) => T + ph - ((v - y0) / ((y1 - y0) || 1)) * ph;
  const mx = median(pts.map((p) => p.x)) ?? mine.x;
  const my = median(pts.map((p) => p.y)) ?? mine.y;
  return (
    <svg className="xp-chart pv-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Risco do passe contra valor do passe">
      <rect className="pv-frame" x={L} y={T} width={pw} height={ph} />
      <line className="xp-diagonal" x1={sx(mx)} x2={sx(mx)} y1={T} y2={T + ph} />
      <line className="xp-diagonal" x1={L} x2={L + pw} y1={sy(my)} y2={sy(my)} />
      {pts.map((p, i) => (
        <circle key={i} className="xp-dot" cx={sx(p.x)} cy={sy(p.y)} r={2.6} />
      ))}
      {me.xpv_lo != null && me.xpv_hi != null ? (
        <line className="pv-chart-band" x1={sx(mine.x)} x2={sx(mine.x)} y1={sy(me.xpv_lo)} y2={sy(me.xpv_hi)} />
      ) : null}
      <circle className="xp-me-ring" cx={sx(mine.x)} cy={sy(mine.y)} r={9} />
      <circle className="xp-me" cx={sx(mine.x)} cy={sy(mine.y)} r={5.2} />
      <text className="xp-zone-label" x={L + 5} y={T + 12}>Valor sem risco</text>
      <text className="xp-zone-label" x={L + pw - 5} y={T + 12} textAnchor="end">Arrisca e agrega</text>
      <text className="xp-zone-label" x={L + 5} y={T + ph - 6}>Circulação segura</text>
      <text className="xp-zone-label" x={L + pw - 5} y={T + ph - 6} textAnchor="end">Arrisca sem retorno</text>
      <text className="xp-axis" x={L + pw / 2} y={H - 6} textAnchor="middle">Risco do passe (dificuldade média) →</text>
      <text className="xp-axis" transform={`translate(12 ${T + ph / 2}) rotate(-90)`} textAnchor="middle">Valor do passe →</text>
    </svg>
  );
}

function PassValuePanel({ player, pool }: { player: PlayerProfile; pool: PlayerProfile[] }) {
  const v = player.pass_value;
  if (!v) {
    return (
      <p className="pass-tendencies-note">
        Sem dados de risco e valor do passe para esta temporada (por enquanto só Série A 2026, com 50+ passes).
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
  const impPeers = peers.map((p) => p.impact_p90);
  const impMed = median(impPeers);
  const impPct = pctRank(impPeers, v.impact_p90);
  const impDir: Direction = impPct >= 65 ? "up" : impPct <= 35 ? "down" : "neutral";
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
    <div className="xp-panel pv-panel">
      <div className="xp-metrics">
        <XProgMetric
          label="Acerto acima do esperado"
          tip={`Acerto real comparado ao esperado pela dificuldade de cada passe (xPass: chance de o passe chegar pela origem, destino, distância e direção, num modelo próprio da posição${modelLabel ? ` — ${modelLabel}` : ""}). Cruzamentos ficam fora. O número é encolhido para a média da posição conforme o tamanho da amostra; a faixa mostra onde o valor real deve estar (80%).`}
          actual={fmt1(v.acc)}
          expected={fmt1(v.acc_exp)}
          delta={fmtSigned(coe)}
          dir={coeDir}
          suffix="%"
          deltaUnit={`p.p. · ${POS_VERDICT[coeDir]}`}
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
            delta={xpvPct != null ? `P${xpvPct}` : "–"}
            dir={xpvDir}
            suffix=""
            expLabel="média da posição"
            deltaUnit={POS_VERDICT[xpvDir]}
            band={
              v.xpv_lo != null && v.xpv_hi != null ? (
                <BandBar value={xpv} lo={v.xpv_lo} hi={v.xpv_hi} pos={v.xpv_pos ?? null} scale={range(xpvVals, [v.xpv_lo, v.xpv_hi])} fmt={fmt3} unit="" />
              ) : null
            }
          />
        ) : null}
        <XProgMetric
          label="Passes de impacto"
          tip="Passes certos que avançam e chegam a destinos de alto valor, bem acima do esperado para a distância (regra do xPV). Por 90 minutos."
          actual={fmt2(v.impact_p90)}
          expected={impMed != null ? fmt2(impMed) : "–"}
          delta={`P${impPct}`}
          dir={impDir}
          suffix=" /90"
          expLabel="mediana da posição"
          deltaUnit={`${fmt1(v.impact_rate)}% dos passes certos`}
        />
        {hasCross ? (
          <XProgMetric
            label="Acerto no cruzamento"
            tip="Cruzamentos certos sobre o total, à parte do acerto esperado (o modelo de passe não serve para cruzamento: na Série A só ~22% chegam). Comparado à média da posição; a faixa (80%) mostra a incerteza — com poucos cruzamentos ela é larga."
            actual={fmt1(v.cross_acc as number)}
            expected={v.cross_pos != null ? fmt1(v.cross_pos) : "–"}
            delta={`${v.cross_n}`}
            dir={crossDir}
            suffix="%"
            expLabel="média da posição"
            deltaUnit={`cruzamentos · ${POS_VERDICT[crossDir]}`}
            band={
              <BandBar
                value={v.cross_acc as number}
                lo={v.cross_lo as number}
                hi={v.cross_hi as number}
                pos={v.cross_pos ?? null}
                scale={[0, Math.max(60, ...crossVals, v.cross_hi as number)]}
                fmt={fmt1}
                unit="%"
              />
            }
          />
        ) : null}
      </div>
      <p className="pv-split">
        {v.coe_short != null ? (
          <span>
            Curtos <b className={`tabular pv-${accDirection(v.coe_short)}`}>{fmtSigned(v.coe_short)} p.p.</b>
          </span>
        ) : null}
        {v.coe_long != null ? (
          <span>
            Longos <b className={`tabular pv-${accDirection(v.coe_long)}`}>{fmtSigned(v.coe_long)} p.p.</b>
          </span>
        ) : null}
        <span>
          Risco <b className="tabular">P{riskPct}</b> na posição
        </span>
        <span>
          <b className="tabular">{v.passes}</b> passes
        </span>
      </p>
      {peers.length >= 8 ? <PassValueChart me={v} pool={peers} /> : null}
      <p className="xp-caption">
        xPass com um modelo por posição, treinado em ~2,8 mi de passes europeus (zagueiro × lateral pela origem dos
        passes); cruzamentos à parte. Números encolhidos para a média da posição conforme a amostra; faixa = 80%.
        {v.until ? ` Jogos até ${v.until.split("-").reverse().join("/")}${v.games ? ` (${v.games} partidas)` : ""}.` : ""}
        {v.low_sample ? " Amostra curta (menos de 100 passes ou 450 minutos)." : ""}
      </p>
    </div>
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

export function PassTendencies({ player, players }: { player: PlayerProfile; players: PlayerProfile[] }) {
  const [open, setOpen] = useState(false);
  const { beginLoad, endLoad } = useLoading();

  useEffect(() => {
    setOpen(false);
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
          <div className="tendency-modal xp-modal">
            <section className="xp-col">
              <h3 className="xp-col-title">Tendências de passe</h3>
              {reading.rows.length || player.pass_distance_m != null ? (
                <div className="tend-grid">
                  {!reading.rows.some((row) => row.key === "long") ? (
                    <PassDistanceCard player={player} pool={players.length ? players : [player]} />
                  ) : null}
                  {reading.rows.map((row) => (
                    <Fragment key={row.key}>
                      <TendencyCard row={row} />
                      {row.key === "long" ? (
                        <PassDistanceCard player={player} pool={players.length ? players : [player]} />
                      ) : null}
                    </Fragment>
                  ))}
                </div>
              ) : (
                <p className="pass-tendencies-note">Sem amostra de passes para esta posição.</p>
              )}
            </section>
            <section className="xp-col">
              <h3 className="xp-col-title">
                xProgressão
                <Tooltip content="Passes progressivos/90 esperados para o volume de passes, a precisão e o estilo do time do atleta (regressão por posição e série). O resíduo mostra quem progride além do esperado.">
                  <button type="button" className="tendency-info-btn" aria-label="Mais informações">
                    <i className="fa-solid fa-circle-info" aria-hidden="true" />
                  </button>
                </Tooltip>
              </h3>
              <XProgPanel player={player} pool={players.length ? players : [player]} />
            </section>
            {player.pass_value ? (
              <section className="xp-col pv-col">
                <h3 className="xp-col-title">
                  Risco e valor do passe
                  <Tooltip content="xPass: chance de cada passe chegar, pela dificuldade (origem, destino, distância). xPV: quanto vale o destino de cada passe certo. Juntos mostram quem acerta passes difíceis e quem leva a bola a lugares perigosos.">
                    <button type="button" className="tendency-info-btn" aria-label="Mais informações">
                      <i className="fa-solid fa-circle-info" aria-hidden="true" />
                    </button>
                  </Tooltip>
                </h3>
                <PassValuePanel player={player} pool={players.length ? players : [player]} />
              </section>
            ) : null}
          </div>
        </StatWindow>
      ) : null}
    </>
  );
}
