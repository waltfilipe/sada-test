"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ScatterHighlight, ScatterPoint } from "@/components/scatter/ScatterPlot";

/** Uma faixa do enxame: um valor por atleta (eixo escolhido ou bloco do radar). */
export type SwarmRow = {
  key: string;
  title: string;
  hint: string;
  /** "pct" = nota 0–100 do bloco; "raw" = valor por 90 do eixo. */
  kind: "pct" | "raw";
  values: Map<string, number>;
};

type Props = {
  points: ScatterPoint[];
  rows: SwarmRow[];
  highlights: ScatterHighlight[];
  onHighlight: (id: string) => void;
};

const R = 3.6;
const R_PICK = 6.5;
const ROW_H = 58;
const LABEL_W = 168;
const RANK_W = 118;

function fmt(value: number, kind: SwarmRow["kind"]): string {
  if (kind === "pct") return String(Math.round(value));
  const digits = Math.abs(value) >= 10 ? 1 : 2;
  return value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Empilha os pontos na vertical sem sobreposição (beeswarm simples). */
function swarm(xs: { id: string; x: number }[], maxDy: number) {
  const placed: { id: string; x: number; y: number }[] = [];
  const sorted = [...xs].sort((a, b) => a.x - b.x);
  const gap = R * 2 + 0.6;
  for (const item of sorted) {
    const near = placed.filter((p) => Math.abs(p.x - item.x) < gap);
    let y = 0;
    for (let step = 0; step < 60; step += 1) {
      const dy = step === 0 ? 0 : Math.ceil(step / 2) * (gap * 0.55) * (step % 2 ? -1 : 1);
      if (Math.abs(dy) > maxDy) break;
      if (near.every((p) => Math.hypot(p.x - item.x, p.y - dy) >= gap)) {
        y = dy;
        break;
      }
      y = dy;
    }
    placed.push({ ...item, y });
  }
  return placed;
}

/** Enxame na liga: onde cada destacado cai no grupo, eixo a eixo e bloco a bloco. */
export function ScatterSwarm({ points, rows, highlights, onHighlight }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useLayoutEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const fit = () => setWidth(Math.max(480, node.clientWidth));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const toneOf = useMemo(() => new Map(highlights.map((item) => [item.id, item.tone])), [highlights]);
  const nameOf = useMemo(() => new Map(points.map((point) => [point.player_id, point])), [points]);
  // clientWidth inclui o padding do .sc-alt (0,9rem × 2) + gaps da linha.
  const track = Math.max(240, width - LABEL_W - RANK_W - 64);

  const laid = useMemo(
    () =>
      rows.map((row) => {
        const entries = points
          .map((point) => ({ id: point.player_id, v: row.values.get(point.player_id) }))
          .filter((entry): entry is { id: string; v: number } => entry.v != null && Number.isFinite(entry.v));
        const lo = row.kind === "pct" ? 0 : Math.min(...entries.map((e) => e.v));
        const hi = row.kind === "pct" ? 100 : Math.max(...entries.map((e) => e.v));
        const sx = (v: number) => R_PICK + ((v - lo) / ((hi - lo) || 1)) * (track - R_PICK * 2);
        const dots = swarm(entries.map((e) => ({ id: e.id, x: sx(e.v) })), ROW_H / 2 - R - 2);
        const ordered = [...entries].sort((a, b) => b.v - a.v);
        const rank = new Map(ordered.map((e, i) => [e.id, i + 1]));
        const sortedV = entries.map((e) => e.v).sort((a, b) => a - b);
        const median = sortedV.length ? sortedV[Math.floor(sortedV.length / 2)]! : 0;
        const valueOf = new Map(entries.map((e) => [e.id, e.v]));
        return { row, dots, rank, total: entries.length, medianX: sx(median), median, valueOf };
      }),
    [rows, points, track],
  );

  const picked = highlights.filter((item) => item.id && nameOf.has(item.id));

  return (
    <div className="sc-alt sc-swarm" ref={wrapRef}>
      <header className="sc-alt-head">
        <div className="sc-rank-legend">
          {picked.length ? (
            picked.map((item) => (
              <span key={item.id} className={`sc-swarm-key side-${item.tone}`}>
                <i /> {nameOf.get(item.id)?.name}
              </span>
            ))
          ) : (
            <span className="sc-rank-legend-note">Destaque atletas para ver onde cada um cai no grupo</span>
          )}
          <span className="sc-rank-legend-note">
            cada ponto é um atleta · traço = mediana · blocos = nota 0–100 do radar
          </span>
        </div>
      </header>
      <ol className="sc-swarm-list">
        {laid.map(({ row, dots, rank, total, medianX, median, valueOf }) => (
          <li key={row.key} className={`sc-swarm-row${row.kind === "raw" ? " is-axis" : ""}`}>
            <div className="sc-swarm-label" style={{ width: LABEL_W }}>
              <strong>{row.title}</strong>
              <small>{row.hint}</small>
            </div>
            <svg width={track} height={ROW_H} className="sc-swarm-svg" role="img" aria-label={row.title}>
              <line x1={R_PICK} x2={track - R_PICK} y1={ROW_H / 2} y2={ROW_H / 2} className="sc-swarm-axis" />
              <line x1={medianX} x2={medianX} y1={4} y2={ROW_H - 4} className="sc-swarm-median">
                <title>Mediana: {fmt(median, row.kind)}</title>
              </line>
              {dots
                .filter((dot) => !toneOf.has(dot.id))
                .map((dot) => {
                  const point = nameOf.get(dot.id);
                  return (
                    <circle
                      key={dot.id}
                      cx={dot.x}
                      cy={ROW_H / 2 + dot.y}
                      r={R}
                      className="sc-swarm-dot"
                      onClick={() => onHighlight(dot.id)}
                    >
                      <title>
                        {point?.name} ({point?.club}) · {fmt(valueOf.get(dot.id) ?? 0, row.kind)} · {rank.get(dot.id)}º de {total}
                      </title>
                    </circle>
                  );
                })}
              {dots
                .filter((dot) => toneOf.has(dot.id))
                .map((dot) => (
                  <circle
                    key={dot.id}
                    cx={dot.x}
                    cy={ROW_H / 2 + dot.y}
                    r={R_PICK}
                    className={`sc-swarm-pick side-${toneOf.get(dot.id)}`}
                  >
                    <title>
                      {nameOf.get(dot.id)?.name} · {fmt(valueOf.get(dot.id) ?? 0, row.kind)} · {rank.get(dot.id)}º de {total}
                    </title>
                  </circle>
                ))}
            </svg>
            <div className="sc-swarm-ranks" style={{ width: RANK_W }}>
              {picked.map((item) =>
                rank.has(item.id) ? (
                  <span key={item.id} className={`side-${item.tone}`} title={nameOf.get(item.id)?.name}>
                    <b className="tabular">{fmt(valueOf.get(item.id) ?? 0, row.kind)}</b>
                    <small className="tabular">
                      {rank.get(item.id)}º/{total}
                    </small>
                  </span>
                ) : null,
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
