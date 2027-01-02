"use client";

import { useMemo } from "react";
import type { AdvancedBlockView, AdvancedRowView } from "@/lib/advancedStats";
import { StatWindow } from "./ScoutStatsSections";

type Tier = "elite" | "high" | "mid" | "low";

function tierOf(pct: number): Tier {
  if (pct >= 90) return "elite";
  if (pct >= 70) return "high";
  if (pct >= 30) return "mid";
  return "low";
}

const TIER_LABEL: Record<Tier, string> = {
  elite: "Elite",
  high: "Acima da média",
  mid: "Na média",
  low: "Abaixo da média",
};

function PctPill({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="dados-pct is-empty">—</span>;
  const value = Math.round(pct);
  return <span className={`dados-pct is-${tierOf(value)}`}>{value}</span>;
}

/** Linha da régua: nome, pirulito de 0 ao percentil (cor da faixa) e o valor. */
function Row({ row }: { row: AdvancedRowView }) {
  const pct = row.percentile != null ? Math.max(0, Math.min(100, row.percentile)) : null;
  const tier = pct != null ? tierOf(pct) : null;
  return (
    <div className={`dados-rule-row${pct == null ? " is-empty" : ""}`}>
      <div className="dados-rule-label">
        <span className="dados-rule-name">
          {row.label}
          <span className="stat-info" tabIndex={0} aria-label={row.help}>
            <i className="fa-solid fa-circle-info" aria-hidden="true" />
            <span className="stat-info-bubble" role="tooltip">
              {row.help}
            </span>
          </span>
        </span>
        {row.note ? <span className="dados-rule-note">{row.note}</span> : null}
      </div>
      <div className="dados-rule-track" aria-label={pct != null ? `Percentil ${Math.round(pct)}` : "Sem amostra"}>
        {pct != null ? (
          <>
            <span className={`dados-rule-stem is-${tier}`} style={{ width: `${pct}%` }} />
            <span className={`dados-rule-dot is-${tier}`} style={{ left: `${pct}%` }}>
              {Math.round(pct)}
            </span>
          </>
        ) : (
          <span className="dados-rule-none">sem amostra</span>
        )}
      </div>
      <span className="dados-rule-value tabular">{row.value ?? "—"}</span>
    </div>
  );
}

function blockAverage(block: AdvancedBlockView): number | null {
  const values = block.rows.map((row) => row.percentile).filter((pct): pct is number => pct != null);
  return values.length ? values.reduce((sum, pct) => sum + pct, 0) / values.length : null;
}

function Block({ block }: { block: AdvancedBlockView }) {
  const avg = blockAverage(block);
  return (
    <section className="dados-block" aria-label={block.title}>
      <header className="dados-block-head">
        <h4>
          <i className={`fa-solid ${block.icon}`} aria-hidden="true" /> {block.title}
        </h4>
        {avg != null ? (
          <span className="dados-block-avg" title="Média dos percentis do bloco">
            média <PctPill pct={avg} />
          </span>
        ) : null}
      </header>
      <div className="dados-rule">
        <div className="dados-rule-axis" aria-hidden="true">
          <span />
          <span className="dados-rule-ticks">
            <span style={{ left: "0%" }}>0</span>
            <span style={{ left: "50%" }}>50</span>
            <span style={{ left: "100%" }}>100</span>
          </span>
          <span className="dados-rule-axis-value">valor</span>
        </div>
        {block.rows.map((row) => (
          <Row key={row.label} row={row} />
        ))}
      </div>
    </section>
  );
}

/** Esquerda = primeira metade da lista (por altura estimada em linhas), direita = o resto. */
function splitColumns(blocks: AdvancedBlockView[]): AdvancedBlockView[][] {
  const size = (block: AdvancedBlockView) => block.rows.length + 2.5;
  const total = blocks.reduce((sum, block) => sum + size(block), 0);
  const left: AdvancedBlockView[] = [];
  let acc = 0;
  for (const block of blocks) {
    if (left.length && acc + size(block) / 2 > total / 2) break;
    left.push(block);
    acc += size(block);
  }
  const right = blocks.slice(left.length);
  return right.length ? [left, right] : [left];
}

type Props = {
  blocks: AdvancedBlockView[];
  playerName: string;
  club?: string | null;
  leagueName: string;
  season: string;
  onClose: () => void;
};

/** Popup "Dados avançados": blocos de coordenadas + stats premium da linha, escolhidos para a posição. */
export function AdvancedStatsModal({ blocks, playerName, club, leagueName, season, onClose }: Props) {
  const { strong, weak } = useMemo(() => {
    const seen = new Set<string>();
    const rows = blocks
      .flatMap((block) => block.rows.map((row) => ({ ...row, block: block.title })))
      .filter((row) => row.percentile != null && !seen.has(row.label) && seen.add(row.label));
    const sorted = [...rows].sort((a, b) => b.percentile! - a.percentile!);
    return {
      strong: sorted.filter((row) => row.percentile! >= 75).slice(0, 4),
      weak: sorted
        .filter((row) => row.percentile! <= 25)
        .reverse()
        .slice(0, 3),
    };
  }, [blocks]);

  return (
    <StatWindow title="Dados avançados" onClose={onClose}>
      <div className="dados-modal">
        <header className="dados-modal-head">
          <div>
            <p className="dados-modal-player">{playerName}</p>
            <p className="dados-modal-meta">
              {club ? `${club} · ` : null}
              {leagueName} {season}
            </p>
          </div>
          <div className="dados-modal-legend" aria-label="Escala de percentil">
            <span className="dados-modal-chip">
              <i className="fa-solid fa-gem" aria-hidden="true" /> Premium
            </span>
            {(["elite", "high", "mid", "low"] as Tier[]).map((tier) => (
              <span key={tier} className="dados-legend-item">
                <span className={`dados-legend-dot is-${tier}`} /> {TIER_LABEL[tier]}
              </span>
            ))}
          </div>
        </header>

        {strong.length || weak.length ? (
          <div className="dados-highlights">
            {strong.length ? (
              <div className="dados-highlight-group">
                <p className="dados-highlight-title is-up">
                  <i className="fa-solid fa-arrow-trend-up" aria-hidden="true" /> Destaques
                </p>
                <div className="dados-highlight-list">
                  {strong.map((row) => (
                    <div key={row.label} className="dados-highlight">
                      <PctPill pct={row.percentile} />
                      <span className="dados-highlight-text">
                        <span className="dados-highlight-label">{row.label}</span>
                        <span className="dados-highlight-sub">{row.block}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {weak.length ? (
              <div className="dados-highlight-group">
                <p className="dados-highlight-title is-down">
                  <i className="fa-solid fa-arrow-trend-down" aria-hidden="true" /> Pontos de atenção
                </p>
                <div className="dados-highlight-list">
                  {weak.map((row) => (
                    <div key={row.label} className="dados-highlight">
                      <PctPill pct={row.percentile} />
                      <span className="dados-highlight-text">
                        <span className="dados-highlight-label">{row.label}</span>
                        <span className="dados-highlight-sub">{row.block}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Duas colunas montadas aqui (sem multicoluna do CSS, que some em alguns navegadores):
            cada bloco vai para a coluna mais baixa, na ordem da lista. */}
        <div className="dados-modal-grid">
          {splitColumns(blocks).map((column, index) => (
            <div key={index} className="dados-modal-col">
              {column.map((block) => (
                <Block key={block.title} block={block} />
              ))}
            </div>
          ))}
        </div>

        <p className="dados-modal-source">
          Valores por 90 minutos quando indicado · percentil contra a mesma posição na liga (450+ min)
        </p>
      </div>
    </StatWindow>
  );
}
