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
  if (pct == null) return <span className="adv-pct is-empty">—</span>;
  const value = Math.round(pct);
  return <span className={`adv-pct is-${tierOf(value)}`}>{value}</span>;
}

/** Linha da régua: nome, pirulito de 0 ao percentil (cor da faixa) e o valor. */
function Row({ row }: { row: AdvancedRowView }) {
  const pct = row.percentile != null ? Math.max(0, Math.min(100, row.percentile)) : null;
  const tier = pct != null ? tierOf(pct) : null;
  return (
    <div className={`adv-rule-row${pct == null ? " is-empty" : ""}`}>
      <div className="adv-rule-label">
        <span className="adv-rule-name">
          {row.label}
          <span className="stat-info" tabIndex={0} aria-label={row.help}>
            <i className="fa-solid fa-circle-info" aria-hidden="true" />
            <span className="stat-info-bubble" role="tooltip">
              {row.help}
            </span>
          </span>
        </span>
        {row.note ? <span className="adv-rule-note">{row.note}</span> : null}
      </div>
      <div className="adv-rule-track" aria-label={pct != null ? `Percentil ${Math.round(pct)}` : "Sem amostra"}>
        {pct != null ? (
          <>
            <span className={`adv-rule-stem is-${tier}`} style={{ width: `${pct}%` }} />
            <span className={`adv-rule-dot is-${tier}`} style={{ left: `${pct}%` }}>
              {Math.round(pct)}
            </span>
          </>
        ) : (
          <span className="adv-rule-none">sem amostra</span>
        )}
      </div>
      <span className="adv-rule-value tabular">{row.value ?? "—"}</span>
    </div>
  );
}

function blockAverage(block: AdvancedBlockView): number | null {
  const values = block.rows.map((row) => row.percentile).filter((pct): pct is number => pct != null);
  return values.length ? values.reduce((sum, pct) => sum + pct, 0) / values.length : null;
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
      <div className="adv-modal">
        <header className="adv-modal-head">
          <div>
            <p className="adv-modal-player">{playerName}</p>
            <p className="adv-modal-meta">
              {club ? `${club} · ` : null}
              {leagueName} {season}
            </p>
          </div>
          <div className="adv-modal-legend" aria-label="Escala de percentil">
            <span className="adv-modal-chip">
              <i className="fa-solid fa-gem" aria-hidden="true" /> Premium
            </span>
            {(["elite", "high", "mid", "low"] as Tier[]).map((tier) => (
              <span key={tier} className="adv-legend-item">
                <span className={`adv-legend-dot is-${tier}`} /> {TIER_LABEL[tier]}
              </span>
            ))}
          </div>
        </header>

        {strong.length || weak.length ? (
          <div className="adv-highlights">
            {strong.length ? (
              <div className="adv-highlight-group">
                <p className="adv-highlight-title is-up">
                  <i className="fa-solid fa-arrow-trend-up" aria-hidden="true" /> Destaques
                </p>
                <div className="adv-highlight-list">
                  {strong.map((row) => (
                    <div key={row.label} className="adv-highlight">
                      <PctPill pct={row.percentile} />
                      <span className="adv-highlight-text">
                        <span className="adv-highlight-label">{row.label}</span>
                        <span className="adv-highlight-sub">{row.block}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {weak.length ? (
              <div className="adv-highlight-group">
                <p className="adv-highlight-title is-down">
                  <i className="fa-solid fa-arrow-trend-down" aria-hidden="true" /> Pontos de atenção
                </p>
                <div className="adv-highlight-list">
                  {weak.map((row) => (
                    <div key={row.label} className="adv-highlight">
                      <PctPill pct={row.percentile} />
                      <span className="adv-highlight-text">
                        <span className="adv-highlight-label">{row.label}</span>
                        <span className="adv-highlight-sub">{row.block}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="adv-modal-grid">
          {blocks.map((block) => {
            const avg = blockAverage(block);
            return (
              <section key={block.title} className="adv-block" aria-label={block.title}>
                <header className="adv-block-head">
                  <h4>
                    <i className={`fa-solid ${block.icon}`} aria-hidden="true" /> {block.title}
                  </h4>
                  {avg != null ? (
                    <span className="adv-block-avg" title="Média dos percentis do bloco">
                      média <PctPill pct={avg} />
                    </span>
                  ) : null}
                </header>
                <div className="adv-rule">
                  <div className="adv-rule-axis" aria-hidden="true">
                    <span />
                    <span className="adv-rule-ticks">
                      <span style={{ left: "0%" }}>0</span>
                      <span style={{ left: "50%" }}>50</span>
                      <span style={{ left: "100%" }}>100</span>
                    </span>
                    <span className="adv-rule-axis-value">valor</span>
                  </div>
                  {block.rows.map((row) => (
                    <Row key={row.label} row={row} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <p className="adv-modal-source">
          Coordenadas de passes, conduções, finalizações e ações defensivas do SofaScore · valores por 90 min quando
          indicado · percentil contra a mesma posição na liga (450+ min)
        </p>
      </div>
    </StatWindow>
  );
}
