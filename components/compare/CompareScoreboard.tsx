"use client";

import { useMemo, useState } from "react";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { buildCompareAnalysis, type CompareEntry, type CompareSection } from "@/lib/compareAnalysis";
import { formatRating, playerInitials } from "@/lib/scoutTheme";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

type Props = {
  players: PlayerProfile[];
  family: PositionFamily;
};

function pct(score: number | null | undefined): number {
  return Math.max(0, Math.min(100, score ?? 0));
}

function Avatar({ entry }: { entry: CompareEntry }) {
  return (
    <span className={`cmp-avatar side-${entry.side}`}>
      {entry.photo ? (
        <PlayerPhoto src={entry.photo} alt="" />
      ) : (
        <span className="cmp-avatar-initials">{playerInitials(entry.name)}</span>
      )}
    </span>
  );
}

/** Linha espelhada: barra do atleta 1 cresce para a esquerda, do atleta 2 para a direita. */
function MirrorRow({
  label,
  scores,
  leader,
  entries,
  strong,
  tally,
}: {
  label: string;
  scores: (number | null)[];
  leader: number | null;
  entries: CompareEntry[];
  strong?: boolean;
  tally?: number[];
}) {
  const [a, b] = scores;
  return (
    <div className={`cmp-mirror${strong ? " is-section" : ""}`}>
      <span className={`cmp-mirror-val side-a${leader === 0 ? " is-win" : ""}`}>{a != null ? Math.round(a) : "—"}</span>
      <span className="cmp-mirror-track is-left">
        <span className={`cmp-mirror-fill side-a${leader === 0 ? " is-win" : ""}`} style={{ width: `${pct(a)}%` }} />
      </span>
      <span className="cmp-mirror-label">
        {label}
        {tally ? (
          <em className="cmp-mirror-tally">
            <b className="side-a">{tally[0]}</b>–<b className="side-b">{tally[1]}</b>
          </em>
        ) : null}
        {!strong && leader == null ? <em className="cmp-mirror-tie">empate</em> : null}
      </span>
      <span className="cmp-mirror-track is-right">
        <span className={`cmp-mirror-fill side-b${leader === 1 ? " is-win" : ""}`} style={{ width: `${pct(b)}%` }} />
      </span>
      <span className={`cmp-mirror-val side-b${leader === 1 ? " is-win" : ""}`}>{b != null ? Math.round(b) : "—"}</span>
      <span className="sr-only">
        {entries[0]?.short} {a != null ? Math.round(a) : "sem dado"}, {entries[1]?.short} {b != null ? Math.round(b) : "sem dado"}
      </span>
    </div>
  );
}

/** Linha para 3 atletas: uma mini barra por atleta. */
function TripleRow({
  label,
  scores,
  leader,
  entries,
  strong,
}: {
  label: string;
  scores: (number | null)[];
  leader: number | null;
  entries: CompareEntry[];
  strong?: boolean;
}) {
  return (
    <div className={`cmp-triple${strong ? " is-section" : ""}`}>
      <span className="cmp-triple-label">
        {label}
        {!strong && leader == null ? <em className="cmp-mirror-tie">empate</em> : null}
      </span>
      <span className="cmp-triple-bars">
        {entries.map((entry, index) => (
          <span key={entry.id} className={`cmp-triple-bar side-${entry.side}${leader === index ? " is-win" : ""}`}>
            <span className="cmp-triple-track">
              <span className="cmp-mirror-fill" style={{ width: `${pct(scores[index])}%` }} />
            </span>
            <b>{scores[index] != null ? Math.round(scores[index]!) : "—"}</b>
          </span>
        ))}
      </span>
    </div>
  );
}

