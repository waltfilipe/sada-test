"use client";

import { useMemo, useState } from "react";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { buildCompareAnalysis, type CompareEntry, type CompareSection } from "@/lib/compareAnalysis";
import { familySectionStats, type FamilyStat } from "@/lib/scatterAxis";
import { formatRating, playerInitials } from "@/lib/scoutTheme";
import { SHOW_RATINGS } from "@/lib/ratingDisplay";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

type Props = {
  players: PlayerProfile[];
  family: PositionFamily;
  /** Algum atleta vem de outra liga: abre (e volta a abrir) em percentil. */
  preferPercentile?: boolean;
};

function pct(score: number | null | undefined): number {
  return Math.max(0, Math.min(100, score ?? 0));
}

/** Stats em que menos é melhor. */
const LOWER_IS_BETTER = new Set(["Erros Totais", "Faltas por 90"]);

function formatStat(stat: FamilyStat | undefined): string {
  if (!stat || stat.value == null) return "—";
  const v = stat.value;
  if (stat.kind === "efficiency") return `${Math.round(v)}%`;
  if (stat.kind === "score") return `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}`;
  if (stat.kind === "total") {
    return Number.isInteger(v) ? String(v) : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  const digits = Math.abs(v) >= 1 ? 1 : 2;
  return v.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function cleanLabel(label: string): string {
  return label.replace(/\/90$/, "");
}

/** Métricas de GPS (SofaScore) — mesma ordem e rótulos do popup de GPS da ficha. */
const GPS_METRICS = [
  { key: "kilometers_p90", label: "Distância total (km/90)" },
  { key: "top_speed", label: "Velocidade máxima (km/h)" },
  { key: "avg_top_speed", label: "Velocidade máxima média por jogo (km/h)" },
  { key: "sprints_p90", label: "Sprints/90" },
  { key: "running_km_p90", label: "Corrida (km/90)" },
  { key: "high_speed_km_p90", label: "Alta intensidade (km/90)" },
  { key: "sprinting_km_p90", label: "Sprint · distância (km/90)" },
] as const;

type GpsBlock = { rows: StatRow[]; pctRows: { label: string; scores: (number | null)[]; leader: number | null }[]; scores: (number | null)[]; leader: number | null; covered: number };

function leaderOf(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v != null);
  if (present.length < 2) return null;
  const best = Math.max(...present);
  return values.filter((v) => v === best).length === 1 ? values.indexOf(best) : null;
}

/** Bloco de GPS: valores reais e percentil na posição da própria liga (quem tem GPS). */
function gpsBlock(players: PlayerProfile[]): GpsBlock | null {
  const runs = players.map((player) => player.physical_run ?? null);
  const covered = runs.filter(Boolean).length;
  if (covered < 2) return null;
  const rows: StatRow[] = [];
  const pctRows: GpsBlock["pctRows"] = [];
  for (const metric of GPS_METRICS) {
    const values = runs.map((run) => (run ? (run[metric.key] as number | null | undefined) ?? null : null));
    if (!values.some((v) => v != null)) continue;
    const present = values.filter((v): v is number => v != null);
    const max = Math.max(...present.map((v) => Math.abs(v)), 0) || 1;
    rows.push({
      key: `gps:${metric.key}`,
      label: metric.label,
      stats: values.map((value) =>
        value == null ? undefined : { key: metric.key, label: metric.label, value, kind: "stat" as const, section: "GPS" },
      ),
      leader: leaderOf(values),
      widths: values.map((v) => (v == null ? 0 : (Math.abs(v) / max) * 100)),
    });
    const pcts = runs.map((run) => run?.percentiles?.[metric.key] ?? null);
    pctRows.push({ label: metric.label, scores: pcts, leader: leaderOf(pcts) });
  }
  const scores = runs.map((run) => {
    const vals = GPS_METRICS.map((m) => (m.key === "avg_top_speed" ? null : run?.percentiles?.[m.key])).filter((v): v is number => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  });
  return { rows, pctRows, scores, leader: leaderOf(scores), covered };
}

type StatRow = { key: string; label: string; stats: (FamilyStat | undefined)[]; leader: number | null; widths: number[] };

/** Todos os stats da posição, agrupados pelo bloco, com o vencedor de cada linha. */
function useStatRows(players: PlayerProfile[], family: PositionFamily): Map<string, StatRow[]> {
  return useMemo(() => {
    const perPlayer = players.map((player) => familySectionStats(player, family));
    const bySection = new Map<string, StatRow[]>();
    const seen = new Set<string>();
    for (const list of perPlayer) {
      for (const stat of list) {
        const id = `${stat.section}|${stat.key}`;
        // Chaves diferentes podem ter o mesmo rótulo (ex.: "Distribuição" e o sub "Passes").
        const labelId = `${stat.section}|${cleanLabel(stat.label).toLowerCase()}`;
        if (seen.has(id) || seen.has(labelId)) continue;
        seen.add(id);
        seen.add(labelId);
        const stats = perPlayer.map((rows) => rows.find((row) => row.key === stat.key && row.section === stat.section));
        const values = stats.map((item) => item?.value ?? null);
        const present = values.filter((v): v is number => v != null);
        const lower = LOWER_IS_BETTER.has(stat.key);
        let leader: number | null = null;
        if (present.length >= 2) {
          const best = lower ? Math.min(...present) : Math.max(...present);
          const winners = values.filter((v) => v === best).length;
          if (winners === 1) leader = values.indexOf(best);
        }
        const max = Math.max(...present.map((v) => Math.abs(v)), 0) || 1;
        const widths = values.map((v) => (v == null ? 0 : (Math.abs(v) / max) * 100));
        const row: StatRow = { key: stat.key, label: cleanLabel(stat.label), stats, leader, widths };
        const bucket = bySection.get(stat.section) ?? [];
        bucket.push(row);
        bySection.set(stat.section, bucket);
      }
    }
    return bySection;
  }, [players, family]);
}

type PctRow = { key: string; label: string; scores: (number | null)[]; leader: number | null; margin: number };

/**
 * As mesmas linhas de "Todos os stats", em percentil na posição (pool da liga+temporada
 * de cada atleta) — a leitura que vale entre ligas diferentes.
 */
function percentileRows(statRows: Map<string, StatRow[]>): Map<string, PctRow[]> {
  const out = new Map<string, PctRow[]>();
  for (const [section, rows] of statRows) {
    const list: PctRow[] = [];
    for (const row of rows) {
      const scores = row.stats.map((stat) => (stat?.percentile != null ? stat.percentile : null));
      const present = scores.filter((v): v is number => v != null);
      if (!present.length) continue;
      list.push({
        key: row.key,
        label: row.label,
        scores,
        leader: leaderOf(scores),
        margin: present.length >= 2 ? Math.max(...present) - Math.min(...present) : 0,
      });
    }
    if (list.length) out.set(section, list);
  }
  return out;
}

/** Linha de stat com valor real: barras relativas ao maior dos atletas na linha. */
function StatMirrorRow({ row, entries }: { row: StatRow; entries: CompareEntry[] }) {
  const [a, b] = row.stats;
  return (
    <div className="cmp-mirror is-stat">
      <span className={`cmp-mirror-val side-a${row.leader === 0 ? " is-win" : ""}`}>{formatStat(a)}</span>
      <span className="cmp-mirror-track is-left">
        <span className={`cmp-mirror-fill side-a${row.leader === 0 ? " is-win" : ""}`} style={{ width: `${row.widths[0]}%` }} />
      </span>
      <span className="cmp-mirror-label">
        {row.label}
        {LOWER_IS_BETTER.has(row.key) ? <em className="cmp-mirror-tie">menos é melhor</em> : null}
      </span>
      <span className="cmp-mirror-track is-right">
        <span className={`cmp-mirror-fill side-b${row.leader === 1 ? " is-win" : ""}`} style={{ width: `${row.widths[1]}%` }} />
      </span>
      <span className={`cmp-mirror-val side-b${row.leader === 1 ? " is-win" : ""}`}>{formatStat(b)}</span>
      <span className="sr-only">
        {entries[0]?.short} {formatStat(a)}, {entries[1]?.short} {formatStat(b)}
      </span>
    </div>
  );
}

function StatTripleRow({ row, entries }: { row: StatRow; entries: CompareEntry[] }) {
  return (
    <div className="cmp-triple is-stat">
      <span className="cmp-triple-label">
        {row.label}
        {LOWER_IS_BETTER.has(row.key) ? <em className="cmp-mirror-tie">menos é melhor</em> : null}
      </span>
      <span className="cmp-triple-bars">
        {entries.map((entry, index) => (
          <span key={entry.id} className={`cmp-triple-bar side-${entry.side}${row.leader === index ? " is-win" : ""}`}>
            <span className="cmp-triple-track">
              <span className="cmp-mirror-fill" style={{ width: `${row.widths[index]}%` }} />
            </span>
            <b>{formatStat(row.stats[index])}</b>
          </span>
        ))}
      </span>
    </div>
  );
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

export function CompareScoreboard({ players, family, preferPercentile = false }: Props) {
  const analysis = useMemo(() => buildCompareAnalysis(players, family), [players, family]);
  const { entries, sections, attributeWins, attributeTies, attributeTotal, story } = analysis;
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [mode, setMode] = useState<"stats" | "attrs">(preferPercentile ? "attrs" : "stats");
  // Atleta de outra liga entrou: valores reais não comparam ligas — liga o percentil.
  const [lastPrefer, setLastPrefer] = useState(preferPercentile);
  if (preferPercentile !== lastPrefer) {
    setLastPrefer(preferPercentile);
    if (preferPercentile) setMode("attrs");
  }
  const statRows = useStatRows(players.filter(Boolean).slice(0, 3), family);
  const pctRows = useMemo(() => percentileRows(statRows), [statRows]);
  const duo = entries.length === 2;
  const gps = useMemo(() => gpsBlock(players.filter(Boolean).slice(0, 3)), [players]);

  if (!attributeTotal) {
    return (
      <section className="cmp-board player-card">
        <h2 className="section-label">Placar do confronto</h2>
        <p className="cmp-board-empty">Dados insuficientes para comparar estes atletas.</p>
      </section>
    );
  }

  const totalWins = attributeWins.reduce((sum, wins) => sum + wins, 0) + attributeTies || 1;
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
                  {entry.club}
                  {SHOW_RATINGS ? ` · nota ${formatRating(entry.rating)}` : ""}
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
        {SHOW_RATINGS && story.rating ? <p className="cmp-verdict-sub">{story.rating}</p> : null}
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
          <h3>Comparação completa</h3>
          <span className="cmp-detail-legend">
            {mode === "stats"
              ? "Valores reais (por 90 min, % ou total da temporada) · destaque = quem vence"
              : "Percentil na posição (0–100) · destaque = quem vence"}
          </span>
          <div className="cmp-seg" role="group" aria-label="O que comparar">
            <button type="button" className={mode === "stats" ? "is-on" : ""} onClick={() => setMode("stats")}>
              Todos os stats
            </button>
            <button type="button" className={mode === "attrs" ? "is-on" : ""} onClick={() => setMode("attrs")}>
              Atributos (percentil)
            </button>
          </div>
          {mode === "attrs" ? (
            <button
              type="button"
              className={`cmp-detail-toggle${onlyGaps ? " is-on" : ""}`}
              aria-pressed={onlyGaps}
              onClick={() => setOnlyGaps((value) => !value)}
            >
              {onlyGaps ? "Mostrar todos" : "Só diferenças grandes"}
            </button>
          ) : null}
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
          const stats = statRows.get(section.title) ?? [];
          const pcts = (pctRows.get(section.title) ?? []).filter(
            (row) => !onlyGaps || (row.leader != null && row.margin >= 10),
          );
          if (mode === "attrs" && onlyGaps && !pcts.length) return null;
          if (mode === "stats" && !stats.length) return null;
          return (
            <div key={section.title} className="cmp-group">
              <div className="cmp-band">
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
              </div>
              {mode === "stats"
                ? stats.map((row) =>
                    duo ? (
                      <StatMirrorRow key={row.key} row={row} entries={entries} />
                    ) : (
                      <StatTripleRow key={row.key} row={row} entries={entries} />
                    ),
                  )
                : pcts.map((row) =>
                    duo ? (
                      <MirrorRow key={row.key} label={row.label} scores={row.scores} leader={row.leader} entries={entries} />
                    ) : (
                      <TripleRow key={row.key} label={row.label} scores={row.scores} leader={row.leader} entries={entries} />
                    ),
                  )}
            </div>
          );
        })}

        {gps ? (
          <div className="cmp-group cmp-group-gps">
            <div className="cmp-band">
              {duo ? (
                <MirrorRow label="Físico (GPS)" scores={gps.scores} leader={gps.leader} entries={entries} strong />
              ) : (
                <TripleRow label="Físico (GPS)" scores={gps.scores} leader={gps.leader} entries={entries} strong />
              )}
            </div>
            {mode === "stats"
              ? gps.rows.map((row) =>
                  duo ? (
                    <StatMirrorRow key={row.key} row={row} entries={entries} />
                  ) : (
                    <StatTripleRow key={row.key} row={row} entries={entries} />
                  ),
                )
              : gps.pctRows.map((row) =>
                  duo ? (
                    <MirrorRow key={row.label} label={row.label} scores={row.scores} leader={row.leader} entries={entries} />
                  ) : (
                    <TripleRow key={row.label} label={row.label} scores={row.scores} leader={row.leader} entries={entries} />
                  ),
                )}
            <p className="cmp-gps-note">
              GPS SofaScore · percentil contra a mesma posição na liga de cada atleta
              {gps.covered < entries.length ? " · — = sem GPS na temporada" : ""}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
