"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ScatterHighlight, ScatterPoint } from "@/components/scatter/ScatterPlot";

type Quads = { tr: string; tl: string; br: string; bl: string };

type Props = {
  points: ScatterPoint[];
  avgX: number;
  avgY: number;
  highlights: ScatterHighlight[];
  xLabel: string;
  yLabel: string;
  quads?: Quads;
  onHighlight: (id: string) => void;
};

function short(label: string): string {
  return label.split("/")[0]?.trim() || label;
}

function fmt(value: number): string {
  const digits = Math.abs(value) >= 10 ? 1 : Math.abs(value) >= 1 ? 1 : 2;
  return value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function rankFn(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (value: number) => {
    let n = 0;
    while (n < sorted.length && sorted[n]! <= value) n += 1;
    return Math.round((n / (sorted.length || 1)) * 100);
  };
}

type Row = ScatterPoint & { px: number; py: number; combined: number; tone?: ScatterHighlight["tone"] };

function useRows(points: ScatterPoint[], highlights: ScatterHighlight[]): Row[] {
  return useMemo(() => {
    const rx = rankFn(points.map((point) => point.x));
    const ry = rankFn(points.map((point) => point.y));
    const toneOf = new Map(highlights.map((item) => [item.id, item.tone]));
    return points.map((point) => {
      const px = rx(point.x);
      const py = ry(point.y);
      return { ...point, px, py, combined: (px + py) / 2, tone: toneOf.get(point.player_id) };
    });
  }, [points, highlights]);
}

/** Ranking em barras: percentil de cada eixo lado a lado, ordenável. */
export function ScatterRanking({ points, highlights, xLabel, yLabel, onHighlight }: Props) {
  const rows = useRows(points, highlights);
  const [sortBy, setSortBy] = useState<"combined" | "x" | "y">("combined");
  const [limit, setLimit] = useState(20);

  const sorted = useMemo(() => {
    const key = sortBy === "x" ? "px" : sortBy === "y" ? "py" : "combined";
    const list = [...rows].sort((a, b) => b[key] - a[key] || b.combined - a.combined);
    // Destacados sempre aparecem, mesmo fora do top.
    const top = list.slice(0, limit);
    const extra = list.filter((row, index) => row.tone && index >= limit);
    return { top, extra, rankOf: new Map(list.map((row, index) => [row.player_id, index + 1])) };
  }, [rows, sortBy, limit]);

  const renderRow = (row: Row) => (
    <li key={row.player_id} className={`sc-rank-row${row.tone ? ` is-picked side-${row.tone}` : ""}`}>
      <span className="sc-rank-pos tabular">{sorted.rankOf.get(row.player_id)}</span>
      <span className="sc-rank-name">
        <Link href={row.href}>{row.name}</Link>
        <small>{row.club}</small>
      </span>
      <span className="sc-rank-bars">
        <span className="sc-rank-bar is-x" title={`${short(xLabel)}: ${fmt(row.x)} (percentil ${row.px})`}>
          <span className="sc-rank-track">
            <span style={{ width: `${row.px}%` }} />
          </span>
          <b className="tabular">{fmt(row.x)}</b>
        </span>
        <span className="sc-rank-bar is-y" title={`${short(yLabel)}: ${fmt(row.y)} (percentil ${row.py})`}>
          <span className="sc-rank-track">
            <span style={{ width: `${row.py}%` }} />
          </span>
          <b className="tabular">{fmt(row.y)}</b>
        </span>
      </span>
      <span className="sc-rank-score tabular" title="Média dos percentis">
        {Math.round(row.combined)}
      </span>
      <button
        type="button"
        className="sc-rank-add"
        onClick={() => onHighlight(row.player_id)}
        disabled={Boolean(row.tone)}
        aria-label={row.tone ? `${row.name} já em destaque` : `Destacar ${row.name}`}
      >
        <i className={`fa-solid ${row.tone ? "fa-check" : "fa-plus"}`} aria-hidden />
      </button>
    </li>
  );

  return (
    <div className="sc-alt sc-rank">
      <header className="sc-alt-head">
        <div className="sc-rank-legend">
          <span className="is-x">
            <i /> {short(xLabel)}
          </span>
          <span className="is-y">
            <i /> {short(yLabel)}
          </span>
          <span className="sc-rank-legend-note">barra = percentil no grupo · número = valor real</span>
        </div>
        <div className="sc-seg" role="group" aria-label="Ordenar ranking">
          {(
            [
              ["combined", "Os dois"],
              ["x", short(xLabel)],
              ["y", short(yLabel)],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" className={sortBy === key ? "is-on" : ""} onClick={() => setSortBy(key)}>
              {label}
            </button>
          ))}
        </div>
      </header>
      <ol className="sc-rank-list">
        {sorted.top.map(renderRow)}
        {sorted.extra.length ? <li className="sc-rank-sep">Seus destaques</li> : null}
        {sorted.extra.map(renderRow)}
      </ol>
      {rows.length > limit ? (
        <button type="button" className="sc-rank-more" onClick={() => setLimit((value) => value + 20)}>
          Mostrar mais ({rows.length - limit})
        </button>
      ) : null}
    </div>
  );
}

/** Quatro grupos: quem está acima/abaixo da média em cada eixo. */
export function ScatterQuadrants({ points, avgX, avgY, highlights, xLabel, yLabel, quads, onHighlight }: Props) {
  const rows = useRows(points, highlights);
  const xs = short(xLabel);
  const ys = short(yLabel);
  const groups = useMemo(() => {
    const pick = (fx: boolean, fy: boolean) =>
      rows
        .filter((row) => row.x >= avgX === fx && row.y >= avgY === fy)
        .sort((a, b) => b.combined - a.combined);
    return [
      { key: "tl", title: quads?.tl ?? `Só ${ys}`, hint: `${ys} alto · ${xs} baixo`, rows: pick(false, true) },
      { key: "tr", title: quads?.tr ?? "Fortes nos dois", hint: `Acima da média nos dois`, rows: pick(true, true) },
      { key: "bl", title: quads?.bl ?? "Abaixo nos dois", hint: `Abaixo da média nos dois`, rows: pick(false, false) },
      { key: "br", title: quads?.br ?? `Só ${xs}`, hint: `${xs} alto · ${ys} baixo`, rows: pick(true, false) },
    ];
  }, [rows, avgX, avgY, quads, xs, ys]);

  return (
    <div className="sc-alt sc-quads">
      <div className="sc-quads-axis is-y" aria-hidden>
        ↑ {ys}
      </div>
      <div className="sc-quads-grid">
        {groups.map((group) => (
          <section key={group.key} className={`sc-quad q-${group.key}`}>
            <header>
              <h3>{group.title}</h3>
              <span className="sc-quad-count tabular">{group.rows.length}</span>
            </header>
            <p className="sc-quad-hint">{group.hint}</p>
            <ul>
              {group.rows.slice(0, 8).map((row) => (
                <li key={row.player_id} className={row.tone ? `is-picked side-${row.tone}` : undefined}>
                  <button type="button" onClick={() => onHighlight(row.player_id)} title="Destacar no gráfico">
                    <span>{row.name}</span>
                    <small className="tabular">
                      {fmt(row.x)} | {fmt(row.y)}
                    </small>
                  </button>
                </li>
              ))}
              {group.rows
                .slice(8)
                .filter((row) => row.tone)
                .map((row) => (
                  <li key={row.player_id} className={`is-picked side-${row.tone}`}>
                    <button type="button" onClick={() => onHighlight(row.player_id)}>
                      <span>{row.name}</span>
                      <small className="tabular">
                        {fmt(row.x)} | {fmt(row.y)}
                      </small>
                    </button>
                  </li>
                ))}
            </ul>
            {group.rows.length > 8 ? <p className="sc-quad-more">+{group.rows.length - 8} atletas</p> : null}
          </section>
        ))}
      </div>
      <div className="sc-quads-axis is-x" aria-hidden>
        {xs} →
      </div>
    </div>
  );
}