export function CompareScoreboard({ players, family }: Props) {
  const analysis = useMemo(() => buildCompareAnalysis(players, family), [players, family]);
  const { entries, sections, attributeWins, attributeTies, attributeTotal, story } = analysis;
  const [onlyGaps, setOnlyGaps] = useState(false);
  const duo = entries.length === 2;

  if (!attributeTotal) {
    return (
      <section className="cmp-board player-card">
        <h2 className="section-label">Placar do confronto</h2>
        <p className="cmp-board-empty">Dados insuficientes para comparar estes atletas.</p>
      </section>
    );
  }

  const totalWins = attributeWins.reduce((sum, wins) => sum + wins, 0) + attributeTies || 1;
  const visibleAttrs = (section: CompareSection) =>
    onlyGaps ? section.attributes.filter((attr) => attr.leader != null && attr.margin >= 10) : section.attributes;

  return (
    <section className="cmp-board player-card" aria-label="Placar do confronto">
      {/* ── Placar ─────────────────────────────────────────── */}
      <div className={`cmp-hero${duo ? "" : " is-triple"}`}>
        {entries.map((entry, index) => {
          const isLeader = analysis.overallLeader === index;
          const side = (
            <div key={entry.id} className={`cmp-hero-side side-${entry.side}${isLeader ? " is-leader" : ""}`}>
              <Avatar entry={entry} />
              <div className="cmp-hero-id">
                <strong>
                  {entry.short}
                  {isLeader ? <i className="fa-solid fa-crown" aria-label="Vence o confronto" /> : null}
                </strong>
                <span>
                  {entry.club} · nota {formatRating(entry.rating)}
                </span>
              </div>
              <b className="cmp-hero-score tabular">{attributeWins[index]}</b>
            </div>
          );
          if (duo && index === 1) {
            return [
              <div key="vs" className="cmp-hero-vs" aria-hidden>
                ×
              </div>,
              side,
            ];
          }
          return side;
        })}
      </div>

      <div className="cmp-tug" aria-hidden>
        {entries.map((entry, index) =>
          attributeWins[index] ? (
            <span
              key={entry.id}
              className={`cmp-tug-seg side-${entry.side}`}
              style={{ width: `${(attributeWins[index]! / totalWins) * 100}%` }}
            />
          ) : null,
        )}
        {attributeTies ? (
          <span className="cmp-tug-seg is-tie" style={{ width: `${(attributeTies / totalWins) * 100}%` }} />
        ) : null}
      </div>
      <p className="cmp-tug-caption">
        Atributos vencidos de {attributeTotal}
        {attributeTies ? ` · ${attributeTies} ${attributeTies === 1 ? "empate" : "empates"}` : ""}
      </p>

      {/* ── Leitura ────────────────────────────────────────── */}
      <div className="cmp-verdict">
        <p className="cmp-verdict-main">{story.verdict}</p>
        {story.rating ? <p className="cmp-verdict-sub">{story.rating}</p> : null}
      </div>

      <div className={`cmp-strengths${duo ? "" : " is-triple"}`}>
        {story.strengths.map((strength) => {
          const entry = entries[strength.index]!;
          return (
            <article key={entry.id} className={`cmp-strength side-${entry.side}`}>
              <h3>
                <span className="cmp-dot" /> Onde {entry.short} é melhor
              </h3>
              {strength.items.length ? (
                <ul>
                  {strength.items.map((item) => (
                    <li key={item.label}>
                      <span>{item.label}</span>
                      <b className="tabular">+{Math.round(item.margin)}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="cmp-strength-none">Não vence nenhum atributo com folga.</p>
              )}
              {strength.sections.length ? (
                <p className="cmp-strength-blocks">
                  Lidera: {strength.sections.join(", ")}
                </p>
              ) : null}
            </article>
          );
        })}
      </div>

      {story.attention || story.notes.length ? (
        <ul className="cmp-notes">
          {story.attention ? (
            <li className="is-warn">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden /> {story.attention}
            </li>
          ) : null}
          {story.notes.map((note) => (
            <li key={note}>
              <i className="fa-solid fa-circle-info" aria-hidden /> {note}
            </li>
          ))}
        </ul>
      ) : null}

      {/* ── Atributo a atributo ────────────────────────────── */}
      <div className="cmp-detail">
        <header className="cmp-detail-head">
          <h3>Atributo a atributo</h3>
          <span className="cmp-detail-legend">Percentil na posição (0–100) · cor cheia = quem vence</span>
          <button
            type="button"
            className={`cmp-detail-toggle${onlyGaps ? " is-on" : ""}`}
            aria-pressed={onlyGaps}
            onClick={() => setOnlyGaps((value) => !value)}
          >
            {onlyGaps ? "Mostrar todos" : "Só diferenças grandes"}
          </button>
        </header>

        {duo ? (
          <div className="cmp-mirror-head" aria-hidden>
            <span className="side-a">{entries[0]!.short}</span>
            <span className="side-b">{entries[1]!.short}</span>
          </div>
        ) : (
          <div className="cmp-triple-head" aria-hidden>
            {entries.map((entry) => (
              <span key={entry.id} className={`side-${entry.side}`}>
                <span className="cmp-dot" /> {entry.short}
              </span>
            ))}
          </div>
        )}

        {sections.map((section) => {
          const attrs = visibleAttrs(section);
          if (onlyGaps && !attrs.length) return null;
          return (
            <div key={section.title} className="cmp-group">
              {duo ? (
                <MirrorRow
                  label={section.title}
                  scores={section.scores}
                  leader={section.leader}
                  entries={entries}
                  strong
                  tally={section.wins}
                />
              ) : (
                <TripleRow label={section.title} scores={section.scores} leader={section.leader} entries={entries} strong />
              )}
              {/* Bloco de um atributo só: a linha do bloco já mostra tudo. */}
              {(section.attributes.length > 1 ? attrs : []).map((attr) =>
                duo ? (
                  <MirrorRow key={attr.label} label={attr.label} scores={attr.scores} leader={attr.leader} entries={entries} />
                ) : (
                  <TripleRow key={attr.label} label={attr.label} scores={attr.scores} leader={attr.leader} entries={entries} />
                ),
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
