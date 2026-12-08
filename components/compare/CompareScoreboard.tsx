"use client";

import { useMemo } from "react";
import { buildCompareAnalysis } from "@/lib/compareAnalysis";
import { formatRating } from "@/lib/scoutTheme";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

type Props = {
  players: PlayerProfile[];
  family: PositionFamily;
};

export function CompareScoreboard({ players, family }: Props) {
  const analysis = useMemo(() => buildCompareAnalysis(players, family), [players, family]);
  const { entries, sections, attributeWins, attributeTies, attributeTotal } = analysis;

  if (!attributeTotal) {
    return (
      <section className="cmp-sb player-card">
        <h2 className="section-label">Resumo</h2>
        <p className="cmp-sb-empty">Dados insuficientes para comparar estes atletas.</p>
      </section>
    );
  }

  const segments = [
    ...entries.map((entry, index) => ({ key: entry.side, side: entry.side, value: attributeWins[index]! })),
    { key: "tie", side: "tie", value: attributeTies },
  ].filter((segment) => segment.value > 0);

  return (
    <section className="cmp-sb player-card" aria-label="Resumo da comparação">
      <div className="cmp-sb-head">
        <h2 className="section-label">Placar da comparação</h2>
        <span className="cmp-sb-total">{attributeTotal} atributos analisados</span>
      </div>

      <div className="cmp-sb-scoreboard">
        {entries.map((entry, index) => {
          const isLeader = analysis.overallLeader === index;
          return (
            <div key={entry.id} className={`cmp-sb-player side-${entry.side}${isLeader ? " is-leader" : ""}`}>
              <span className="cmp-sb-player-name">
                {entry.short}
                {isLeader ? <i className="fa-solid fa-crown" aria-label="Líder da comparação" /> : null}
              </span>
              <strong className="cmp-sb-player-wins tabular">{attributeWins[index]}</strong>
              <span className="cmp-sb-player-caption">atributos vencidos</span>
              <span className="cmp-sb-player-meta tabular">
                {analysis.sectionWins[index]} de {sections.length} blocos · nota {formatRating(entry.rating)}
              </span>
            </div>
          );
        })}
      </div>

      <div
        className="cmp-sb-split"
        role="img"
        aria-label={`Atributos vencidos: ${entries
          .map((entry, index) => `${entry.short} ${attributeWins[index]}`)
          .join(", ")}, empates ${attributeTies}`}
      >
        {segments.map((segment) => (
          <span
            key={segment.key}
            className={`cmp-sb-split-seg seg-${segment.side}`}
            style={{ flexGrow: segment.value }}
            title={segment.side === "tie" ? `${segment.value} empates` : undefined}
          >
            {segment.value}
          </span>
        ))}
      </div>
      {attributeTies ? (
        <p className="cmp-sb-legend">
          <span className="cmp-sb-dot seg-tie" /> {attributeTies} {attributeTies === 1 ? "empate" : "empates"} (diferença
          pequena demais para decidir)
        </p>
      ) : null}

      <div className="cmp-sb-blocks">
        {sections.map((section) => (
          <article key={section.title} className="cmp-sb-block">
            <header className="cmp-sb-block-head">
              <h3>{section.title}</h3>
              <span className="cmp-sb-block-tally tabular">
                {section.wins.map((wins, index) => (
                  <b key={entries[index]!.id} className={`side-${entries[index]!.side}`}>
                    {wins}
                    {index < section.wins.length - 1 ? <i> – </i> : null}
                  </b>
                ))}
              </span>
            </header>

            <div className="cmp-sb-bars">
              {entries.map((entry, index) => {
                const score = section.scores[index];
                const won = section.leader === index;
                return (
                  <div key={entry.id} className={`cmp-sb-bar side-${entry.side}${won ? " is-winner" : ""}`}>
                    <span className="cmp-sb-bar-name">{entry.short}</span>
                    <span className="cmp-sb-bar-track">
                      <span className="cmp-sb-bar-fill" style={{ width: `${Math.max(2, Math.min(100, score ?? 0))}%` }} />
                    </span>
                    <span className="cmp-sb-bar-value tabular">{score != null ? Math.round(score) : "—"}</span>
                  </div>
                );
              })}
            </div>

            <ul className="cmp-sb-attrs">
              {section.attributes.map((attr) => (
                <li
                  key={attr.label}
                  className={attr.leader == null ? "is-tie" : `side-${entries[attr.leader]!.side}`}
                  title={attr.scores
                    .map((score, index) => `${entries[index]!.short}: ${score != null ? Math.round(score) : "—"}`)
                    .join(" · ")}
                >
                  <i aria-hidden="true" />
                  <span>{attr.label}</span>
                  <em className="tabular">
                    {attr.leader == null ? "empate" : `${entries[attr.leader]!.short.split(" ")[0]} +${Math.round(attr.margin)}`}
                  </em>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      <div className="cmp-sb-story">
        <h3 className="section-label-sm">Leitura do confronto</h3>
        {analysis.paragraphs.map((text, index) => (
          <p key={index} className={index === 0 ? "is-lead" : undefined}>
            {text}
          </p>
        ))}
      </div>
    </section>
  );
}
