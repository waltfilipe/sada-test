"use client";

import { peerLevelLeagues } from "@/lib/peerSite";
import { gradeClass, gradeOf } from "@/lib/matchGrades";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClubLogo } from "@/components/ClubLogo";
import { clubSlug } from "@/lib/clubLogos";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { useLeague } from "@/components/LeagueProvider";
import { findAspect, flattenAspects, visibleSubMetrics } from "@/lib/aspectLookup";
import { crossingReading, crossingVolumePer90, formatPer90 } from "@/lib/crossingTendency";
import { statRowLabel } from "@/lib/seasonTotals";
import { centeredTendencyPosition } from "@/lib/tendencyScale";
import { FOULS_DRAWN_LABEL, statSectionsForFamily, withProgressionGroup } from "@/lib/aspectStatSections";
import { formatFoot } from "@/lib/feet";
import { getLeague, lowerLeagueOf } from "@/lib/leagues";
import type { SimilarPlayerHit } from "@/lib/crossLeagueSimilarity";
import { familyBySlug } from "@/lib/positions";
import { profileMetaForFamily } from "@/lib/profileMeta";
import { roleDesc, roleLabel, sortedRoles } from "@/lib/roles";
import { activeProfileKeys, archetypeGrade, archetypeRank, gradeApplies, profileAccent, sortedProfileShareRows } from "@/lib/profileShares";
import { isProjectionEligible, realisticProjection } from "@/lib/minuteProjection";
import { playerInitials } from "@/lib/scoutTheme";
import { badgeCatalogForFamily, playerStatBadges } from "@/lib/statBadges";
import {
  REPORT_COPY,
  localizeContract,
  localizeMarketValue,
  localizeSadaValue,
  localizeValue,
  ordinal,
  reportLocale,
  translateLabel,
  translateNationality,
  translateSection,
  type ReportLang,
} from "@/lib/reportI18n";
import { useLoading } from "@/components/LoadingProvider";
import { buildInsights, type Insight, type InsightDir } from "@/lib/reportInsights";
import type { FitRole, FitScheme } from "@/lib/tacticalFit";
import { PlayerHeatmap } from "./PlayerHeatmap";
import type {
  AspectItem,
  PlayerHeatmapData,
  PlayerPhysicalRun,
  PlayerProfile,
  PositionFamily,
  ProjectionRange,
  XProg,
} from "@/lib/types";

type ReportCopy = (typeof REPORT_COPY)[ReportLang];

type ReportLine = {
  label: string;
  /** Aspecto de origem (rótulo PT, estável entre idiomas). */
  aspect?: string;
  value: string;
  percentile: number | null;
  sub?: boolean;
  projectionValue?: string;
  projectionPercentile?: number | null;
  /** faixa provável (percentis 10–90% calibrados) da projeção */
  range?: ProjectionRange;
  projectionRange?: ProjectionRange;
};

type ReportBlock = {
  title: string | null;
  lines: ReportLine[];
};

type ReportSection = {
  title: string;
  /** Título PT da seção (estável entre idiomas) — chave da paleta do radar. */
  key?: string;
  tone: string;
  blocks: ReportBlock[];
};

function percentileOf(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) ? Math.round(value) : null;
}

function blocksFor(item: AspectItem, title: string, lang: ReportLang): ReportBlock[] {
  const copy = REPORT_COPY[lang];
  const blockTitle = translateLabel(title, lang);
  const subs = visibleSubMetrics(item);
  if (subs.length) {
    const lines = subs
      .map((sub) => ({
        aspect: title,
        label: translateLabel(statRowLabel(sub.label), lang),
        value: localizeValue(sub.display_value?.trim() || "—", lang),
        percentile: percentileOf(sub.percentile),
        range: sub.projection,
      }))
      .filter((line) => line.value !== "—" || line.percentile != null);
    return lines.length ? [{ title: blockTitle, lines }] : [];
  }

  const volumeValue = localizeValue(
    item.display_value?.trim() ||
      (item.certos_per90 != null ? item.certos_per90.toFixed(1).replace(".", ",") : "—"),
    lang,
  );
  const volumePercentile = percentileOf(item.percentile);
  const efficiency: ReportLine | null =
    item.efficiency_pct != null || item.efficiency_value
      ? {
          aspect: title,
          label: copy.efficiency,
          value: localizeValue(item.efficiency_value?.trim() || "—", lang),
          percentile: percentileOf(item.efficiency_pct),
          sub: true,
          range: item.efficiency_projection,
        }
      : null;

  if (!efficiency) {
    if (volumeValue === "—" && volumePercentile == null) return [];
    return [
      {
        title: null,
        lines: [
          {
            aspect: title,
            label: translateLabel(statRowLabel(title), lang),
            value: volumeValue,
            percentile: volumePercentile,
            range: item.projection,
          },
        ],
      },
    ];
  }
  const fouls = (item.extra_metrics ?? [])
    .filter((sub) => sub.label === FOULS_DRAWN_LABEL)
    .map((sub) => ({
      aspect: title,
      label: translateLabel(statRowLabel(sub.label), lang),
      value: localizeValue(sub.display_value?.trim() || "—", lang),
      percentile: percentileOf(sub.percentile),
      sub: true,
    }));
  return [
    {
      title: blockTitle,
      lines: [
        { aspect: title, label: copy.per90, value: volumeValue, percentile: volumePercentile, range: item.projection },
        efficiency,
        ...fouls,
      ],
    },
  ];
}

function reportSections(player: PlayerProfile, lang: ReportLang): ReportSection[] {
  const all = flattenAspects(player);
  const sections: ReportSection[] = [];
  for (const section of statSectionsForFamily(player.position_family)) {
    const blocks: ReportBlock[] = [];
    const items = section.labels.map((label) => [label, withProgressionGroup(findAspect(all, label), all)] as const);
    // Métrica avulsa que já aparece como linha de um grupo da seção (ex.: "Gols" e "Gols e xG · Gols") sai do PDF.
    const groupedLines = new Set(
      items.flatMap(([, item]) => (item?.sub_metrics ?? []).map((sub) => `${sub.label}|${sub.display_value ?? ""}`)),
    );
    for (const [label, item] of items) {
      if (!item) continue;
      if (!item.sub_metrics?.length && groupedLines.has(`${item.label}|${item.display_value ?? ""}`)) continue;
      const title = label === "Conduções Progressivas" ? "Progressão" : label;
      blocks.push(...blocksFor(item, title, lang));
    }
    if (blocks.length) sections.push({ title: translateSection(section.title, lang), key: section.title, tone: section.tone, blocks });
  }
  return sections;
}

function lineKey(section: string, block: string | null, label: string): string {
  return `${section}::${block ?? ""}::${label}`;
}

/** Overlay starter-minute projection on the observed lines. Same label, lighter figure. */
function applyProjection(base: ReportSection[], projected: ReportSection[]): ReportSection[] {
  const lookup = new Map<string, ReportLine>();
  for (const section of projected) {
    for (const block of section.blocks) {
      for (const line of block.lines) lookup.set(lineKey(section.title, block.title, line.label), line);
    }
  }
  return base.map((section) => ({
    ...section,
    blocks: section.blocks.map((block) => ({
      ...block,
      lines: block.lines.map((line) => {
        const hit = lookup.get(lineKey(section.title, block.title, line.label));
        if (!hit) return line;
        if (hit.value === line.value && hit.percentile === line.percentile && !hit.range) return line;
        return {
          ...line,
          projectionValue: hit.value,
          projectionPercentile: hit.percentile,
          projectionRange: hit.range,
        };
      }),
    })),
  }));
}

/** Rough printed height of a section, in table rows. */
function sectionWeight(section: ReportSection): number {
  return section.blocks.reduce(
    (total, block, index) => total + block.lines.length + (block.title ? 1.1 : 0) + (index === 0 ? 0.7 : 0.4),
    2.2,
  );
}

/** Masonry keeping reading order: each section goes to the shortest column. Light positions get two wider columns. */
function sectionColumns(sections: ReportSection[]): { columns: ReportSection[][]; density: string } {
  const total = sections.reduce((sum, section) => sum + sectionWeight(section), 0);
  const count = total < 42 ? 2 : 3;
  const columns: ReportSection[][] = Array.from({ length: count }, () => []);
  const heights = Array(count).fill(0);
  for (const section of sections) {
    const target = heights.indexOf(Math.min(...heights));
    columns[target].push(section);
    heights[target] += sectionWeight(section);
  }
  // Spare page height goes into row spacing; the thresholds are in table rows of the tallest column.
  const tallest = Math.max(...heights);
  const density = tallest <= 20 ? "is-roomy" : tallest <= 27 ? "is-comfy" : "";
  return { columns: columns.filter((column) => column.length), density };
}

function formatIso(iso: string | null | undefined, lang: ReportLang): string | null {
  if (!iso) return null;
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month) return null;
  return new Date(year, month - 1, day || 1).toLocaleDateString(reportLocale(lang));
}

/** YouTube search for match clips. No API key — just an encoded public query. */
function youtubeHighlightsHref(player: PlayerProfile): string {
  const query = [player.name, player.club, player.position.toLocaleLowerCase("pt-BR"), "highlights"]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

function percentileTone(value: number | null): string {
  if (value == null) return "is-empty";
  if (value >= 70) return "is-high";
  if (value <= 30) return "is-low";
  return "is-mid";
}

type ReportMix = {
  key: string;
  label: string;
  share: number;
  active: boolean;
  grade: string | null;
  rank: number | null;
};

type ReportTendency = {
  key: string;
  label: string;
  detail: string;
  fill: number;
  averageFill: number | null;
  left: string;
  right: string;
};

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** Profile name as the site classifies it (same macro label as ClusterTag). */
function reportProfileName(player: PlayerProfile): string {
  return player.cluster?.archetype_label ?? player.profile;
}

type BioItem = { icon: string; label: string; value: string };

function reportBio(player: PlayerProfile, lang: ReportLang): BioItem[] {
  const copy = REPORT_COPY[lang];
  const age = player.birth_year ? new Date().getFullYear() - player.birth_year : null;
  const foot = formatFoot(player.foot);
  const nationality = translateNationality(player.nationality, lang);
  const items: (BioItem | null)[] = [
    age != null ? { icon: "fa-user", label: copy.bioAge, value: copy.bioYears(age) } : null,
    player.height ? { icon: "fa-arrows-up-down", label: copy.bioHeight, value: `${player.height} cm` } : null,
    foot ? { icon: "fa-shoe-prints", label: copy.bioFoot, value: translateLabel(foot, lang) } : null,
    nationality ? { icon: "fa-flag", label: copy.bioNationality, value: nationality } : null,
  ];
  return items.filter((item): item is BioItem => Boolean(item));
}

function reportMix(player: PlayerProfile, family: PositionFamily, players: PlayerProfile[]): ReportMix[] {
  const shareRows = sortedProfileShareRows(player);
  if (shareRows.length) {
    const active = activeProfileKeys(player, shareRows);
    const pool = players.length ? players : [player];
    return shareRows.map((row) => {
      const rank = archetypeRank(player, pool, row.label, family);
      return {
        key: row.key,
        label: row.label,
        share: row.share,
        active: active.has(row.key),
        rank,
        grade: gradeApplies(row.share, active.has(row.key)) ? archetypeGrade(player, row.label, rank, pool.length) : null,
      };
    });
  }

  return profileMetaForFamily(family)
    .filter((item) => item.key !== "perfil" && item.key !== "geral")
    .map((item) => ({
      key: item.key,
      label: item.label,
      share: player.profile_shares?.[item.key] ?? 0,
      active: false,
      grade: null,
      rank: null,
    }))
    .filter((item) => item.share > 0)
    .sort((a, b) => b.share - a.share);
}

function reportTendencies(player: PlayerProfile, players: PlayerProfile[], lang: ReportLang): ReportTendency[] {
  const copy = REPORT_COPY[lang];
  const per90 = (value: number) => localizeValue(formatPer90(value), lang);
  const items = player.aspects.perfil_construcao ?? [];
  const longo = items.find((item) => item.bar_key === "pass_tendency");
  const rows: ReportTendency[] = [];

  if (longo?.share_pct != null) {
    const share = longo.share_pct;
    const average = longo.pool_avg_pct ?? null;
    const scale = Math.max(longo.scale_max_pct ?? 40, share, average ?? 0, 1);
    const gap = average == null ? null : share - average;
    const verdict = gap == null ? null : gap >= 2 ? copy.longer : gap <= -2 ? copy.shorter : copy.onAverage;
    const bits = [
      verdict,
      copy.longShare(Math.round(share)),
      average == null ? null : `${copy.average} ${Math.round(average)}%`,
    ].filter((bit): bit is string => Boolean(bit));
    rows.push({
      key: "curto",
      label: copy.shortPass,
      detail: bits.join(" · "),
      fill: average == null ? clampPct((share / scale) * 100) : clampPct(centeredTendencyPosition(share, average, scale)),
      averageFill: average == null ? null : 50,
      left: translateLabel(longo.axis_left || "Curto", lang),
      right: translateLabel(longo.axis_right || "Longo", lang),
    });
  }

  const crossing = crossingReading(player, players);
  if (crossing) {
    rows.push({
      key: "cruzamentos",
      label: copy.crosses,
      detail: `${per90(crossing.volume)}/90 · ${copy.average} ${per90(crossing.average)}/90`,
      fill: clampPct(centeredTendencyPosition(crossing.volume, crossing.average, crossing.scale)),
      averageFill: 50,
      left: translateLabel("Baixo", lang),
      right: translateLabel("Alto", lang),
    });
  }

  return rows;
}

type RunMetricKey =
  | "kilometers_p90"
  | "top_speed"
  | "sprints_p90"
  | "running_km_p90"
  | "high_speed_km_p90"
  | "sprinting_km_p90";

const RUN_METRICS: { key: RunMetricKey; pt: string; en: string; unit: string; digits: number }[] = [
  { key: "kilometers_p90", pt: "Distância total", en: "Distance", unit: "km/90", digits: 2 },
  { key: "top_speed", pt: "Velocidade máxima", en: "Top speed", unit: "km/h", digits: 1 },
  { key: "sprints_p90", pt: "Sprints", en: "Sprints", unit: "/90", digits: 1 },
  { key: "running_km_p90", pt: "Corrida", en: "Running", unit: "km/90", digits: 2 },
  { key: "high_speed_km_p90", pt: "Alta intensidade", en: "High intensity", unit: "km/90", digits: 2 },
  { key: "sprinting_km_p90", pt: "Sprint (distância)", en: "Sprint distance", unit: "km/90", digits: 2 },
];

function reportRunRows(run: PlayerPhysicalRun, lang: ReportLang) {
  return RUN_METRICS.map((metric) => {
    const value = run[metric.key];
    return {
      key: metric.key,
      label: lang === "en" ? metric.en : metric.pt,
      value: `${localizeValue(value.toFixed(metric.digits).replace(".", ","), lang)} ${metric.unit}`,
      avg:
        metric.key === "top_speed" && run.avg_top_speed != null
          ? `${lang === "en" ? "match avg" : "média/jogo"} ${localizeValue(run.avg_top_speed.toFixed(1).replace(".", ","), lang)}`
          : null,
      pct: run.percentiles?.[metric.key] ?? null,
    };
  });
}

/** Média ponderada por minutos de GPS entre temporadas (resumo multi-ano). */
function averagePhysicalRun(rows: SummarySheetRow[]): PlayerPhysicalRun | null {
  const entries = rows
    .map((row) => row.player.physical_run)
    .filter((run): run is PlayerPhysicalRun => Boolean(run?.minutes));
  if (!entries.length) return null;
  const weightSum = entries.reduce((sum, run) => sum + run.minutes, 0) || 1;
  const avg = (key: RunMetricKey) =>
    entries.reduce((sum, run) => sum + (run[key] ?? 0) * run.minutes, 0) / weightSum;
  const avgPct = (key: RunMetricKey) => {
    const parts = entries
      .map((run) => ({ value: run.percentiles?.[key], weight: run.minutes }))
      .filter((part): part is { value: number; weight: number } => part.value != null);
    if (!parts.length) return undefined;
    const w = parts.reduce((sum, part) => sum + part.weight, 0) || 1;
    return parts.reduce((sum, part) => sum + part.value * part.weight, 0) / w;
  };
  const first = entries[0];
  const percentiles = Object.fromEntries(
    RUN_METRICS.map((metric) => [metric.key, avgPct(metric.key)]).filter(([, v]) => v != null),
  ) as PlayerPhysicalRun["percentiles"];
  return {
    ...first,
    matches: entries.reduce((sum, run) => sum + run.matches, 0),
    minutes: Math.round(weightSum),
    kilometers_p90: avg("kilometers_p90"),
    top_speed: avg("top_speed"),
    // média multi-ano só quando todas as temporadas com GPS trazem o número
    avg_top_speed: entries.every((run) => run.avg_top_speed != null)
      ? entries.reduce((sum, run) => sum + (run.avg_top_speed as number) * run.minutes, 0) / weightSum
      : undefined,
    sprints_p90: avg("sprints_p90"),
    running_km_p90: avg("running_km_p90"),
    high_speed_km_p90: avg("high_speed_km_p90"),
    sprinting_km_p90: avg("sprinting_km_p90"),
    percentiles,
    ranks: {},
  };
}

/** Brighter block colors for the dark on-screen radar. */
const SCREEN_TONE_COLORS: Record<string, string> = {
  defensivos: "#2dd4bf",
  aereo: "#38bdf8",
  passes: "#60a5fa",
  dribles: "#a78bfa",
  finais: "#e879f9",
  ofensividade: "#fb923c",
  finalizacao: "#fb7185",
  eficiencia: "#a3e635",
};

const TONE_COLORS: Record<string, string> = {
  defensivos: "#0f766e",
  aereo: "#0369a1",
  passes: "#1d4ed8",
  dribles: "#6d28d9",
  finais: "#a21caf",
  ofensividade: "#c2410c",
  finalizacao: "#be123c",
  eficiencia: "#4d7c0f",
};

/**
 * Cores do radar por família de atributos: criação em azuis (passes → passes
 * finais → cruzamentos), ataque em quentes (ações com bola → finalização →
 * ofensividade) e defesa em verdes (defensivos, aéreo, disciplina). Blocos
 * vizinhos da mesma família ficam em tons próximos.
 */
const SCREEN_SECTION_COLORS: Record<string, string> = {
  Passes: "#38bdf8",
  "Passes Finais": "#60a5fa",
  Cruzamentos: "#818cf8",
  "Ações com bola": "#fbbf24",
  Finalização: "#fb923c",
  Ofensividade: "#f87171",
  Defensivos: "#34d399",
  Aéreo: "#2dd4bf",
  "Saldo Defensivo": "#a3e635",
};

const PRINT_SECTION_COLORS: Record<string, string> = {
  Passes: "#0284c7",
  "Passes Finais": "#2563eb",
  Cruzamentos: "#4f46e5",
  "Ações com bola": "#d97706",
  Finalização: "#ea580c",
  Ofensividade: "#dc2626",
  Defensivos: "#059669",
  Aéreo: "#0d9488",
  "Saldo Defensivo": "#4d7c0f",
};

/** Opacidade de cada faixa de 25 pontos no radar em degraus (mais forte = faixa mais alta). */
const STEP_OPACITY = [0.5, 0.66, 0.82, 0.97];

type ReportMetric = {
  name: string;
  aspect?: string;
  context: string;
  value: string;
  percentile: number;
  tone: string;
};

export type SectionScore = {
  title: string;
  /** Título PT do bloco — escolhe a cor da família de atributos no radar. */
  key?: string;
  tone: string;
  score: number;
  /** Overrides the tone color (e.g. profile accent). */
  color?: string;
  /** Text under the axis label; defaults to the score. */
  display?: string;
};

/** Título leva a unidade (/90 ou %); o subtítulo diz se é volume ou eficiência (Index para o índice de eficiência). */
function reportMetrics(sections: ReportSection[], copy: ReportCopy, lang: ReportLang): ReportMetric[] {
  const metrics: ReportMetric[] = [];
  const indexLabel = translateLabel("Índice do Saldo", lang);
  for (const section of sections) {
    for (const block of section.blocks) {
      for (const line of block.lines) {
        if (line.percentile == null) continue;
        const isVolume = line.label === copy.per90;
        const isEfficiency = line.label === copy.efficiency;
        const generic = (isVolume || isEfficiency) && Boolean(block.title);
        metrics.push({
          aspect: line.aspect,
          name: generic ? `${block.title} ${isVolume ? "/90" : "%"}` : line.label,
          context: generic ? (isVolume ? copy.volume : copy.efficiency) : line.label === indexLabel ? copy.indexTag : block.title ?? section.title,
          value: line.value,
          percentile: line.percentile,
          tone: section.tone,
        });
      }
    }
  }
  return metrics;
}

function sectionScores(sections: ReportSection[]): SectionScore[] {
  return sections.flatMap((section) => {
    const values = section.blocks.flatMap((block) =>
      block.lines.map((line) => line.percentile).filter((value): value is number => value != null),
    );
    if (!values.length) return [];
    const score = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
    return [{ title: section.title, key: section.key, tone: section.tone, score }];
  });
}

function gradeTone(grade: string | null): string {
  const letter = grade?.[0];
  if (letter === "A") return "is-a";
  if (letter === "B") return "is-b";
  if (letter === "C") return "is-c";
  return "is-d";
}

function PercentileCell({
  value,
  ribbon,
  range,
}: {
  value: number | null;
  ribbon?: number | null;
  range?: ProjectionRange;
}) {
  const clampPct = (pct: number) => Math.max(0, Math.min(100, pct));
  return (
    <span className={`player-report-pct ${percentileTone(value)}`}>
      <span className="player-report-pct-track" aria-hidden="true">
        <span style={{ width: `${value ?? 0}%` }} />
        {range ? (
          <em
            className="player-report-pct-range"
            style={{ left: `${clampPct(range.lo)}%`, width: `${Math.max(1.5, clampPct(range.hi) - clampPct(range.lo))}%` }}
          />
        ) : null}
        {ribbon != null ? (
          <i className="player-report-pct-ribbon" style={{ left: `${Math.max(0, Math.min(100, ribbon))}%` }} />
        ) : null}
      </span>
      <b>{value ?? "—"}</b>
    </span>
  );
}

function ReportBanner({
  kicker,
  league,
  family,
  season,
  seasonTag,
  seasonSub,
}: {
  kicker: string;
  league: string;
  family: string;
  /** Big label identifying what is evaluated on this page (e.g. "2024" or "3 temporadas"). */
  season: string;
  seasonTag: string;
  seasonSub?: string;
}) {
  return (
    <header className="player-report-banner">
      <img src="/brand/sada-wordmark.png" alt="SADA — Sistema de Análise de Dados de Atletas" className="player-report-logo" />
      <p className="player-report-kicker">{kicker}</p>
      <p className="player-report-league">
        {league}
        <span>{family}</span>
      </p>
      <p className="player-report-season">
        <b>{season}</b>
        <span>
          {seasonTag}
          {seasonSub ? ` · ${seasonSub}` : ""}
        </span>
      </p>
    </header>
  );
}

function ReportColophon({ generated, page }: { generated: string; page: string }) {
  return (
    <p className="player-report-colophon">
      <span>SADA | Scout</span>
      <span>{generated}</span>
      <span>{page}</span>
    </p>
  );
}

/** Section averages on a 0–100 radar. The dashed ring is the positional median. */
/** Breaks long block names in two lines for the narrow on-screen card. */
function radarLabelLines(title: string, wrap: boolean): string[] {
  if (!wrap || title.length <= 10 || !title.includes(" ")) return [title];
  const words = title.split(" ");
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const diff = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

export function SectionRadar({
  scores,
  variant = "print",
  shape: shapeStyle = "polygon",
  activeTitle = null,
  onHoverTitle,
  large = false,
}: {
  scores: SectionScore[];
  /** Ficha (Perfil ao lado de Funções): raio maior, rótulos mais perto — ocupa o card. */
  large?: boolean;
  variant?: "print" | "screen";
  /**
   * "sectors" draws one wedge per axis (on-screen profile radar); "steps" fills
   * each axis' wedge band by band (0–25–50–75–100), stronger in the higher bands.
   */
  shape?: "polygon" | "sectors" | "steps";
  /** Axis currently highlighted (e.g. hovered in the linked list); the others are dimmed. */
  activeTitle?: string | null;
  onHoverTitle?: (title: string | null) => void;
}) {
  const screen = variant === "screen";
  const sectors = shapeStyle === "sectors";
  const steps = shapeStyle === "steps";
  const width = screen ? 300 : 340;
  const height = screen ? (large ? 300 : 290) : 270;
  const cx = width / 2;
  const cy = height / 2 + (large ? 6 : 0);
  const radius = screen ? (large ? 98 : 90) : 92;
  const count = scores.length;
  const angle = (index: number) => -Math.PI / 2 + (index / count) * Math.PI * 2;
  const point = (index: number, value: number) => {
    const r = (radius * value) / 100;
    return [cx + r * Math.cos(angle(index)), cy + r * Math.sin(angle(index))] as const;
  };
  const ring = (value: number) =>
    scores.map((_, index) => point(index, value).map((n) => n.toFixed(1)).join(",")).join(" ");
  const shape = scores.map((item, index) => point(index, Math.max(4, item.score)).map((n) => n.toFixed(1)).join(",")).join(" ");
  const colorOf = (item: SectionScore) =>
    item.color ??
    (item.key ? (screen ? SCREEN_SECTION_COLORS : PRINT_SECTION_COLORS)[item.key] : undefined) ??
    (screen ? SCREEN_TONE_COLORS[item.tone] : TONE_COLORS[item.tone]) ??
    "#0e7490";
  /** Annular wedge of one axis between two radii (values 0–100). */
  const band = (index: number, from: number, to: number) => {
    const half = Math.PI / count - 0.035;
    const inner = 12;
    const r0 = inner + ((radius - inner) * from) / 100;
    const r1 = inner + ((radius - inner) * to) / 100;
    const a0 = angle(index) - half;
    const a1 = angle(index) + half;
    const p = (r: number, a: number) => `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
    return `M${p(r0, a0)} L${p(r1, a0)} A${r1.toFixed(1)},${r1.toFixed(1)} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0.toFixed(1)},${r0.toFixed(1)} 0 0 0 ${p(r0, a0)} Z`;
  };
  /** Wedge from the center spanning this axis' share of the circle. */
  const sector = (index: number, value: number) => {
    const half = Math.PI / count - 0.06;
    const r = (radius * value) / 100;
    const a0 = angle(index) - half;
    const a1 = angle(index) + half;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const large = half * 2 > Math.PI ? 1 : 0;
    return `M${cx},${cy} L${x0.toFixed(1)},${y0.toFixed(1)} A${r.toFixed(1)},${r.toFixed(1)} 0 ${large} 1 ${x1.toFixed(1)},${y1.toFixed(1)} Z`;
  };

  return (
    <svg
      className={`player-report-radar${sectors ? " is-sectors" : ""}${steps ? " is-steps" : ""}`}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-hidden="true"
    >
      {steps ? (
        <>
          {scores.map((item, index) =>
            STEP_OPACITY.map((opacity, step) => {
              const from = step * 25;
              const to = from + 25;
              const filled = Math.min(Math.max(item.score, 0), to);
              return (
                <g key={`${item.title}-${step}`}>
                  <path d={band(index, from, to)} className="radar-step-bg" />
                  {filled > from ? (
                    <path d={band(index, from, filled)} fill={colorOf(item)} fillOpacity={opacity} className="radar-step" />
                  ) : null}
                </g>
              );
            }),
          )}
          <circle cx={cx} cy={cy} r={12 + (radius - 12) / 2} className="radar-ring is-median" />
        </>
      ) : sectors ? (
        <>
          {[25, 75, 100].map((value) => (
            <circle key={value} cx={cx} cy={cy} r={(radius * value) / 100} className="radar-ring" />
          ))}
          <circle cx={cx} cy={cy} r={radius / 2} className="radar-ring is-median" />
          {scores.map((item, index) => (
            <path
              key={`bg-${item.title}`}
              d={sector(index, 100)}
              fill={colorOf(item)}
              className={`radar-sector-bg${activeTitle === item.title ? " is-active" : ""}`}
              onMouseEnter={onHoverTitle ? () => onHoverTitle(item.title) : undefined}
              onMouseLeave={onHoverTitle ? () => onHoverTitle(null) : undefined}
            />
          ))}
          {scores.map((item, index) => (
            <path
              key={item.title}
              d={sector(index, Math.max(6, item.score))}
              fill={colorOf(item)}
              stroke={colorOf(item)}
              strokeWidth={activeTitle === item.title ? 2.2 : 1.5}
              className={`radar-sector${activeTitle === item.title ? " is-active" : activeTitle ? " is-dim" : ""}`}
              pointerEvents="none"
            />
          ))}
          <circle cx={cx} cy={cy} r={3} className="radar-center" />
        </>
      ) : (
        <>
          {[25, 75, 100].map((value) => (
            <polygon key={value} points={ring(value)} className="radar-ring" />
          ))}
          <polygon points={ring(50)} className="radar-ring is-median" />
          {scores.map((item, index) => {
            const [x, y] = point(index, 100);
            return <line key={item.title} x1={cx} y1={cy} x2={x} y2={y} className="radar-axis" />;
          })}
          <polygon points={shape} className="radar-shape" />
          {scores.map((item, index) => {
            const [x, y] = point(index, Math.max(4, item.score));
            return <circle key={item.title} cx={x} cy={y} r={3.4} fill={colorOf(item)} className="radar-dot" />;
          })}
        </>
      )}
      {scores.map((item, index) => {
        const a = angle(index);
        const x = cx + (radius + (large ? 11 : 14)) * Math.cos(a);
        const y = cy + (radius + (large ? 11 : 14)) * Math.sin(a);
        const cos = Math.cos(a);
        const anchor = Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
        const lines = radarLabelLines(item.title, screen);
        const lineHeight = screen ? 13 : 11;
        const lift = (lines.length - 1) * lineHeight;
        const dy = Math.sin(a) < -0.5 ? -4 - lift : Math.sin(a) > 0.5 ? 10 : -lift / 2;
        return (
          <text
            key={item.title}
            x={x}
            y={y + dy}
            textAnchor={anchor}
            className={`radar-label${activeTitle && activeTitle !== item.title ? " is-dim" : ""}`}
          >
            {lines.map((line, lineIndex) => (
              <tspan key={line} x={x} dy={lineIndex ? lineHeight : 0}>
                {line}
              </tspan>
            ))}
            <tspan x={x} dy={lineHeight + (screen ? 1 : 0)} className="radar-score" fill={colorOf(item)}>
              {item.display ?? item.score}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}

/** Fatias da pizza de métricas: o percentil principal (volume) de cada item da ficha, cor do bloco. */
export type PizzaSlice = { label: string; group: string; key?: string; tone: string; pct: number; value: string };

function pizzaSlices(sections: ReportSection[], player: PlayerProfile): PizzaSlice[] {
  const itemPct = new Map<string, number>();
  for (const item of flattenAspects(player)) {
    if (item.percentile != null && Number.isFinite(item.percentile)) itemPct.set(item.label, Math.round(item.percentile));
  }
  return sections.flatMap((section) =>
    section.blocks.flatMap((block) => {
      const line = block.lines.find((item) => item.percentile != null);
      if (!line || line.percentile == null) return [];
      const pct = itemPct.get(line.aspect ?? block.title ?? "") ?? line.percentile;
      return [{ label: block.title ?? line.label, group: section.title, key: section.key, tone: section.tone, pct, value: line.value }];
    }),
  );
}

/**
 * Pizza de métricas agrupada por bloco: cada bloco ocupa um arco com seu nome e a média
 * dos percentis por fora; dentro, uma fatia por métrica (comprimento = percentil, sem
 * rótulo — o nome e o valor aparecem no hover). Tracejado = mediana da posição.
 */
export function MetricPizza({ slices, variant = "screen" }: { slices: PizzaSlice[]; variant?: "print" | "screen" }) {
  const screen = variant === "screen";
  const [active, setActive] = useState<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = screen ? 340 : 360;
  const height = screen ? 310 : 280;
  const cx = width / 2;
  const cy = height / 2;
  const radius = screen ? 100 : 92;
  const inner = 9;
  const groups: { title: string; key?: string; tone: string; from: number; to: number; avg: number }[] = [];
  slices.forEach((slice, index) => {
    const last = groups[groups.length - 1];
    if (last && last.title === slice.group) last.to = index;
    else groups.push({ title: slice.group, key: slice.key, tone: slice.tone, from: index, to: index, avg: 0 });
  });
  for (const group of groups) {
    const part = slices.slice(group.from, group.to + 1);
    group.avg = Math.round(part.reduce((sum, item) => sum + item.pct, 0) / part.length);
  }
  const groupGap = 0.1;
  const step = (Math.PI * 2 - groupGap * groups.length) / Math.max(1, slices.length);
  const groupIndex = (index: number) => groups.findIndex((group) => index >= group.from && index <= group.to);
  const start = (index: number) => groupGap * (groupIndex(index) + 0.5) + index * step;
  const at = (r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)] as const;
  const wedge = (a0: number, a1: number, r0: number, r1: number) => {
    const [x0, y0] = at(r1, a0);
    const [x1, y1] = at(r1, a1);
    const [x2, y2] = at(r0, a1);
    const [x3, y3] = at(r0, a0);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M${x0.toFixed(1)},${y0.toFixed(1)}A${r1},${r1} 0 ${large} 1 ${x1.toFixed(1)},${y1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}A${r0},${r0} 0 ${large} 0 ${x3.toFixed(1)},${y3.toFixed(1)}Z`;
  };
  const len = (pct: number) => inner + ((radius - inner) * Math.max(3, Math.min(100, pct))) / 100;
  const colorOf = (item: { key?: string; tone: string }) =>
    (item.key ? (screen ? SCREEN_SECTION_COLORS : PRINT_SECTION_COLORS)[item.key] : undefined) ??
    (screen ? SCREEN_TONE_COLORS[item.tone] : TONE_COLORS[item.tone]) ??
    "#0e7490";
  const gap = 0.012;
  const activeSlice = active != null ? slices[active] : null;
  const activeGroup = activeSlice ? activeSlice.group : null;
  return (
    <div className="metric-pizza-wrap" ref={wrapRef}>
      <svg
        className={`metric-pizza${screen ? " is-screen" : ""}`}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={slices.map((slice) => `${slice.label} ${slice.pct}`).join(", ")}
        onMouseLeave={
          screen
            ? () => {
                setActive(null);
                setTip(null);
              }
            : undefined
        }
      >
        {groups.map((group, gi) => {
          const a0 = start(group.from);
          const a1 = start(group.to) + step;
          return (
            <path
              key={`bg-${group.title}`}
              d={wedge(a0, a1, inner, radius)}
              fill={colorOf(group)}
              className={`metric-pizza-track${activeGroup && activeGroup !== group.title ? " is-dim" : ""}`}
              data-g={gi}
            />
          );
        })}
        {[50].map((ring) => (
          <circle key={ring} className="metric-pizza-ring is-median" cx={cx} cy={cy} r={len(ring)} />
        ))}
        {slices.map((slice, index) => {
          const a0 = start(index) + gap;
          const a1 = start(index) + step - gap;
          const dim = active != null && active !== index;
          return (
            <path
              key={`${slice.label}-${index}`}
              d={wedge(a0, a1, inner, len(slice.pct))}
              fill={colorOf(slice)}
              className={`metric-pizza-fill${dim ? " is-dim" : ""}`}
              onMouseMove={
                screen
                  ? (event) => {
                      const box = wrapRef.current?.getBoundingClientRect();
                      if (!box) return;
                      setActive(index);
                      setTip({ x: event.clientX - box.left, y: event.clientY - box.top });
                    }
                  : undefined
              }
            >
              {screen ? null : <title>{`${slice.label}: ${slice.value} · percentil ${slice.pct}`}</title>}
            </path>
          );
        })}
        {groups.map((group) => {
          const a0 = start(group.from);
          const a1 = start(group.to) + step;
          const mid = (a0 + a1) / 2;
          const color = colorOf(group);
          const [lx, ly] = at(radius + (screen ? 13 : 12), mid);
          const sin = Math.sin(mid);
          const cos = Math.cos(mid);
          const anchor = sin > 0.25 ? "start" : sin < -0.25 ? "end" : "middle";
          const lines = radarLabelLines(group.title, true);
          const lineH = screen ? 12 : 9.4;
          const total = lineH * (lines.length + 1);
          const top = cos > 0.35 ? ly - total + lineH * 0.8 : cos < -0.35 ? ly + lineH * 0.7 : ly - total / 2 + lineH * 0.75;
          return (
            <g key={`lbl-${group.title}`} className={activeGroup && activeGroup !== group.title ? "is-dim" : undefined}>
              <path d={wedge(a0 + 0.01, a1 - 0.01, radius + 3, radius + 5.5)} fill={color} className="metric-pizza-arc" />
              <text className="metric-pizza-label" x={lx} y={top} textAnchor={anchor}>
                {lines.map((line, i) => (
                  <tspan key={i} x={lx} dy={i === 0 ? 0 : lineH}>
                    {line}
                  </tspan>
                ))}
                <tspan x={lx} dy={lineH} className="metric-pizza-value" style={{ fill: color }}>
                  {group.avg}
                </tspan>
              </text>
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r={inner - 1} className="metric-pizza-hub" />
      </svg>
      {screen && activeSlice && tip ? (
        <div
          className={`metric-pizza-tip${tip.x > (wrapRef.current?.clientWidth ?? 0) / 2 ? " is-left" : ""}`}
          style={{ left: tip.x, top: tip.y, "--tip-color": colorOf(activeSlice) } as React.CSSProperties}
          role="tooltip"
        >
          <span className="metric-pizza-tip-group">{activeSlice.group}</span>
          <b className="metric-pizza-tip-name">{activeSlice.label}</b>
          <span className="metric-pizza-tip-row">
            <span>{activeSlice.value}</span>
            <em>
              {activeSlice.pct}
              <small>º percentil</small>
            </em>
          </span>
          <span className="metric-pizza-tip-bar" aria-hidden="true">
            <span style={{ width: `${Math.max(3, Math.min(100, activeSlice.pct))}%` }} />
            <i />
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Scores (0–100, média dos percentis por bloco) do radar "Perfil estatístico". */
export function statProfileScores(player: PlayerProfile): SectionScore[] {
  return sectionScores(reportSections(player, "pt"));
}

/** Screen version of the PDF "Perfil estatístico" radar for the position page. */
export function StatProfileRadarCard({ player, bare = false }: { player: PlayerProfile; bare?: boolean }) {
  const copy: ReportCopy = REPORT_COPY.pt;
  const slices = useMemo(() => pizzaSlices(reportSections(player, "pt"), player), [player]);
  if (!slices.length) return null;
  return (
    <div className={bare ? "stat-radar-card stat-radar-bare" : "player-card profile-perfil-card stat-radar-card"}>
      {bare ? null : (
        <div className="profile-card-head">
          <span className="section-label">{copy.radar}</span>
        </div>
      )}
      <div className="stat-radar-figure">
        <MetricPizza slices={slices} variant="screen" />
      </div>
    </div>
  );
}

function MetricList({
  title,
  hint,
  metrics,
  empty,
  tone,
}: {
  title: string;
  hint: string;
  metrics: ReportMetric[];
  empty: string;
  tone: "is-strong" | "is-weak";
}) {
  return (
    <section className={`player-report-card player-report-metrics ${tone}`}>
      <header className="player-report-card-head">
        <h2>
          <i className={`fa-solid ${tone === "is-strong" ? "fa-arrow-trend-up" : "fa-arrow-trend-down"}`} aria-hidden="true" />
          {title}
        </h2>
        <span>{hint}</span>
      </header>
      {metrics.length ? (
        <ol>
          {metrics.map((metric) => (
            <li key={`${metric.name}-${metric.context}`}>
              <span className="player-report-metric-name">
                <i style={{ background: TONE_COLORS[metric.tone] }} aria-hidden="true" />
                <span>
                  <strong>{metric.name}</strong>
                  <small>{metric.context}</small>
                </span>
              </span>
              <span className="player-report-metric-value">{metric.value}</span>
              <span className={`player-report-metric-bar ${percentileTone(metric.percentile)}`} aria-hidden="true">
                <span style={{ width: `${Math.max(2, metric.percentile)}%` }} />
                <i />
              </span>
              <b className={percentileTone(metric.percentile)}>{metric.percentile}</b>
            </li>
          ))}
        </ol>
      ) : (
        <p className="player-report-empty">{empty}</p>
      )}
    </section>
  );
}

function fmtNum(value: number, digits: number, lang: ReportLang): string {
  return value.toLocaleString(reportLocale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtSigned(value: number, digits: number, lang: ReportLang): string {
  return `${value >= 0 ? "+" : "−"}${fmtNum(Math.abs(value), digits, lang)}`;
}

type XProgView = {
  actual: number;
  expected: number;
  delta: number;
  dir: InsightDir;
  accActual: number | null;
  accExpected: number | null;
  accDelta: number | null;
  accDir: InsightDir | null;
  lowSample: boolean;
};

/** Mesmos limiares do popup "Raio-X do passe". */
function xprogDir(delta: number, sd: number): InsightDir {
  if (Math.abs(delta) < Math.max(0.25, sd * 0.35)) return "even";
  return delta > 0 ? "up" : "down";
}

function accDir(delta: number): InsightDir {
  if (Math.abs(delta) < 3) return "even";
  return delta > 0 ? "up" : "down";
}

/** xProg ponderado por minutos (uma temporada = o próprio valor). */
function xprogView(entries: { x: XProg | null | undefined; weight: number }[]): XProgView | null {
  const rows = entries.filter((entry): entry is { x: XProg; weight: number } => Boolean(entry.x));
  if (!rows.length) return null;
  const mean = (pick: (x: XProg) => number | undefined) =>
    weightedMean(rows.flatMap((row) => (pick(row.x) != null ? [{ value: pick(row.x) as number, weight: row.weight || 1 }] : [])));
  const actual = mean((x) => x.actual) ?? 0;
  const expected = mean((x) => x.expected) ?? 0;
  const sd = mean((x) => x.sd) ?? 0;
  const accActual = mean((x) => x.acc_actual);
  const accExpected = mean((x) => x.acc_expected);
  const accDelta = accActual != null && accExpected != null ? accActual - accExpected : null;
  return {
    actual,
    expected,
    delta: actual - expected,
    dir: xprogDir(actual - expected, sd),
    accActual,
    accExpected,
    accDelta,
    accDir: accDelta != null ? accDir(accDelta) : null,
    lowSample: rows.every((row) => row.x.low_sample),
  };
}

function TendencyBar({ item }: { item: ReportTendency }) {
  return (
    <div className={`player-report-tendency${item.key === "curto" ? " is-length" : ""}`}>
      <p className="player-report-label">{item.label}</p>
      <strong>{item.detail}</strong>
      <div className="player-report-tendency-bar">
        <div className="player-report-tendency-track">
          <span style={{ width: `${item.fill}%` }} />
        </div>
        {item.averageFill != null ? (
          <i className="player-report-tendency-avg" style={{ left: `${item.averageFill}%` }} />
        ) : null}
      </div>
      <div className="player-report-axis">
        <span>{item.left}</span>
        <span>{item.right}</span>
      </div>
    </div>
  );
}

function XProgRow({
  label,
  actual,
  expected,
  unit,
  delta,
  deltaUnit,
  dir,
  scale,
  copy,
}: {
  label: string;
  actual: string;
  expected: string;
  unit: string;
  delta: string;
  deltaUnit: string;
  dir: InsightDir;
  scale: { actual: number; expected: number };
  copy: ReportCopy;
}) {
  const verdict = dir === "up" ? copy.xprogUp : dir === "down" ? copy.xprogDown : copy.xprogEven;
  return (
    <div className={`player-report-xp-row is-${dir}`}>
      <p className="player-report-xp-head">
        <span>{label}</span>
        <span className={`player-report-chip is-${dir}`}>
          {dir === "up" ? "▲ " : dir === "down" ? "▼ " : ""}
          {delta}
          {deltaUnit} · {verdict}
        </span>
      </p>
      <div className="player-report-xp-bars">
        <span className="player-report-xp-key">{copy.real}</span>
        <span className="player-report-xp-track is-real">
          <i style={{ width: `${clampPct(scale.actual)}%` }} />
        </span>
        <b>
          {actual}
          <small>{unit}</small>
        </b>
        <span className="player-report-xp-key">{copy.expected}</span>
        <span className="player-report-xp-track is-exp">
          <i style={{ width: `${clampPct(scale.expected)}%` }} />
        </span>
        <b className="is-exp">
          {expected}
          <small>{unit}</small>
        </b>
      </div>
    </div>
  );
}

function XProgCard({ xprog, copy, lang }: { xprog: XProgView | null; copy: ReportCopy; lang: ReportLang }) {
  const top = xprog ? Math.max(xprog.actual, xprog.expected) * 1.18 || 1 : 1;
  return (
    <section className="player-report-card player-report-xp">
      <header className="player-report-card-head">
        <h2>{copy.xprogTitle}</h2>
        <span>{copy.xprogHint}</span>
      </header>
      {xprog ? (
        <>
          <XProgRow
            label={copy.xprogProg}
            actual={fmtNum(xprog.actual, 1, lang)}
            expected={fmtNum(xprog.expected, 1, lang)}
            unit="/90"
            delta={fmtSigned(xprog.delta, 1, lang)}
            deltaUnit=""
            dir={xprog.dir}
            scale={{ actual: (xprog.actual / top) * 100, expected: (xprog.expected / top) * 100 }}
            copy={copy}
          />
          {xprog.accActual != null && xprog.accExpected != null && xprog.accDelta != null && xprog.accDir ? (
            <XProgRow
              label={copy.xprogAcc}
              actual={fmtNum(xprog.accActual, 0, lang)}
              expected={fmtNum(xprog.accExpected, 0, lang)}
              unit="%"
              delta={fmtSigned(xprog.accDelta, 0, lang)}
              deltaUnit=" p.p."
              dir={xprog.accDir}
              scale={{ actual: xprog.accActual, expected: xprog.accExpected }}
              copy={copy}
            />
          ) : null}
          {xprog.lowSample ? <p className="player-report-xp-note">{copy.xprogLowSample}</p> : null}
        </>
      ) : (
        <p className="player-report-empty">{copy.xprogEmpty}</p>
      )}
    </section>
  );
}

/** "Raio-X do passe": tendências + campinho à esquerda, xProgressão à direita. */
function TendencyXProgSection({
  tendencies,
  xprog,
  copy,
  lang,
  hint,
}: {
  tendencies: ReportTendency[];
  xprog: XProgView | null;
  copy: ReportCopy;
  lang: ReportLang;
  hint?: string;
}) {
  if (!tendencies.length && !xprog) return null;
  const length = tendencies.find((item) => item.key === "curto");
  const others = tendencies.filter((item) => item.key !== "curto");
  return (
    <section className="player-report-txp" aria-label={copy.tendencies}>
      <h2 className="player-report-heading">
        {copy.tendencies}
        {hint ? <span className="player-report-tend-hint">{hint}</span> : null}
      </h2>
      <div className="player-report-txp-grid">
        <div className="player-report-txp-col">
          {length ? <TendencyBar item={length} /> : null}
          {others.map((item) => (
            <TendencyBar key={item.key} item={item} />
          ))}
        </div>
        <XProgCard xprog={xprog} copy={copy} lang={lang} />
      </div>
    </section>
  );
}

function GpsCard({ run, title, meta, lang }: { run: PlayerPhysicalRun; title: string; meta: string; lang: ReportLang }) {
  return (
    <section className="player-report-card player-report-gps" aria-label={title}>
      <header className="player-report-card-head">
        <h2>{title}</h2>
        <span>{meta}</span>
      </header>
      <ul className="player-report-run-grid is-compact">
        {reportRunRows(run, lang).map((metric) => (
          <li key={metric.key}>
            <span className="player-report-run-label">{metric.label}</span>
            <strong className="player-report-run-value">
              {metric.value}
              {metric.avg ? <small className="player-report-run-avg">{metric.avg}</small> : null}
            </strong>
            {metric.pct != null ? (
              <span className={`player-report-run-bar ${percentileTone(Math.round(metric.pct))}`} aria-hidden="true">
                <i style={{ width: `${clampPct(metric.pct)}%` }} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RadarCard({
  title,
  hint,
  scores,
  sectors,
  legend,
}: {
  title: string;
  hint: string;
  scores: SectionScore[];
  sectors?: boolean;
  legend?: { player: string; median: string };
}) {
  return (
    <section className="player-report-card player-report-radar-card">
      <header className="player-report-card-head">
        <h2>{title}</h2>
        <span>{hint}</span>
      </header>
      <SectionRadar scores={scores} shape={sectors ? "sectors" : "steps"} />
      {legend ? (
        <p className="player-report-chart-key">
          <span className="is-player">{legend.player}</span>
          <span className="is-median">{legend.median}</span>
        </p>
      ) : null}
    </section>
  );
}

function profileScoresOf(rows: { label: string; share: number; tone?: string }[]): SectionScore[] {
  return rows.map((row) => ({
    title: row.label,
    tone: row.tone ?? "passes",
    score: Math.round(row.share),
    color: profileAccent(row.label),
    display: `${Math.round(row.share)}%`,
  }));
}

function BadgeChips({ badges, toneOf, lang }: { badges: ReturnType<typeof playerStatBadges>; toneOf: (key: string) => string; lang: ReportLang }) {
  return (
    <ul className="player-report-badges-inline">
      {badges.map((badge) => (
        <li key={badge.key} className={`tone-${toneOf(badge.key)}`}>
          <i className={`fa-solid ${badge.icon}`} aria-hidden="true" />
          <span>{translateLabel(badge.label, lang)}</span>
        </li>
      ))}
    </ul>
  );
}

export function ReportSheet({
  player,
  family,
  players,
  lang,
  sheetUrl,
  pageOffset = 0,
  totalPages = 2,
  archiveSeasonLabel,
  leagueName,
  poolName,
  skipProjection = false,
}: {
  player: PlayerProfile;
  family: PositionFamily;
  players: PlayerProfile[];
  lang: ReportLang;
  sheetUrl: string;
  /** First player-report page number in the full export (e.g. after scatter pages). */
  pageOffset?: number;
  totalPages?: number;
  archiveSeasonLabel?: string;
  /** League of the evaluated season (archive sheets may come from another division). */
  leagueName?: string;
  /** Pool que gera os percentis quando difere da competicao (ex.: Paulista A2 -> Estaduais Nv2). */
  poolName?: string;
  skipProjection?: boolean;
}) {
  const league = useLeague();
  const copy: ReportCopy = REPORT_COPY[lang];
  const locale = reportLocale(lang);
  const projection = useMemo(
    () => (skipProjection || !isProjectionEligible(player) ? null : realisticProjection(player, players)),
    [player, players, skipProjection],
  );
  const sections = useMemo(() => {
    const observed = reportSections(player, lang);
    if (!projection) return observed;
    return applyProjection(observed, reportSections(projection.profile, lang));
  }, [player, lang, projection]);
  const projectionOrigin = useMemo(() => {
    if (!projection) return null;
    const ranges = sections.flatMap((section) =>
      section.blocks.flatMap((block) => block.lines.flatMap((line) => (line.projectionRange ? [line.projectionRange] : []))),
    );
    if (!ranges.length) return null;
    const own = Math.round((ranges.reduce((sum, range) => sum + range.weight, 0) / ranges.length) * 100);
    const history = ranges.filter((range) => range.prior === "historico").length * 2 >= ranges.length;
    return copy.projectionOrigin(own, history);
  }, [projection, sections, copy]);
  const { columns, density } = useMemo(() => sectionColumns(sections), [sections]);
  const scores = useMemo(() => sectionScores(sections), [sections]);
  const metrics = useMemo(() => reportMetrics(sections, copy, lang), [sections, copy, lang]);
  const badges = useMemo(() => playerStatBadges(player), [player]);
  const toneByBadge = useMemo(() => {
    const tones = new Map<string, string>();
    for (const option of badgeCatalogForFamily(family)) tones.set(option.key, option.tone);
    return tones;
  }, [family]);
  const familyLabel = translateLabel(familyBySlug(family).label, lang);
  const tm = player.transfermarkt;
  const contractDate = formatIso(tm?.contract_until, lang);
  const profileLabel = translateLabel(reportProfileName(player), lang);
  const mix = reportMix(player, family, players);
  const roleRows = sortedRoles(player.role_fit);
  const poolSize = players.length || 1;
  const tendencies = reportTendencies(player, players, lang);
  const generated = copy.generated(
    new Date().toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }),
  );
  const highlightsHref = youtubeHighlightsHref(player);
  const xg = localizeValue(metricDisplay(player, "xG"), lang);
  const xa = localizeValue(metricDisplay(player, "xA"), lang);
  const sheetLeague = leagueName ?? league.name;
  const sheetSeason = archiveSeasonLabel ?? league.season;
  const leagueLabel = `${sheetLeague} ${sheetSeason}`;
  const poolLabel = `${poolName ?? sheetLeague} ${sheetSeason}`;
  const leagueBanner = sheetLeague;

  const bio = reportBio(player, lang);

  const run = player.physical_run;
  const errosLabel = translateLabel("Erros Totais", lang);
  const ranked = [...metrics].sort((a, b) => b.percentile - a.percentile);
  // Erros Totais pode aparecer em pontos a desenvolver, nunca em pontos fortes.
  const strengths = ranked
    .filter((metric) => metric.percentile >= 50 && metric.name !== errosLabel)
    .slice(0, 6);
  const weaknesses = [...ranked]
    .reverse()
    .filter((metric) => metric.percentile < 50)
    .slice(0, 6);
  const xprog = xprogView([{ x: player.xprog, weight: 1 }]);
  const profileScores = profileScoresOf(sortedProfileShareRows(player).map((row) => ({ ...row, label: translateLabel(row.label, lang) })));

  const facts = [
    {
      key: "minutes",
      icon: "fa-stopwatch",
      label: copy.minutes,
      value: player.minutes.toLocaleString(locale),
      sub: player.minutes_pct != null ? copy.minutesShare(Math.round(player.minutes_pct)) : null,
    },
    { key: "goals", icon: "fa-futbol", label: copy.goals, value: player.goals.toLocaleString(locale), sub: `xG ${xg}` },
    {
      key: "assists",
      icon: "fa-shoe-prints",
      label: copy.assists,
      value: player.assists.toLocaleString(locale),
      sub: `xA ${xa}`,
    },
    {
      key: "market",
      icon: "fa-euro-sign",
      label: copy.marketValue,
      value: tm?.market_value ? localizeMarketValue(tm.market_value, lang) : localizeSadaValue(player.sada_value, lang),
      sub: tm?.on_loan_from ? copy.onLoan(tm.on_loan_from) : null,
    },
    {
      key: "contract",
      icon: "fa-file-signature",
      label: copy.contract,
      value: localizeContract(tm?.contract_remaining, lang),
      sub: contractDate ? copy.contractUntil(contractDate) : null,
    },
  ];

  return (
    <article className="player-report" lang={lang === "en" ? "en" : "pt-BR"}>
      <div className="player-report-page">
        <ReportBanner
          kicker={copy.kicker}
          league={leagueBanner}
          family={familyLabel}
          season={sheetSeason}
          seasonTag={archiveSeasonLabel ? copy.seasonArchive : copy.seasonTag}
          seasonSub={archiveSeasonLabel ? copy.seasonArchiveSub : undefined}
        />

        <div className="player-report-body">
          <section className="player-report-identity">
            <PlayerPhoto
              src={tm?.photo}
              alt=""
              className="player-report-photo"
              fallback={<span className="player-report-photo player-report-photo-fallback">{playerInitials(player.name)}</span>}
            />
            <div className="player-report-who">
              <p className="player-report-eyebrow">{translateLabel(player.position, lang)}</p>
              <h1>{player.name}</h1>
              <p className="player-report-club">
                <ClubLogo club={player.display_club ?? player.club} size={16} />
                <span>{player.display_club ?? player.club}</span>
              </p>
              {bio.length ? (
                <ul className="player-report-bio">
                  {bio.map((item) => (
                    <li key={item.label}>
                      <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                      <span className="player-report-bio-text">
                        <span className="player-report-bio-label">{item.label}</span>
                        <strong>{item.value}</strong>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="player-report-highlights">
                <a href={highlightsHref} target="_blank" rel="noopener noreferrer">
                  <i className="fa-brands fa-youtube" aria-hidden="true" /> {copy.highlights}
                </a>
              </p>
            </div>
            <div className="player-report-heat">
              <p className="player-report-label">{copy.heatmap}</p>
              {(player.heatmap?.points?.length ?? 0) > 0 ? (
                <PlayerHeatmap playerName={player.name} heatmap={player.heatmap} fixed={{ width: 196, height: 127 }} />
              ) : (
                <p className="player-report-heat-empty">{copy.heatmapEmpty}</p>
              )}
            </div>
          </section>

          <dl className="player-report-facts">
            {facts.map((fact) => (
              <div key={fact.key}>
                <dt>
                  <i className={`fa-solid ${fact.icon}`} aria-hidden="true" />
                  {fact.label}
                </dt>
                <dd>
                  {fact.value}
                  {fact.sub ? <small>{fact.sub}</small> : null}
                </dd>
              </div>
            ))}
          </dl>

          <section className="player-report-card player-report-profile" aria-label={copy.tacticalProfile}>
            <div className="player-report-profile-main">
              <p className="player-report-label">{copy.tacticalProfile}</p>
              <strong>{profileLabel}</strong>
              <span>
                {familyLabel} · {leagueLabel}
              </span>
              {player.alt_position ? (
                <em className="player-report-alt-tag">
                  {lang === "en"
                    ? `Adapted · ${Math.round(player.alt_position.share)}% of minutes here · usual: ${translateLabel(familyBySlug(player.alt_position.home_family ?? family).label, lang).toLowerCase()}`
                    : `Adaptado · ${Math.round(player.alt_position.share)}% dos minutos aqui · origem: ${familyBySlug(player.alt_position.home_family ?? family).label.toLowerCase()}`}
                </em>
              ) : null}
            </div>
            {mix.length ? (
              <ul
                className="player-report-archetypes"
                style={{
                  gridTemplateColumns: `repeat(${Math.min(mix.length, roleRows.length ? 3 : 4)}, minmax(0, 1fr))${roleRows.length ? " minmax(0, 1.25fr)" : ""}`,
                }}
              >
                {mix.slice(0, roleRows.length ? 3 : 4).map((item) => (
                  <li key={item.key} className={item.active ? "is-active" : undefined}>
                    <p className="player-report-archetype-name">
                      <i style={{ background: profileAccent(item.label) }} aria-hidden="true" />
                      <span>{translateLabel(item.label, lang)}</span>
                      {item.grade ? <b className={`player-report-grade ${gradeTone(item.grade)}`}>{item.grade}</b> : null}
                    </p>
                    <p className="player-report-archetype-share">
                      <strong>{Math.round(item.share)}%</strong>
                      {item.rank ? <small>{copy.rankOf(item.rank, poolSize)}</small> : null}
                    </p>
                    <span className="player-report-archetype-track" aria-hidden="true">
                      <span style={{ width: `${Math.max(3, Math.round(item.share))}%`, background: profileAccent(item.label) }} />
                    </span>
                  </li>
                ))}
                {roleRows.length ? (
                  <li className="player-report-roles">
                    <p className="player-report-label">{copy.rolesTitle}</p>
                    {roleRows.slice(0, 2).map((role, index) => (
                      <p key={role.r} className={index === 0 ? "is-best" : undefined}>
                        <span>{roleLabel(role.r, lang)}</span>
                        <ReportStars value={role.st} />
                      </p>
                    ))}
                  </li>
                ) : null}
              </ul>
            ) : null}
          </section>

          <section className="player-report-stats-wrap" aria-label={copy.stats}>
            <h2 className="player-report-heading">{copy.stats}</h2>
            <div
              className={`player-report-stats ${columns.length === 2 ? "is-wide" : ""} ${density}`.trim()}
              style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
            >
              {columns.map((column, columnIndex) => (
                <div key={columnIndex} className="player-report-stats-col">
                  {column.map((section) => (
                    <section key={section.title} className={`player-report-section tone-${section.tone}`}>
                      <h3>{section.title}</h3>
                      <p className="player-report-row player-report-cols" aria-hidden="true">
                        <span />
                        <span>{copy.value}</span>
                        <span>{copy.percentile}</span>
                      </p>
                      {section.blocks.map((block, index) => (
                        <div key={`${section.title}-${block.title ?? index}`} className="player-report-block">
                          {block.title ? <p className="player-report-block-title">{block.title}</p> : null}
                          {block.lines.map((line, lineIndex) => (
                            <div
                              key={`${line.label}-${lineIndex}`}
                              className={`player-report-row player-report-line${line.sub ? " is-sub" : ""}`}
                            >
                              <span className="player-report-line-label">{line.label}</span>
                              <span className="player-report-value">
                                {line.value}
                                {line.projectionValue ? (
                                  <small className="player-report-projection">{line.projectionValue}</small>
                                ) : null}
                              </span>
                              <PercentileCell
                                value={line.percentile}
                                ribbon={line.projectionPercentile}
                                range={line.projectionRange}
                              />
                            </div>
                          ))}
                        </div>
                      ))}
                    </section>
                  ))}
                </div>
              ))}
            </div>
          </section>

          <footer className="player-report-foot">
            <div className="player-report-legend">
              <p className="player-report-label">{copy.legendTitle}</p>
              <ul>
                <li>
                  <span className="player-report-legend-key is-pct" aria-hidden="true" />
                  {copy.legendPercentile(copy.pool(familyLabel, poolLabel))}
                </li>
                <li>
                  <span className="player-report-legend-key is-rate" aria-hidden="true">
                    90
                  </span>
                  {copy.legendRates}
                </li>
                <li>
                  <span className="player-report-legend-key is-badge" aria-hidden="true">
                    <i className="fa-solid fa-star" />
                  </span>
                  {copy.legendBadge}
                </li>
                {projection ? (
                  <li>
                    <span className="player-report-legend-key is-projection" aria-hidden="true" />
                    {copy.legendProjection}
                    {projectionOrigin ? ` ${projectionOrigin}` : null}
                  </li>
                ) : null}
              </ul>
            </div>
            <ReportColophon generated={generated} page={copy.page(1 + pageOffset, totalPages)} />
          </footer>
        </div>
      </div>

      <div className="player-report-page">
        <ReportBanner
          kicker={copy.summaryKicker}
          league={leagueBanner}
          family={familyLabel}
          season={sheetSeason}
          seasonTag={archiveSeasonLabel ? copy.seasonArchive : copy.seasonTag}
          seasonSub={archiveSeasonLabel ? copy.seasonArchiveSub : undefined}
        />

        <div className="player-report-body">
          <section className="player-report-mini">
            <PlayerPhoto
              src={tm?.photo}
              alt=""
              className="player-report-mini-photo"
              fallback={<span className="player-report-mini-photo player-report-photo-fallback">{playerInitials(player.name)}</span>}
            />
            <div>
              <h1>{player.name}</h1>
              <p>
                <ClubLogo club={player.display_club ?? player.club} size={14} />
                <span>{player.display_club ?? player.club}</span>
                <span className="player-report-dot">·</span>
                <span>{translateLabel(player.position, lang)}</span>
                <span className="player-report-dot">·</span>
                <span>{profileLabel}</span>
              </p>
            </div>
            {badges.length ? (
              <div className="player-report-mini-badges">
                <p className="player-report-label">{copy.badges}</p>
                <BadgeChips badges={badges} toneOf={(key) => toneByBadge.get(key) ?? "passes"} lang={lang} />
              </div>
            ) : null}
          </section>

          {scores.length ? (
            <div className="player-report-charts is-twin">
              {profileScores.length >= 3 ? (
                <RadarCard title={copy.profileRadar} hint={copy.profileRadarHint} scores={profileScores} sectors />
              ) : null}
              <section className="player-report-card player-report-radar-card">
                <header className="player-report-card-head">
                  <h2>{copy.radar}</h2>
                  <span>{copy.pizzaHint}</span>
                </header>
                <MetricPizza slices={pizzaSlices(sections, player)} variant="print" />
                <p className="player-report-chart-key">
                  <span className="is-median">{copy.medianKey}</span>
                </p>
              </section>
            </div>
          ) : null}

          <div className="player-report-split">
            <MetricList
              title={copy.strengths}
              hint={copy.strengthsHint}
              metrics={strengths}
              empty={copy.noStrengths}
              tone="is-strong"
            />
            <MetricList
              title={copy.weaknesses}
              hint={copy.weaknessesHint}
              metrics={weaknesses}
              empty={copy.noWeaknesses}
              tone="is-weak"
            />
          </div>

          <TendencyXProgSection tendencies={tendencies} xprog={xprog} copy={copy} lang={lang} />

          {run ? (
            <GpsCard run={run} title={copy.gpsTitle} meta={copy.gpsMeta(run.competition ?? "", run.matches, run.minutes)} lang={lang} />
          ) : null}

          <footer className="player-report-foot">
            <div className="player-report-links">
              {tm?.profile_url ? (
                <p>
                  <span className="player-report-label">{copy.transfermarkt}</span>
                  <a href={tm.profile_url}>{tm.profile_url.replace(/^https?:\/\/(www\.)?/, "")}</a>
                </p>
              ) : null}
              {sheetUrl ? (
                <p>
                  <span className="player-report-label">{copy.sheet}</span>
                  <a href={sheetUrl}>{sheetUrl.replace(/^https?:\/\//, "")}</a>
                </p>
              ) : null}
            </div>
            <ReportColophon generated={generated} page={copy.page(2 + pageOffset, totalPages)} />
          </footer>
        </div>
      </div>
    </article>
  );
}

type SummarySheetRow = {
  player: PlayerProfile;
  /** Season year shown in the sheet (e.g. "2024"). */
  year: string;
  leagueName: string;
  /** Pool dos percentis quando difere da competicao exibida. */
  poolName?: string;
};

function weightedMean(values: { value: number; weight: number }[]): number | null {
  const total = values.reduce((sum, item) => sum + item.weight, 0);
  if (!total) return null;
  return values.reduce((sum, item) => sum + item.value * item.weight, 0) / total;
}

type SummaryDetail = {
  row: SummarySheetRow;
  weight: number;
};

/** One heatmap per picked season merged into a minute-weighted "average" map. */
function mergedSummaryHeatmap(rows: SummarySheetRow[]): PlayerHeatmapData | null {
  const mapped = rows.map((row) => ({
    minutes: Math.max(0, row.player.minutes ?? 0),
    points: row.player.heatmap?.points ?? [],
  }));
  const total = mapped.reduce((sum, item) => sum + (item.points.length ? item.minutes : 0), 0);
  if (!total) return null;
  const points: { x: number; y: number; w: number }[] = [];
  for (const item of mapped) {
    if (!item.points.length) continue;
    const share = item.minutes / total;
    for (const pt of item.points) {
      points.push({ x: pt.x, y: pt.y, w: (pt.w ?? 1) * share });
    }
  }
  return points.length ? { points } : null;
}

const SUMMARY_CROSSING_FAMILIES = new Set<PositionFamily>(["laterais", "meio-campistas", "extremos"]);

/** Minutes-weighted pass tendencies across the picked seasons (short↔long and progressive share). */
function summaryTendencies(detail: SummaryDetail[], lang: ReportLang, family: PositionFamily): ReportTendency[] {
  const copy = REPORT_COPY[lang];
  const per90 = (value: number) => localizeValue(formatPer90(value), lang);
  const rows: ReportTendency[] = [];

  const aggregate = (barKey: "pass_tendency") => {
    const entries = detail.map((item) => ({
      weight: item.weight,
      aspect: (item.row.player.aspects.perfil_construcao ?? []).find((aspect) => aspect.bar_key === barKey),
    }));
    const share = weightedMean(
      entries.flatMap((entry) =>
        entry.aspect?.share_pct != null ? [{ value: entry.aspect.share_pct, weight: entry.weight }] : [],
      ),
    );
    const average = weightedMean(
      entries.flatMap((entry) =>
        entry.aspect?.pool_avg_pct != null ? [{ value: entry.aspect.pool_avg_pct, weight: entry.weight }] : [],
      ),
    );
    const scale = Math.max(
      ...entries.map((entry) => entry.aspect?.scale_max_pct ?? 0),
      share ?? 0,
      average ?? 0,
      1,
    );
    const left = entries.find((entry) => entry.aspect?.axis_left)?.aspect?.axis_left ?? null;
    const right = entries.find((entry) => entry.aspect?.axis_right)?.aspect?.axis_right ?? null;
    return { share, average, scale, left, right };
  };

  const longo = aggregate("pass_tendency");
  if (longo.share != null) {
    const gap = longo.average == null ? null : longo.share - longo.average;
    const verdict = gap == null ? null : gap >= 2 ? copy.longer : gap <= -2 ? copy.shorter : copy.onAverage;
    const bits = [
      verdict,
      copy.longShare(Math.round(longo.share)),
      longo.average == null ? null : `${copy.average} ${Math.round(longo.average)}%`,
    ].filter((bit): bit is string => Boolean(bit));
    rows.push({
      key: "curto",
      label: copy.shortPass,
      detail: bits.join(" · "),
      fill:
        longo.average == null
          ? clampPct((longo.share / longo.scale) * 100)
          : clampPct(centeredTendencyPosition(longo.share, longo.average, longo.scale)),
      averageFill: longo.average == null ? null : 50,
      left: translateLabel(longo.left || "Curto", lang),
      right: translateLabel(longo.right || "Longo", lang),
    });
  }

  // Média de tendência a cruzamentos entre as temporadas (lat/mc/extremos).
  if (SUMMARY_CROSSING_FAMILIES.has(family)) {
    const volumes = detail
      .map((item) => ({ value: crossingVolumePer90(item.row.player), weight: item.weight }))
      .filter((entry): entry is { value: number; weight: number } => entry.value != null);
    const volume = weightedMean(volumes);
    if (volume != null) {
      const peak = Math.max(volume, ...volumes.map((entry) => entry.value), 1);
      rows.push({
        key: "cruzamentos",
        label: copy.crosses,
        detail: `${per90(volume)}/90`,
        fill: clampPct((volume / (peak * 1.15)) * 100),
        averageFill: null,
        left: translateLabel("Baixo", lang),
        right: translateLabel("Alto", lang),
      });
    }
  }

  return rows;
}

type SummaryModel = ReturnType<typeof buildSummaryModel>;

/** Dados compartilhados pelo resumo multi-temporada e pela página do analista. */
function buildSummaryModel(rows: SummarySheetRow[], lang: ReportLang) {
  const copy: ReportCopy = REPORT_COPY[lang];
  const ordered = [...rows].sort((a, b) => a.year.localeCompare(b.year));
  const minutes = ordered.map((row) => Math.max(0, row.player.minutes ?? 0));
  const sum = minutes.reduce((a, b) => a + b, 0);
  const detail = ordered.map((row, index) => {
    const sections = reportSections(row.player, lang);
    return {
      row,
      weight: sum ? minutes[index] : 1,
      scores: sectionScores(sections),
      metrics: reportMetrics(sections, copy, lang),
      mix: sortedProfileShareRows(row.player).map((item) => ({ ...item, raw: item.label, label: translateLabel(item.label, lang) })),
    };
  });
  const weightTotal = detail.reduce((total, item) => total + item.weight, 0) || 1;

  const mixSums = new Map<string, { share: number; tone: string; raw: string }>();
  for (const item of detail) {
    for (const row of item.mix) {
      const entry = mixSums.get(row.label) ?? { share: 0, tone: row.tone, raw: row.raw };
      entry.share += row.share * item.weight;
      mixSums.set(row.label, entry);
    }
  }
  const avgMix = [...mixSums.entries()]
    .map(([label, entry]) => ({ label, raw: entry.raw, tone: entry.tone, share: entry.share / weightTotal }))
    .sort((a, b) => b.share - a.share)
    .slice(0, 4);

  const titles: { title: string; key?: string; tone: string }[] = [];
  for (const item of detail) {
    for (const score of item.scores) {
      if (!titles.some((entry) => entry.title === score.title))
        titles.push({ title: score.title, key: score.key, tone: score.tone });
    }
  }
  const matrix = titles
    .map((entry) => {
      const cells = detail.map((item) => item.scores.find((score) => score.title === entry.title)?.score ?? null);
      const avg = weightedMean(
        cells
          .map((value, index) => ({ value, weight: detail[index].weight }))
          .filter((cell): cell is { value: number; weight: number } => cell.value != null),
      );
      return { ...entry, cells, avg };
    })
    .filter((entry): entry is typeof entry & { avg: number } => entry.avg != null);

  type Agg = ReportMetric & { weighted: number; weight: number; per: (number | null)[] };
  const aggs = new Map<string, Agg>();
  detail.forEach((item, seasonIndex) => {
    for (const metric of item.metrics) {
      const key = `${metric.name}::${metric.context}`;
      const agg = aggs.get(key) ?? { ...metric, weighted: 0, weight: 0, per: Array(detail.length).fill(null) };
      agg.weighted += metric.percentile * item.weight;
      agg.weight += item.weight;
      agg.per[seasonIndex] = metric.percentile;
      aggs.set(key, agg);
    }
  });
  const avgMetrics: ReportMetric[] = [...aggs.values()].map((agg) => ({
    name: agg.name,
    aspect: agg.aspect,
    context: agg.context,
    tone: agg.tone,
    percentile: Math.round(agg.weighted / (agg.weight || 1)),
    value: agg.per.map((value) => (value == null ? "—" : value)).join(" · "),
  }));
  const errosLabel = translateLabel("Erros Totais", lang);
  const ranked = [...avgMetrics].sort((a, b) => b.percentile - a.percentile);
  const strengths = ranked.filter((metric) => metric.percentile >= 50 && metric.name !== errosLabel).slice(0, 8);
  const weaknesses = [...ranked].reverse().filter((metric) => metric.percentile < 50).slice(0, 8);

  const clubs: string[] = [];
  for (const row of ordered) {
    const club = row.player.display_club ?? row.player.club;
    if (club && clubs[clubs.length - 1] !== club) clubs.push(club);
  }
  const span = ordered.length > 1 ? `${ordered[0].year}–${ordered[ordered.length - 1].year}` : ordered[0]?.year ?? "";
  return { ordered, detail, weightTotal, avgMix, matrix, avgMetrics, strengths, weaknesses, clubs, span };
}

function ProfileStack({ rows }: { rows: { label: string; share: number }[] }) {
  const total = rows.reduce((sum, row) => sum + row.share, 0) || 1;
  return (
    <span className="evo-stack">
      {rows.map((row) => {
        const width = (row.share / total) * 100;
        return (
          <span key={row.label} style={{ width: `${width}%`, background: profileAccent(row.label) }}>
            {width >= 9 ? Math.round(row.share) : ""}
          </span>
        );
      })}
    </span>
  );
}

function ScoreBar({ value }: { value: number | null }) {
  if (value == null) return <span className="evo-bar is-empty">—</span>;
  return (
    <span className={`evo-bar ${percentileTone(value)}`}>
      <span style={{ width: `${clampPct(value)}%` }} />
      <i />
      <b>{value}</b>
    </span>
  );
}

/** "Evolução ano a ano": perfil tático e blocos por temporada, média e variação. */
function EvolutionGrid({ model, copy, lang }: { model: SummaryModel; copy: ReportCopy; lang: ReportLang }) {
  const { detail, matrix, avgMix } = model;
  const locale = reportLocale(lang);
  const n = detail.length;
  const multi = n > 1;
  const columns = `27mm repeat(${n}, minmax(0, 1fr))${multi ? " minmax(0, 1fr) 13mm" : ""}`;
  const legend = [...new Set(detail.flatMap((item) => item.mix.map((row) => row.label)))];
  const profileOf = (index: number) => translateLabel(reportProfileName(detail[index].row.player), lang);
  const bestAvg = [...matrix].sort((a, b) => b.avg - a.avg)[0];
  return (
    <section className="player-report-card player-report-evo">
      <header className="player-report-card-head">
        <h2>{copy.evolution}</h2>
        <span className="player-report-evo-legend">
          {legend.map((label) => (
            <em key={label}>
              <i style={{ background: profileAccent(label) }} />
              {label}
            </em>
          ))}
          <em className="is-median">
            <i />
            {copy.medianKey}
          </em>
        </span>
      </header>
      <div className="player-report-evo-grid" style={{ gridTemplateColumns: columns }}>
        <span className="evo-corner" />
        {detail.map((item) => (
          <div key={`${item.row.year}-${item.row.leagueName}`} className="evo-head">
            <b>{item.row.year}</b>
            <span>
              {item.row.player.display_club ?? item.row.player.club}
              <em> · {item.row.leagueName}</em>
            </span>
            <small>
              {item.row.player.minutes.toLocaleString(locale)} min · {item.row.player.goals} G · {item.row.player.assists} A
            </small>
          </div>
        ))}
        {multi ? (
          <>
            <div className="evo-head is-avg">
              <b>{copy.avgCol}</b>
              <small>{copy.weightedShort}</small>
            </div>
            <div className="evo-head is-delta">
              <small>
                {detail[0].row.year} →<br />
                {detail[n - 1].row.year}
              </small>
            </div>
          </>
        ) : null}

        <span className="evo-label is-caps">{copy.tacticalProfile}</span>
        {detail.map((item) => (
          <div key={`mix-${item.row.year}`} className="evo-cell">
            <ProfileStack rows={item.mix} />
          </div>
        ))}
        {multi ? (
          <>
            <div className="evo-cell is-avg">
              <ProfileStack rows={avgMix} />
            </div>
            <span className="evo-delta is-text">
              {profileOf(0) === profileOf(n - 1) ? profileOf(0) : `${profileOf(0)} → ${profileOf(n - 1)}`}
            </span>
          </>
        ) : null}

        {matrix.map((entry) => {
          const from = entry.cells[0];
          const to = entry.cells[n - 1];
          const delta = from != null && to != null ? to - from : null;
          const cls = delta == null ? "" : delta >= 3 ? "is-up" : delta <= -3 ? "is-down" : "is-even";
          return (
            <Fragment key={entry.title}>
              <span className="evo-label">
                <i style={{ background: TONE_COLORS[entry.tone] }} />
                {entry.title}
              </span>
              {entry.cells.map((value, index) => (
                <div key={`${entry.title}-${index}`} className="evo-cell">
                  <ScoreBar value={value} />
                </div>
              ))}
              {multi ? (
                <>
                  <div className="evo-cell is-avg">
                    <ScoreBar value={Math.round(entry.avg)} />
                  </div>
                  <span className={`evo-delta ${cls}`}>
                    {delta == null ? "—" : `${delta >= 3 ? "▲" : delta <= -3 ? "▼" : "►"} ${fmtSigned(delta, 0, lang)}`}
                  </span>
                </>
              ) : null}
            </Fragment>
          );
        })}

        <span className="evo-label is-caps">{copy.highlightRow}</span>
        {detail.map((item) => {
          const sorted = [...item.scores].sort((a, b) => b.score - a.score);
          const best = sorted[0];
          const worst = sorted[sorted.length - 1];
          const pct = item.row.player.minutes_pct;
          return (
            <div key={`note-${item.row.year}`} className="evo-note">
              {pct != null && pct < 30 ? (
                <em>
                  {copy.shortSample} ({Math.round(pct)}%)
                </em>
              ) : null}
              {best ? (
                <span className="is-up">
                  ▲ {best.title} {best.score}
                </span>
              ) : null}
              {worst && worst !== best ? (
                <span className="is-down">
                  ▼ {worst.title} {worst.score}
                </span>
              ) : null}
            </div>
          );
        })}
        {multi ? (
          <>
            <div className="evo-note is-avg">{bestAvg ? <span>{copy.axisOfProfile(bestAvg.title)}</span> : null}</div>
            <span />
          </>
        ) : null}
      </div>
    </section>
  );
}

/** Páginas do resumo multi-temporada: identidade + evolução + radares; depois pontos, tendências e GPS. */
export function SeasonSummarySheet({
  rows,
  family,
  lang,
  pageNumber,
  totalPages,
}: {
  rows: SummarySheetRow[];
  family: PositionFamily;
  lang: ReportLang;
  pageNumber: number;
  totalPages: number;
}) {
  const copy: ReportCopy = REPORT_COPY[lang];
  const locale = reportLocale(lang);
  const familyLabel = translateLabel(familyBySlug(family).label, lang);
  const generated = copy.generated(
    new Date().toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }),
  );
  const model = useMemo(() => buildSummaryModel(rows, lang), [rows, lang]);
  const { ordered, detail, avgMix, matrix, strengths, weaknesses, clubs, span } = model;
  const main = rows[0].player;
  const tm = main.transfermarkt;
  const dominant = avgMix[0] ?? null;
  const totalMinutes = ordered.reduce((sum, row) => sum + (row.player.minutes ?? 0), 0);
  const contractDate = formatIso(tm?.contract_until, lang);

  const tendencies = useMemo(() => summaryTendencies(detail, lang, family), [detail, lang, family]);
  const bio = useMemo(() => reportBio(main, lang), [main, lang]);
  const heatmap = useMemo(() => mergedSummaryHeatmap(ordered), [ordered]);
  const avgRun = useMemo(() => averagePhysicalRun(ordered), [ordered]);
  const xprog = xprogView(detail.map((item) => ({ x: item.row.player.xprog, weight: item.weight })));
  const avgScores: SectionScore[] = matrix.map((entry) => ({ title: entry.title, key: entry.key, tone: entry.tone, score: Math.round(entry.avg) }));
  const avgProfileScores = profileScoresOf(avgMix);
  const seasonsHint = `${ordered.map((row) => row.year).join(" · ")} → ${copy.avgCol.toLocaleLowerCase(locale)}`;

  const banner = (
    <ReportBanner
      kicker={copy.multiKicker}
      league={familyLabel}
      family={copy.multiSeasons(ordered.length)}
      season={span}
      seasonTag={copy.multiTag}
    />
  );

  return (
    <article className="player-report player-report-summary" lang={lang === "en" ? "en" : "pt-BR"}>
      <div className="player-report-page">
        {banner}
        <div className="player-report-body">
          <section className="player-report-mini player-report-hero">
            <PlayerPhoto
              src={tm?.photo}
              alt=""
              className="player-report-hero-photo"
              fallback={<span className="player-report-hero-photo player-report-photo-fallback">{playerInitials(main.name)}</span>}
            />
            <div className="player-report-hero-main">
              <h1>{main.name}</h1>
              <p>
                <span>{translateLabel(main.position, lang)}</span>
                <span className="player-report-dot">·</span>
                <span>{clubs.join(" → ")}</span>
                {dominant ? (
                  <>
                    <span className="player-report-dot">·</span>
                    <span>
                      {copy.avgProfileTitle}: <b>{dominant.label}</b> ({Math.round(dominant.share)}%)
                    </span>
                  </>
                ) : null}
              </p>
              {bio.length ? (
                <ul className="player-report-bio player-report-bio-mini">
                  {bio.map((item) => (
                    <li key={item.label}>
                      <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                      <span className="player-report-bio-text">
                        <span className="player-report-bio-label">{item.label}</span>
                        <strong>{item.value}</strong>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <dl className="player-report-kpis">
                <div>
                  <dt>{copy.minutesKpi(ordered.length)}</dt>
                  <dd>{totalMinutes.toLocaleString(locale)}</dd>
                </div>
                <div>
                  <dt>{copy.marketValue}</dt>
                  <dd>{tm?.market_value ? localizeMarketValue(tm.market_value, lang) : localizeSadaValue(main.sada_value, lang)}</dd>
                </div>
                <div>
                  <dt>{copy.contractUntilKpi}</dt>
                  <dd>{contractDate ?? "—"}</dd>
                </div>
              </dl>
            </div>
            {heatmap ? (
              <div className="player-report-heat player-report-heat-summary">
                <p className="player-report-label">{copy.avgHeatmapTitle}</p>
                <PlayerHeatmap playerName={main.name} heatmap={heatmap} fixed={{ width: 196, height: 127 }} />
              </div>
            ) : null}
          </section>

          {matrix.length ? <EvolutionGrid model={model} copy={copy} lang={lang} /> : null}

          {avgScores.length ? (
            <div className="player-report-charts is-twin">
              {avgProfileScores.length >= 3 ? (
                <RadarCard title={copy.profileRadar} hint={copy.avgProfileRadarHint} scores={avgProfileScores} sectors />
              ) : null}
              <RadarCard
                title={copy.avgStatRadar}
                hint={copy.blocksRadarHint}
                scores={avgScores}
                legend={{ player: main.name, median: copy.medianKey }}
              />
            </div>
          ) : null}

          <footer className="player-report-foot">
            <p className="player-report-avg-note">{copy.avgNote}</p>
            <ReportColophon generated={generated} page={copy.page(pageNumber, totalPages)} />
          </footer>
        </div>
      </div>

      <div className="player-report-page">
        {banner}
        <div className="player-report-body">
          <header className="player-report-cont">
            <strong>{main.name}</strong>
            <span>
              {familyLabel} · {span}
            </span>
          </header>

          <div className="player-report-split">
            <MetricList title={copy.strengths} hint={seasonsHint} metrics={strengths} empty={copy.noStrengths} tone="is-strong" />
            <MetricList title={copy.weaknesses} hint={seasonsHint} metrics={weaknesses} empty={copy.noWeaknesses} tone="is-weak" />
          </div>

          <TendencyXProgSection
            tendencies={tendencies}
            xprog={xprog}
            copy={copy}
            lang={lang}
            hint={copy.avgTendenciesHint}
          />

          {avgRun ? (
            <GpsCard run={avgRun} title={copy.gpsAvgTitle(ordered.length)} meta={copy.avgTendenciesHint} lang={lang} />
          ) : null}

          <footer className="player-report-foot">
            <p className="player-report-avg-note">{copy.avgNote}</p>
            <ReportColophon generated={generated} page={copy.page(pageNumber + 1, totalPages)} />
          </footer>
        </div>
      </div>
    </article>
  );
}

function parseStat(value: string): number | null {
  const parsed = Number(value.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function InsightCard({ item }: { item: Insight }) {
  return (
    <article className={`player-report-insight is-${item.tone}`}>
      <header>
        <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
        <h3>{item.title}</h3>
        <b className={item.big.length > 9 ? "is-long" : undefined}>{item.big}</b>
      </header>
      {item.visual.kind === "bars" ? (
        <ul className="insight-bars">
          {item.visual.rows.map((row) => (
            <li key={row.label} className={`is-${row.tone}`}>
              <span className="insight-bar-label">{row.label}</span>
              <span className="insight-bar-track">
                <i style={{ width: `${Math.max(2, clampPct(row.fill))}%` }} />
                {row.median ? <em /> : null}
              </span>
              <b>{row.display}</b>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="insight-spark">
          {item.visual.cols.map((col) => (
            <li key={col.label} className={`is-${col.tone}`}>
              <b>{col.value || "—"}</b>
              <span className="insight-spark-col">
                <i style={{ height: `${Math.max(3, clampPct(col.value))}%` }} />
                <em />
              </span>
              <small>{col.label}</small>
            </li>
          ))}
        </ul>
      )}
      {item.note ? <p>{item.note}</p> : null}
    </article>
  );
}

/** **negrito** inline, para os textos gerados em tom de scout. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(/\*\*(.+?)\*\*/g).map((part, index) =>
        index % 2 ? (
          <b key={index} className={/^[\d-]+$/.test(part) ? "nw" : undefined}>
            {part}
          </b>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/** Campo em miniatura: a formação inteira, com a posição do atleta destacada. */
function FormationPitch({ dots, at }: { dots: [number, number][]; at: [number, number] }) {
  const fx = (x: number) => 8 + x * 0.84;
  const fy = (y: number) => 9 + y * 1.22;
  return (
    <svg className="fit-pitch" viewBox="0 0 100 140" aria-hidden="true">
      <rect className="fit-pitch-turf" x="1.5" y="1.5" width="97" height="137" rx="4" />
      <g className="fit-pitch-lines">
        <rect x="1.5" y="1.5" width="97" height="137" rx="4" />
        <line x1="1.5" y1="70" x2="98.5" y2="70" />
        <circle cx="50" cy="70" r="11" />
        <rect x="24" y="1.5" width="52" height="22" />
        <rect x="38" y="1.5" width="24" height="9" />
        <rect x="24" y="116.5" width="52" height="22" />
        <rect x="38" y="129.5" width="24" height="9" />
      </g>
      {dots.map(([x, y], index) =>
        x === at[0] && y === at[1] ? null : (
          <circle key={index} className={index === 0 ? "fit-dot is-gk" : "fit-dot"} cx={fx(x)} cy={fy(y)} r={index === 0 ? 3.2 : 3.7} />
        ),
      )}
      <circle className="fit-halo" cx={fx(at[0])} cy={fy(at[1])} r="9" />
      <circle className="fit-hit" cx={fx(at[0])} cy={fy(at[1])} r="5.2" />
    </svg>
  );
}

/** Onde jogou (SofaScore): funções por jogo, somadas entre as temporadas do relatório. */
type PlayedRole = {
  code: string;
  label: string;
  games: number;
  starts: number;
  minutes: number;
  share: number;
  x: number | null;
  y: number | null;
  rating: number | null;
  formation: string | null;
};
type PlayedShape = {
  key: string;
  formation: string;
  slot: number;
  label: string;
  games: number;
  starts: number;
  minutes: number;
  share: number;
  rating: number | null;
  pts: ([number, number] | null)[];
};
type PlayedSummary = {
  games: number;
  span: string;
  roles: PlayedRole[];
  shapes: PlayedShape[];
  points: { x: number; y: number; code: string }[];
};

const SIDE_EN: Record<string, string> = { R: "right", C: "centre", L: "left" };

function shapeLabel(shape: { code: string; side: string | null; label: string }, lang: ReportLang): string {
  if (lang !== "en") return shape.label;
  const base = shape.code === "ST" && shape.side ? "Forward" : ROLE_EN[shape.code] ?? shape.label;
  return shape.side ? `${base} (${SIDE_EN[shape.side]})` : base;
}

const ROLE_EN: Record<string, string> = {
  GK: "Goalkeeper",
  RB: "Right-back",
  LB: "Left-back",
  RWB: "Right wing-back",
  LWB: "Left wing-back",
  CB_R: "Right centre-back",
  CB_C: "Central centre-back",
  CB_L: "Left centre-back",
  DM: "Defensive midfielder",
  CM: "Central midfielder",
  RM: "Right midfielder",
  LM: "Left midfielder",
  AM: "Attacking midfielder",
  RW: "Right winger",
  LW: "Left winger",
  ST: "Centre-forward",
};

function playedSummary(rows: SummarySheetRow[], lang: ReportLang): PlayedSummary | null {
  const acc = new Map<
    string,
    PlayedRole & { xw: number; yw: number; posW: number; ratingSum: number; ratingN: number; forms: Map<string, number> }
  >();
  const points: PlayedSummary["points"] = [];
  const shapeAcc = new Map<string, PlayedShape & { ratingSum: number; ratingN: number; bestMinutes: number }>();
  const years = new Set<string>();
  let games = 0;
  for (const row of rows) {
    const mp = row.player.match_positions;
    if (!mp?.roles?.length) continue;
    years.add(row.year);
    games += mp.games;
    for (const role of mp.roles) {
      const cur =
        acc.get(role.code) ??
        {
          ...role,
          label: lang === "en" ? ROLE_EN[role.code] ?? role.label : role.label,
          games: 0,
          starts: 0,
          minutes: 0,
          share: 0,
          xw: 0,
          yw: 0,
          posW: 0,
          ratingSum: 0,
          ratingN: 0,
          forms: new Map<string, number>(),
        };
      cur.games += role.games;
      cur.starts += role.starts;
      cur.minutes += role.minutes;
      if (role.x != null && role.y != null) {
        cur.xw += role.x * role.minutes;
        cur.yw += role.y * role.minutes;
        cur.posW += role.minutes;
      }
      if (role.rating != null) {
        cur.ratingSum += role.rating * role.games;
        cur.ratingN += role.games;
      }
      if (role.formation) cur.forms.set(role.formation, (cur.forms.get(role.formation) ?? 0) + role.starts);
      acc.set(role.code, cur);
    }
    for (const shape of mp.shapes ?? []) {
      const key = `${shape.formation}|${shape.slot}`;
      const cur =
        shapeAcc.get(key) ??
        {
          key,
          formation: shape.formation,
          slot: shape.slot,
          label: shapeLabel(shape, lang),
          games: 0,
          starts: 0,
          minutes: 0,
          share: 0,
          rating: null,
          pts: shape.pts,
          ratingSum: 0,
          ratingN: 0,
          bestMinutes: -1,
        };
      cur.games += shape.games;
      cur.starts += shape.starts;
      cur.minutes += shape.minutes;
      if (shape.rating != null) {
        cur.ratingSum += shape.rating * shape.games;
        cur.ratingN += shape.games;
      }
      // desenho do time: o da temporada com mais minutos nessa vaga
      if (shape.minutes > cur.bestMinutes) {
        cur.bestMinutes = shape.minutes;
        cur.pts = shape.pts;
      }
      shapeAcc.set(key, cur);
    }
    for (const [x, y, index] of mp.points ?? []) {
      const code = mp.roles[index]?.code;
      if (code) points.push({ x, y, code });
    }
  }
  if (games < 3) return null;
  const totalMinutes = [...acc.values()].reduce((sum, role) => sum + role.minutes, 0) || 1;
  const roles: PlayedRole[] = [...acc.values()]
    .map((role) => ({
      code: role.code,
      label: role.label,
      games: role.games,
      starts: role.starts,
      minutes: role.minutes,
      share: Math.round((100 * role.minutes) / totalMinutes),
      x: role.posW ? role.xw / role.posW : null,
      y: role.posW ? role.yw / role.posW : null,
      rating: role.ratingN ? role.ratingSum / role.ratingN : null,
      formation: [...role.forms.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    }))
    .sort((a, b) => b.minutes - a.minutes);
  const shapes: PlayedShape[] = [...shapeAcc.values()]
    .map(({ ratingSum, ratingN, bestMinutes: _best, ...shape }) => ({
      ...shape,
      share: Math.round((100 * shape.minutes) / totalMinutes),
      rating: ratingN ? ratingSum / ratingN : null,
    }))
    .sort((a, b) => b.minutes - a.minutes);
  const sorted = [...years].sort();
  const span = sorted.length > 1 ? `${sorted[0]}–${sorted[sorted.length - 1]}` : sorted[0] ?? "";
  return { games, span, roles, shapes, points };
}

/**
 * SofaScore (x: próprio gol→gol adversário, y: direita→esquerda) → campinho (x: esquerda→direita, y: ataque em cima).
 * A posição média do SofaScore é comprimida no meio (o time todo se move junto): a profundidade é esticada
 * ×1,5 em torno do meio-campo, na escala dos campinhos de formação (zagueiro ≈ 75, centroavante ≈ 30).
 */
const ssToPitch = (x: number, y: number): [number, number] => {
  const depth = Math.min(98, Math.max(2, 50 + (x - 50) * 1.5));
  return [100 - y, 100 - depth];
};
/** Funções abaixo disso (fração dos minutos) não ganham card — seguem como pontos no campinho. */
const PLAYED_MIN_SHARE = 10;

function PlayedPitch({ points, role }: { points: PlayedSummary["points"]; role: PlayedRole }) {
  const fx = (x: number) => 8 + x * 0.84;
  const fy = (y: number) => 9 + y * 1.22;
  const at = role.x != null && role.y != null ? ssToPitch(role.x, role.y) : null;
  return (
    <svg className="fit-pitch played-pitch" viewBox="0 0 100 140" aria-hidden="true">
      <rect className="fit-pitch-turf" x="1.5" y="1.5" width="97" height="137" rx="4" />
      <g className="fit-pitch-lines">
        <rect x="1.5" y="1.5" width="97" height="137" rx="4" />
        <line x1="1.5" y1="70" x2="98.5" y2="70" />
        <circle cx="50" cy="70" r="11" />
        <rect x="24" y="1.5" width="52" height="22" />
        <rect x="38" y="1.5" width="24" height="9" />
        <rect x="24" y="116.5" width="52" height="22" />
        <rect x="38" y="129.5" width="24" height="9" />
      </g>
      {points.map((point, index) => {
        const [px, py] = ssToPitch(point.x, point.y);
        const mine = point.code === role.code;
        return (
          <circle
            key={index}
            className={mine ? "played-dot is-role" : "played-dot"}
            cx={fx(px)}
            cy={fy(py)}
            r={mine ? 2.3 : 1.7}
          />
        );
      })}
      {at ? (
        <>
          <circle className="fit-halo" cx={fx(at[0])} cy={fy(at[1])} r="9" />
          <circle className="fit-hit" cx={fx(at[0])} cy={fy(at[1])} r="5.2" />
        </>
      ) : null}
    </svg>
  );
}

function PlayedRoleCard({
  role,
  points,
  main,
  copy,
  lang,
}: {
  role: PlayedRole;
  points: PlayedSummary["points"];
  main: boolean;
  copy: ReportCopy;
  lang: ReportLang;
}) {
  const fmt = (value: number) => value.toLocaleString(reportLocale(lang), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <article className={`fit-scheme played-card ${main ? "is-ideal is-best" : "is-strong"}`}>
      {main ? <span className="fit-ribbon">{copy.playedMain}</span> : null}
      <PlayedPitch points={points} role={role} />
      <div className="fit-scheme-head">
        <strong>{role.label}</strong>
        {role.rating != null ? (
          <span className={`played-rating ${gradeClass(gradeOf(role.rating))}`} title={copy.playedRating}>
            {gradeOf(role.rating)}
          </span>
        ) : null}
      </div>
      <span className="fit-scheme-tag">{copy.playedGames(role.games, role.share)}</span>
      <p>
        {copy.playedStarts(role.starts)}
        {role.formation ? (
          <>
            {" · "}
            {copy.playedFormation} <b className="nw">{role.formation}</b>
          </>
        ) : null}
      </p>
      <span className="fit-meter" aria-hidden="true">
        <i style={{ width: `${Math.max(6, role.share)}%` }} />
      </span>
    </article>
  );
}

/** Largura de cada vaga numa linha (campinho: x 0 esquerda → 100 direita; o SofaScore lista da direita para a esquerda). */
const LINE_X: Record<number, number[]> = {
  1: [50],
  2: [64, 36],
  3: [76, 50, 24],
  4: [86, 62, 38, 14],
  5: [90, 70, 50, 30, 10],
};

/**
 * Esquema limpo a partir da formação ("4-2-3-1"): goleiro + cada linha da defesa ao ataque,
 * na ordem das vagas do XI do SofaScore. Ajustes de desenho: volante central de linha de 3
 * mais recuado, pontas de trio de ataque um pouco abaixo do 9, alas de linha de 5 adiantados.
 */
function formationLayout(formation: string): ([number, number] | null)[] | null {
  const lines = formation.split("-").map(Number);
  if (lines.length < 2 || lines.some((n) => !Number.isFinite(n) || n < 1) || lines.reduce((a, b) => a + b, 0) !== 10) return null;
  const out: ([number, number] | null)[] = [[50, 95]];
  const back = 77;
  const front = lines[lines.length - 1] === 1 ? 17 : 20;
  lines.forEach((count, i) => {
    const depth = back - ((back - front) * i) / (lines.length - 1);
    const xs = LINE_X[count] ?? Array.from({ length: count }, (_, j) => 90 - (80 * j) / Math.max(1, count - 1));
    const isFirst = i === 0;
    const isLast = i === lines.length - 1;
    xs.forEach((x, j) => {
      let y = depth;
      const wide = count >= 3 && (j === 0 || j === count - 1);
      if (count === 5 && wide) y -= isFirst ? 9 : 4; // alas
      if (!isFirst && !isLast && count === 3 && j === 1 && lines.length === 3) y += 7; // volante do 4-3-3 / 3-5-2
      if (!isFirst && !isLast && count === 5 && j === 2) y += 6;
      if (isLast && count === 3 && wide) y += 6; // pontas do trio
      out.push([x, y]);
    });
  });
  return out;
}

/** Esquema do time com a vaga do atleta em destaque. */
function ShapePitch({ shape }: { shape: PlayedShape }) {
  const fx = (x: number) => 8 + x * 0.84;
  const fy = (y: number) => 9 + y * 1.22;
  const spots = formationLayout(shape.formation) ?? shape.pts.map((pt) => (pt ? ssToPitch(pt[0], pt[1]) : null));
  const mine = spots[shape.slot];
  return (
    <svg className="fit-pitch played-pitch" viewBox="0 0 100 140" aria-hidden="true">
      <rect className="fit-pitch-turf" x="1.5" y="1.5" width="97" height="137" rx="4" />
      <g className="fit-pitch-lines">
        <rect x="1.5" y="1.5" width="97" height="137" rx="4" />
        <line x1="1.5" y1="70" x2="98.5" y2="70" />
        <circle cx="50" cy="70" r="11" />
        <rect x="24" y="1.5" width="52" height="22" />
        <rect x="38" y="1.5" width="24" height="9" />
        <rect x="24" y="116.5" width="52" height="22" />
        <rect x="38" y="129.5" width="24" height="9" />
      </g>
      {spots.map((spot, index) =>
        spot && index !== shape.slot ? (
          <circle
            key={index}
            className={index === 0 ? "fit-dot is-gk" : "fit-dot"}
            cx={fx(spot[0])}
            cy={fy(spot[1])}
            r={index === 0 ? 3.2 : 3.7}
          />
        ) : null,
      )}
      {mine ? (
        <>
          <circle className="fit-halo" cx={fx(mine[0])} cy={fy(mine[1])} r="9" />
          <circle className="fit-hit" cx={fx(mine[0])} cy={fy(mine[1])} r="5.2" />
        </>
      ) : null}
    </svg>
  );
}

function PlayedShapeCard({
  shape,
  main,
  copy,
  bestRole = null,
}: {
  shape: PlayedShape;
  main: boolean;
  copy: ReportCopy;
  bestRole?: string | null;
}) {
  return (
    <article className={`fit-scheme played-card ${main ? "is-ideal is-best" : "is-strong"}`}>
      {main ? <span className="fit-ribbon">{copy.playedMain}</span> : null}
      <ShapePitch shape={shape} />
      <div className="fit-scheme-head">
        <strong>{shape.label}</strong>
        {shape.rating != null ? (
          <span className={`played-rating ${gradeClass(gradeOf(shape.rating))}`} title={copy.playedRating}>
            {gradeOf(shape.rating)}
          </span>
        ) : null}
      </div>
      <span className="fit-scheme-tag">
        <b className="played-formation nw">{shape.formation}</b> · {copy.playedGames(shape.games, shape.share)}
      </span>
      <p>{copy.playedStarts(shape.starts)}</p>
      {bestRole ? (
        <p className="played-best-role">
          <b>{copy.roleBest}</b> {bestRole}
        </p>
      ) : null}
      <span className="fit-meter" aria-hidden="true">
        <i style={{ width: `${Math.max(6, shape.share)}%` }} />
      </span>
    </article>
  );
}

const fitTone = (score: number) => (score >= 75 ? "is-ideal" : score >= 62 ? "is-strong" : "is-good");

function FitEvidence({ items }: { items: { label: string; pct: number }[] }) {
  if (!items.length) return null;
  return (
    <ul className="fit-evidence">
      {items.map((item) => (
        <li key={item.label} className={percentileTone(item.pct)}>
          <span>{item.label}</span>
          <b>{item.pct}</b>
        </li>
      ))}
    </ul>
  );
}

function FitSchemeCard({ item, best, copy }: { item: FitScheme; best: boolean; copy: ReportCopy }) {
  return (
    <article className={`fit-scheme ${item.cross ? "is-cross" : fitTone(item.score)}${best ? " is-best" : ""}`}>
      {best || item.cross ? <span className="fit-ribbon">{item.cross ? copy.fitCross : copy.fitBest}</span> : null}
      <FormationPitch dots={item.dots} at={item.at} />
      {item.moveLabel ? (
        <p className="fit-move-label">
          <i className="fa-solid fa-arrow-right-long" aria-hidden="true" />
          {item.moveLabel}
        </p>
      ) : null}
      <div className="fit-scheme-head">
        <strong>{item.formation}</strong>
        <span className="fit-level">{item.level}</span>
      </div>
      <span className="fit-scheme-tag">{item.tag}</span>
      <h3>{item.slot}</h3>
      {item.fm ? <span className="fit-fm">FM27 · {item.fm}</span> : null}
      <p>{item.why}</p>
      {item.oop ? (
        <p className="fit-oop">
          <b>{copy.fitOop}</b> {item.oop.name}
          {item.oop.fm ? <em> · {item.oop.fm}</em> : null}
        </p>
      ) : null}
      <FitEvidence items={item.evidence} />
      <span className="fit-meter" aria-hidden="true">
        <i style={{ width: `${Math.max(6, item.score)}%` }} />
      </span>
    </article>
  );
}

function ReportStars({ value }: { value: number }) {
  return (
    <span className="report-stars" aria-label={`${value}/5`}>
      {"★".repeat(value)}
      <i>{"★".repeat(5 - value)}</i>
    </span>
  );
}

function RoleStarRow({ role, best, lang, copy }: { role: { r: string; st: number; pct: number }; best: boolean; lang: ReportLang; copy: ReportCopy }) {
  return (
    <li className={`fit-role report-role${best ? " is-main is-ideal" : role.st >= 4 ? " is-strong" : " is-good"}`}>
      <div className="fit-role-text">
        <h3>{roleLabel(role.r, lang)}</h3>
        <p>{roleDesc(role.r, lang)}</p>
      </div>
      <div className="report-role-score">
        <ReportStars value={role.st} />
        <small>{copy.roleBetter(Math.min(99, Math.round(role.pct)))}</small>
      </div>
    </li>
  );
}

function FitRoleRow({ item, index, copy }: { item: FitRole; index: number; copy: ReportCopy }) {
  return (
    <li className={`fit-role ${item.cross ? "is-cross" : fitTone(item.score)}${item.main ? " is-main" : ""}`}>
      <span className="fit-role-n">{item.cross ? <i className="fa-solid fa-right-left" aria-hidden="true" /> : index + 1}</span>
      <div className="fit-role-text">
        <h3>
          {item.name}
          {item.fm ? <span className="fit-fm"> · {item.fm}</span> : null}
        </h3>
        <p>{item.blurb}</p>
        {item.oop ? (
          <p className="fit-oop">
            <b>{copy.fitOop}</b> {item.oop.name}
            {item.oop.fm ? <em> · {item.oop.fm}</em> : null}
          </p>
        ) : null}
      </div>
      <FitEvidence items={item.evidence} />
      <div className="fit-role-meter">
        <span className="fit-meter" aria-hidden="true">
          <i style={{ width: `${Math.max(6, item.score)}%` }} />
        </span>
        <b>{item.level}</b>
      </div>
    </li>
  );
}

/** Páginas finais: leitura do scout (estatística + síntese) e encaixe tático. */
export function AnalystSheet({
  rows,
  family,
  lang,
  pageNumber,
  totalPages,
}: {
  rows: SummarySheetRow[];
  family: PositionFamily;
  lang: ReportLang;
  pageNumber: number;
  totalPages: number;
}) {
  const copy: ReportCopy = REPORT_COPY[lang];
  const locale = reportLocale(lang);
  const familyLabel = translateLabel(familyBySlug(family).label, lang);
  const generated = copy.generated(
    new Date().toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }),
  );
  const model = useMemo(() => buildSummaryModel(rows, lang), [rows, lang]);
  const { ordered, detail, avgMix, matrix, avgMetrics, clubs, span } = model;
  const main = rows[0].player;
  const tm = main.transfermarkt;
  const multi = ordered.length > 1;
  const dominant = avgMix[0] ?? null;
  const totalMinutes = ordered.reduce((sum, row) => sum + (row.player.minutes ?? 0), 0);
  const contractDate = formatIso(tm?.contract_until, lang);
  const age = main.birth_year ? new Date().getFullYear() - main.birth_year : null;
  const foot = formatFoot(main.foot);
  const contractMonthsLeft = (() => {
    const [y, m] = (tm?.contract_until ?? "").split("-").map(Number);
    if (!y || !m) return null;
    const now = new Date();
    return (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth());
  })();
  const leagues = [...new Set(rows.map((row) => row.poolName ?? row.leagueName).filter(Boolean))].join(" / ");
  const badges = useMemo(() => playerStatBadges(main), [main]);
  const toneByBadge = useMemo(() => {
    const tones = new Map<string, string>();
    for (const option of badgeCatalogForFamily(family)) tones.set(option.key, option.tone);
    return tones;
  }, [family]);
  const heatmap = useMemo(() => mergedSummaryHeatmap(ordered), [ordered]);
  const bio = useMemo(() => reportBio(main, lang), [main, lang]);

  const sumStat = (label: string) => {
    const values = ordered.map((row) => parseStat(metricDisplay(row.player, label)));
    return values.every((value) => value != null) ? values.reduce((a, b) => (a ?? 0) + (b ?? 0), 0) : null;
  };
  const goals = ordered.reduce((sum, row) => sum + (row.player.goals ?? 0), 0);
  const assists = ordered.reduce((sum, row) => sum + (row.player.assists ?? 0), 0);
  const xgSum = sumStat("xG");
  const xaSum = sumStat("xA");
  const marketValue = tm?.market_value ? localizeMarketValue(tm.market_value, lang) : localizeSadaValue(main.sada_value, lang);

  const side = useMemo<"left" | "right" | null>(() => {
    const text = `${main.position} ${main.foot ?? ""}`.toLocaleLowerCase("pt-BR");
    if (/esquerd|canhot|left/.test(text)) return "left";
    if (/direit|destr|right/.test(text)) return "right";
    return null;
  }, [main.position, main.foot]);

  const report = useMemo(() => {
    const avgRun = averagePhysicalRun(ordered);
    const xprog = xprogView(detail.map((item) => ({ x: item.row.player.xprog, weight: item.weight })));
    return buildInsights({
      lang,
      name: main.name,
      family,
      position: translateLabel(main.position, lang),
      profile: dominant
        ? {
            label: dominant.label,
            raw: dominant.raw,
            share: dominant.share,
            second: avgMix[1] ? { label: avgMix[1].label, share: avgMix[1].share } : null,
          }
        : null,
      profiles: avgMix.map((item) => ({ label: item.raw, share: item.share })),
      side,
      seasons: ordered.map((row) => ({
        year: row.year,
        club: row.player.display_club ?? row.player.club,
        minutes: row.player.minutes ?? 0,
        minutesPct: row.player.minutes_pct ?? null,
      })),
      blocks: matrix.map((entry) => ({ title: entry.title, tone: entry.tone, cells: entry.cells, avg: entry.avg })),
      metrics: avgMetrics,
      errorsLabel: translateLabel("Erros Totais", lang),
      xprog,
      production: { goals, assists, xg: xgSum, xa: xaSum, minutes: totalMinutes },
      person: {
        age,
        heightCm: main.height ?? null,
        foot: foot ? translateLabel(foot, lang).toLocaleLowerCase(lang === "en" ? "en-GB" : "pt-BR") : null,
        contractDate,
        contractMonths: contractMonthsLeft,
        marketValue,
      },
      physical: avgRun ? reportRunRows(avgRun, lang).map((metric) => ({ key: metric.key, label: metric.label, value: metric.value, pct: metric.pct ?? null })) : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordered, detail, matrix, avgMetrics, avgMix, dominant, main, family, side, totalMinutes, lang, copy]);

  const currentClub = clubs[clubs.length - 1] ?? main.display_club ?? main.club;
  const passedBy = [...new Set(clubs)];
  const facts = [
    {
      key: "minutes",
      icon: "fa-stopwatch",
      label: multi ? copy.minutesKpi(ordered.length) : copy.minutes,
      value: totalMinutes.toLocaleString(locale),
      sub: multi ? span : main.minutes_pct != null ? copy.minutesShare(Math.round(main.minutes_pct)) : null,
    },
    { key: "goals", icon: "fa-futbol", label: copy.goals, value: goals.toLocaleString(locale), sub: xgSum != null ? `xG ${fmtNum(xgSum, 1, lang)}` : null },
    { key: "assists", icon: "fa-shoe-prints", label: copy.assists, value: assists.toLocaleString(locale), sub: xaSum != null ? `xA ${fmtNum(xaSum, 1, lang)}` : null },
    { key: "market", icon: "fa-euro-sign", label: copy.marketValue, value: marketValue, sub: tm?.on_loan_from ? copy.onLoan(tm.on_loan_from) : null },
    {
      key: "contract",
      icon: "fa-file-signature",
      label: copy.contract,
      value: localizeContract(tm?.contract_remaining, lang),
      sub: contractDate ? copy.contractUntil(contractDate) : null,
    },
  ];

  const fit = report.fit;
  const mixChips = avgMix.slice(0, 3);
  const roleRows = sortedRoles(rows.find((row) => row.player.role_fit)?.player.role_fit);
  const bestRoleName = roleRows[0] ? roleLabel(roleRows[0].r, lang) : null;
  const played = useMemo(() => playedSummary(ordered, lang), [ordered, lang]);

  return (
    <article className="player-report player-report-analyst" lang={lang === "en" ? "en" : "pt-BR"}>
      <div className="player-report-page">
        <ReportBanner
          kicker={copy.insightsKicker}
          league={multi ? familyLabel : leagues}
          family={multi ? copy.multiSeasons(ordered.length) : familyLabel}
          season={span}
          seasonTag={multi ? copy.multiTag : copy.seasonTag}
        />
        <div className="player-report-body">
          <section className="player-report-identity">
            <PlayerPhoto
              src={tm?.photo}
              alt=""
              className="player-report-photo"
              fallback={<span className="player-report-photo player-report-photo-fallback">{playerInitials(main.name)}</span>}
            />
            <div className="player-report-who">
              <p className="player-report-eyebrow">{translateLabel(main.position, lang)}</p>
              <h1>{main.name}</h1>
              <p className="player-report-club">
                <ClubLogo club={currentClub} size={16} />
                <span>{currentClub}</span>
              </p>
              {passedBy.length > 1 ? (
                <p className="player-report-trail">
                  {span} · {passedBy.join(" · ")}
                </p>
              ) : null}
              {bio.length ? (
                <ul className="player-report-bio">
                  {bio.map((item) => (
                    <li key={item.label}>
                      <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                      <span className="player-report-bio-text">
                        <span className="player-report-bio-label">{item.label}</span>
                        <strong>{item.value}</strong>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="player-report-heat">
              <p className="player-report-label">{multi ? copy.avgHeatmapTitle : copy.heatmap}</p>
              {heatmap ? (
                <PlayerHeatmap playerName={main.name} heatmap={heatmap} fixed={{ width: 176, height: 114 }} />
              ) : (
                <p className="player-report-heat-empty">{copy.heatmapEmpty}</p>
              )}
            </div>
          </section>

          <dl className="player-report-facts">
            {facts.map((fact) => (
              <div key={fact.key}>
                <dt>
                  <i className={`fa-solid ${fact.icon}`} aria-hidden="true" />
                  {fact.label}
                </dt>
                <dd>
                  {fact.value}
                  {fact.sub ? <small>{fact.sub}</small> : null}
                </dd>
              </div>
            ))}
          </dl>

          <section className="player-report-synth player-report-story">
            <div>
              <p className="player-report-label">{copy.synthesis}</p>
              <h2 className="player-report-story-headline">
                <RichText text={report.story.headline} />
              </h2>
              <div className="player-report-synth-text">
                {report.story.body.map((text, index) => (
                  <p key={index} className={fit && index === report.story.body.length - 1 ? "is-verdict" : undefined}>
                    <RichText text={text} />
                  </p>
                ))}
              </div>
            </div>
            {badges.length ? (
              <BadgeChips badges={badges.slice(0, 4)} toneOf={(key) => toneByBadge.get(key) ?? "passes"} lang={lang} />
            ) : null}
          </section>

          <section>
            <h2 className="player-report-heading">{copy.quickRead}</h2>
            <div className="player-report-insights">
              {report.insights.map((item) => (
                <InsightCard key={item.title} item={item} />
              ))}
            </div>
          </section>

          <section className={`player-report-card player-report-keynums${ordered.length >= 9 ? " is-dense" : ""}`}>
            <header className="player-report-card-head">
              <h2>{copy.keyNumbers}</h2>
              <span>{leagues}</span>
            </header>
            <table className="player-report-seasons">
              <thead>
                <tr>
                  <th>{copy.seasonTag}</th>
                  <th>{copy.club}</th>
                  <th>{copy.position}</th>
                  <th className="tabular">{copy.minutes}</th>
                  <th className="tabular">G</th>
                  <th className="tabular">A</th>
                  <th className="tabular">xG</th>
                  <th className="tabular">xA</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((row) => {
                  const one = (label: string) => {
                    const v = parseStat(metricDisplay(row.player, label));
                    return v == null ? "—" : fmtNum(v, 1, lang);
                  };
                  return (
                    <tr key={`${row.year}-${row.leagueName}`}>
                      <th scope="row">
                        {row.year}
                        <small>{row.leagueName}</small>
                      </th>
                      <td>{row.player.display_club ?? row.player.club}</td>
                      <td>{translateLabel(row.player.position, lang)}</td>
                      <td className="tabular">
                        {row.player.minutes.toLocaleString(locale)}
                        {row.player.minutes_pct != null ? <small> ({Math.round(row.player.minutes_pct)}%)</small> : null}
                      </td>
                      <td className="tabular">{row.player.goals}</td>
                      <td className="tabular">{row.player.assists}</td>
                      <td className="tabular">{one("xG")}</td>
                      <td className="tabular">{one("xA")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <footer className="player-report-foot">
            <p className="player-report-avg-note">{copy.insightsNote(copy.pool(familyLabel, leagues))}</p>
            <ReportColophon generated={generated} page={copy.page(pageNumber, totalPages)} />
          </footer>
        </div>
      </div>

      <div className="player-report-page fit-page">
        <ReportBanner
          kicker={copy.fitKicker}
          league={multi ? familyLabel : leagues}
          family={multi ? copy.multiSeasons(ordered.length) : familyLabel}
          season={span}
          seasonTag={multi ? copy.multiTag : copy.seasonTag}
        />
        <div className="player-report-body">
          <header className="player-report-cont fit-cont">
            <strong>{main.name}</strong>
            <span>
              {translateLabel(main.position, lang)} · {currentClub}
              {age != null ? ` · ${copy.bioYears(age)}` : ""}
            </span>
          </header>

          {fit ? (
            <>
              <section className="fit-verdict">
                <i className="fa-solid fa-bullseye" aria-hidden="true" />
                <div>
                  <p className="player-report-label">{copy.fitTitle}</p>
                  <p className="fit-verdict-text">
                    <RichText
                      text={
                        bestRoleName
                          ? copy.roleVerdict(bestRoleName, translateLabel(reportProfileName(main), lang))
                          : fit.verdict
                      }
                    />
                  </p>
                  {mixChips.length ? (
                    <ul className="fit-mix">
                      {mixChips.map((item) => (
                        <li key={item.label}>
                          <i style={{ background: profileAccent(item.raw) }} aria-hidden="true" />
                          {item.label}
                          <b>{Math.round(item.share)}%</b>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>

              {played ? (
                <section>
                  <h2 className="player-report-heading">
                    {copy.playedTitle}
                    <small className="played-sub">
                      {played.shapes.length
                        ? copy.playedShapeSub(played.games, played.span)
                        : copy.playedSub(played.games, played.span)}
                    </small>
                  </h2>
                  <div className="fit-schemes">
                    {played.shapes.length
                      ? played.shapes
                          .filter((shape, index) => index === 0 || shape.share >= PLAYED_MIN_SHARE)
                          .slice(0, 3)
                          .map((shape, index) => (
                            <PlayedShapeCard
                              key={shape.key}
                              shape={shape}
                              main={index === 0}
                              copy={copy}
                              bestRole={index === 0 ? bestRoleName : null}
                            />
                          ))
                      : played.roles
                      .filter((role, index) => index === 0 || role.share >= PLAYED_MIN_SHARE)
                      .slice(0, 3)
                      .map((role, index) => (
                      <PlayedRoleCard
                        key={role.code}
                        role={role}
                        points={played.points}
                        main={index === 0}
                        copy={copy}
                        lang={lang}
                      />
                    ))}
                  </div>
                  <p className="fit-legend">
                    <i aria-hidden="true" />
                    {played.shapes.length ? copy.playedShapeLegend : copy.playedLegend}
                  </p>
                </section>
              ) : (
                <section>
                  <h2 className="player-report-heading">{copy.fitSchemes}</h2>
                  <div className="fit-schemes">
                    {fit.schemes.map((item, index) => (
                      <FitSchemeCard key={item.formation} item={item} best={index === 0} copy={copy} />
                    ))}
                  </div>
                  <p className="fit-legend">
                    <i aria-hidden="true" />
                    {copy.fitHere}
                  </p>
                </section>
              )}

              {roleRows.length ? (
                <section>
                  <h2 className="player-report-heading">
                    {copy.rolesTitle}
                    <small className="played-sub">{copy.rolesSub}</small>
                  </h2>
                  <ol className="fit-roles report-roles">
                    {roleRows.map((role, index) => (
                      <RoleStarRow key={role.r} role={role} best={index === 0} lang={lang} copy={copy} />
                    ))}
                  </ol>
                </section>
              ) : (
                <section>
                  <h2 className="player-report-heading">{copy.fitRoles}</h2>
                  <ol className="fit-roles">
                    {fit.roles.map((item, index) => (
                      <FitRoleRow key={item.name} item={item} index={index} copy={copy} />
                    ))}
                  </ol>
                </section>
              )}
            </>
          ) : (
            <p className="player-report-heat-empty">{copy.heatmapEmpty}</p>
          )}

          <footer className="player-report-foot">
            <p className="player-report-avg-note">{roleRows.length ? copy.roleNote : copy.fitNote}</p>
            <ReportColophon generated={generated} page={copy.page(pageNumber + 1, totalPages)} />
          </footer>
        </div>
      </div>
    </article>
  );
}

// ── Página de similares (PDF) ─────────────────────────────────────────────
const SIMILAR_MIN = 75;
/** Por seção: liga + divisão de baixo, e o outro site SADA. */
const SIMILAR_LIMIT = 5;
/** Outro site: ligas diferentes, régua mais larga — o percentual aparece no cartão. */
const SIMILAR_PEER_MIN = 60;

type SimilarSection = {
  hits: SimilarPlayerHit[];
  /** Nomes das ligas pesquisadas (rótulo da seção). */
  leagueNames: string[];
  minSimilarity: number;
  /** Outro site SADA: nome ("SADA Brasil") e origem (escudos/fichas de lá). */
  site?: string;
  origin?: string;
  /** Nome legível por id de liga do outro site (`peer:serie-a` → "Série A"). */
  peerLeagueNames?: Record<string, string>;
};

type SimilarSheetData = {
  season: string;
  sourceValue: number | null;
  local: SimilarSection | null;
  peer: SimilarSection | null;
};

function eurShort(value: number | null | undefined, lang: ReportLang, estimate = false): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const star = estimate ? "*" : "";
  if (lang === "en") {
    if (value >= 1_000_000) return `€${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}m${star}`;
    return `€${Math.round(value / 1_000)}k${star}`;
  }
  if (value >= 1_000_000) return `€ ${(value / 1_000_000).toFixed(1).replace(".", ",").replace(/,0$/, "")} mi${star}`;
  return `€ ${Math.round(value / 1_000)} mil${star}`;
}

function SimilarityRing({ value }: { value: number }) {
  const r = 15.5;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <svg className="sim-ring" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r={r} className="sim-ring-track" />
      <circle
        cx="20"
        cy="20"
        r={r}
        className="sim-ring-fill"
        strokeDasharray={`${(pct / 100) * circ} ${circ}`}
        transform="rotate(-90 20 20)"
      />
      <text x="20" y="22.6" textAnchor="middle" className="sim-ring-text">
        {Math.round(pct)}
        <tspan className="sim-ring-unit">%</tspan>
      </text>
    </svg>
  );
}

function SimilarCard({
  hit,
  index,
  section,
  refValue,
  seasonYear,
  lang,
}: {
  hit: SimilarPlayerHit;
  index: number;
  section: SimilarSection;
  refValue: number | null;
  seasonYear: number;
  lang: ReportLang;
}) {
  const en = lang === "en";
  const copy: ReportCopy = REPORT_COPY[lang];
  const locale = reportLocale(lang);
  const info = hit.info ?? {};
  const age = hit.birth_year ? seasonYear - hit.birth_year : null;
  const foot = formatFoot(info.foot);
  const value = info.market_value_eur ?? null;
  const ratio = value != null && refValue ? Math.round((value / refValue) * 100) : null;
  const contract = formatIso(info.contract_until, lang);
  const leagueName =
    hit.competition ??
    section.peerLeagueNames?.[hit.league ?? ""] ??
    getLeague(hit.league ?? "")?.name ??
    hit.league ??
    "";
  const facts = [
    { label: en ? "Age" : "Idade", value: age != null ? String(age) : "—" },
    { label: en ? "Height" : "Altura", value: info.height ? `${info.height} cm` : "—" },
    { label: en ? "Foot" : "Pé", value: foot ? translateLabel(foot, lang) : "—" },
    { label: en ? "Nation" : "País", value: translateNationality(info.nationality, lang) ?? "—" },
    {
      label: en ? "Minutes" : "Minutos",
      value: (hit.minutes ?? 0).toLocaleString(locale),
      sub: info.minutes_pct != null ? `${Math.round(info.minutes_pct)}%` : null,
    },
    { label: en ? "G · A" : "G · A", value: `${info.goals ?? 0} · ${info.assists ?? 0}` },
    { label: en ? "Rating" : "Nota", value: fmtNum(hit.rating, 1, lang) },
    { label: en ? "Contract" : "Contrato", value: contract ?? "—" },
  ];
  const logoSrc = section.origin ? `${section.origin}/clubs/${clubSlug(hit.club)}.png` : undefined;
  return (
    <li className={`sim-card${section.site ? " is-peer" : ""}`}>
      <div className="sim-rank">
        <span>{index + 1}</span>
        <SimilarityRing value={hit.similarity} />
      </div>
      <PlayerPhoto
        src={hit.photo}
        alt=""
        className="sim-photo"
        fallback={<span className="sim-photo sim-photo-fallback">{playerInitials(hit.name)}</span>}
      />
      <div className="sim-who">
        <h2>{hit.name}</h2>
        <p className="sim-club">
          <ClubLogo club={hit.club} size={11} src={logoSrc} />
          <span>{hit.club}</span>
        </p>
        <p className="sim-tags">
          <span className="sim-tag sim-tag-league">
            {leagueName} · {hit.season}
          </span>
          {info.archetype ? (
            <span className="sim-tag sim-tag-profile">
              {translateLabel(info.archetype, lang)}
              {info.archetype_badge ? ` · ${translateLabel(info.archetype_badge, lang)}` : ""}
            </span>
          ) : info.position ? (
            <span className="sim-tag">{translateLabel(info.position, lang)}</span>
          ) : null}
        </p>
      </div>
      <dl className="sim-facts">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>
              {fact.value}
              {fact.sub ? <small>{fact.sub}</small> : null}
            </dd>
          </div>
        ))}
      </dl>
      <div className="sim-value">
        <span className="sim-value-label">{copy.marketValue}</span>
        <strong>{eurShort(value, lang, info.value_is_estimate)}</strong>
        {ratio != null ? (
          <>
            <span className="sim-value-bar">
              <i style={{ width: `${Math.max(3, Math.min(100, ratio))}%` }} />
            </span>
            <small>{en ? `${ratio}% of the reference` : `${ratio}% da referência`}</small>
          </>
        ) : null}
      </div>
    </li>
  );
}

function SimilarSectionBlock({
  section,
  title,
  criteria,
  refValue,
  seasonYear,
  lang,
}: {
  section: SimilarSection;
  title: string;
  criteria: string[];
  refValue: number | null;
  seasonYear: number;
  lang: ReportLang;
}) {
  return (
    <section className={`sim-section${section.site ? " is-peer" : ""}`}>
      <header className="sim-section-head">
        <h3>{title}</h3>
        <ul className="sim-criteria">
          {criteria.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </header>
      <ol className="sim-list">
        {section.hits.map((hit, index) => (
          <SimilarCard
            key={`${hit.league}|${hit.season}|${hit.player_id}`}
            hit={hit}
            index={index}
            section={section}
            refValue={refValue}
            seasonYear={seasonYear}
            lang={lang}
          />
        ))}
      </ol>
    </section>
  );
}

export function SimilarSheet({
  player,
  family,
  lang,
  data,
  pageNumber,
  totalPages,
}: {
  player: PlayerProfile;
  family: PositionFamily;
  lang: ReportLang;
  data: SimilarSheetData;
  pageNumber: number;
  totalPages: number;
}) {
  const en = lang === "en";
  const copy: ReportCopy = REPORT_COPY[lang];
  const locale = reportLocale(lang);
  const generated = copy.generated(new Date().toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }));
  const familyLabel = translateLabel(familyBySlug(family).label, lang);
  const tm = player.transfermarkt;
  const refValue = data.sourceValue;
  const refEstimate = tm?.market_value_eur == null && player.sada_value != null;
  const allHits = [...(data.local?.hits ?? []), ...(data.peer?.hits ?? [])];
  const values = allHits.map((hit) => hit.info?.market_value_eur).filter((v): v is number => v != null);
  const avgValue = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const avgSim = allHits.reduce((sum, hit) => sum + hit.similarity, 0) / (allHits.length || 1);
  const seasonYear = Number(data.season) || new Date().getFullYear();
  const refProfile = player.cluster?.archetype_label ?? player.profile;
  const valueCap =
    refValue != null ? (en ? `Value up to ${eurShort(refValue, lang, refEstimate)}` : `Valor até ${eurShort(refValue, lang, refEstimate)}`) : null;
  const sectionCriteria = (section: SimilarSection) =>
    [en ? `Similarity ≥ ${section.minSimilarity}%` : `Similaridade ≥ ${section.minSimilarity}%`, valueCap].filter(
      Boolean,
    ) as string[];
  const bannerLeague = data.local?.leagueNames[0] ?? data.peer?.site ?? "";

  return (
    <article className="player-report player-report-similar" lang={en ? "en" : "pt-BR"}>
      <div className="player-report-page">
        <ReportBanner
          kicker={en ? "Similar, cheaper players" : "Similares mais baratos"}
          league={bannerLeague}
          family={familyLabel}
          season={data.season}
          seasonTag={copy.seasonTag}
        />
        <div className="player-report-body sim-body">
          <section className="sim-ref">
            <PlayerPhoto
              src={tm?.photo}
              alt=""
              className="sim-ref-photo"
              fallback={<span className="sim-ref-photo sim-photo-fallback">{playerInitials(player.name)}</span>}
            />
            <div className="sim-ref-who">
              <p className="sim-eyebrow">{en ? "Reference" : "Referência"}</p>
              <h1>{player.name}</h1>
              <p className="sim-ref-club">
                <ClubLogo club={player.display_club ?? player.club} size={14} />
                <span>{player.display_club ?? player.club}</span>
                {refProfile ? <em>{translateLabel(refProfile, lang)}</em> : null}
              </p>
            </div>
            <dl className="sim-ref-kpis">
              <div>
                <dt>{copy.marketValue}</dt>
                <dd>{eurShort(refValue, lang, refEstimate)}</dd>
              </div>
              <div>
                <dt>{en ? "Matches" : "Encontrados"}</dt>
                <dd>{allHits.length}</dd>
              </div>
              <div>
                <dt>{en ? "Avg. similarity" : "Similaridade média"}</dt>
                <dd>{Math.round(avgSim)}%</dd>
              </div>
              <div>
                <dt>{en ? "Avg. value" : "Valor médio"}</dt>
                <dd>{eurShort(avgValue, lang)}</dd>
              </div>
            </dl>
          </section>

          {data.local ? (
            <SimilarSectionBlock
              section={data.local}
              title={`${en ? "Same league and division below" : "Mesma liga e divisão inferior"} · ${data.local.leagueNames.join(en ? " and " : " e ")}`}
              criteria={sectionCriteria(data.local)}
              refValue={refValue}
              seasonYear={seasonYear}
              lang={lang}
            />
          ) : null}

          {data.peer ? (
            <SimilarSectionBlock
              section={data.peer}
              title={`${data.peer.site ?? (en ? "Other SADA site" : "Outro site SADA")} · ${data.peer.leagueNames.join(", ")}`}
              criteria={sectionCriteria(data.peer)}
              refValue={refValue}
              seasonYear={seasonYear}
              lang={lang}
            />
          ) : null}

          <footer className="player-report-foot">
            <p className="player-report-avg-note">
              {en
                ? `Similarity = style and level in the season (same model as the Similar players tool), percentiles within each league; athletes with 600+ minutes, top ${SIMILAR_LIMIT} per section by similarity among those worth no more than the reference. Value: Transfermarkt; * SADA estimate when Transfermarkt has none.`
                : `Similaridade = estilo e nível na temporada (mesmo modelo da ferramenta Similares), percentis dentro de cada liga; atletas com 600+ minutos, top ${SIMILAR_LIMIT} por seção entre os que valem no máximo o mesmo que a referência. Valor: Transfermarkt; * estimativa SADA quando o Transfermarkt não tem.`}
            </p>
            <ReportColophon generated={generated} page={copy.page(pageNumber, totalPages)} />
          </footer>
        </div>
      </div>
    </article>
  );
}

/**
 * Ligas do outro site que aparecem nos achados (o título não lista o catálogo
 * inteiro). Várias ligas de países diferentes → só os países ("Uruguai, Peru").
 */
function peerLeagueSummary(leagues: { id: string; name: string; group?: string }[], hits: SimilarPlayerHit[]): string[] {
  const used = new Set<string>(hits.map((hit) => hit.league ?? ""));
  const found = leagues.filter((item) => used.has(`peer:${item.id}`));
  const groups = [...new Set(found.map((item) => item.group).filter((group): group is string => Boolean(group)))];
  return groups.length > 1 ? groups : found.map((item) => item.name);
}

type ReportSheetSpec = {
  player: PlayerProfile;
  /** Season year evaluated on this sheet (for the summary page and the banner). */
  seasonYear: string;
  leagueName: string;
  poolName?: string;
  archiveSeasonLabel?: string;
  skipProjection?: boolean;
};

type ArchiveRow = {
  league: string;
  season: string;
  competition?: string | null;
  minutes?: number;
  key: string;
};

export function PlayerReportButton({
  player,
  scoutPlayer,
  family,
  players,
  primaryArchiveLabel,
  cta,
}: {
  player: PlayerProfile;
  scoutPlayer?: PlayerProfile;
  family: PositionFamily;
  players: PlayerProfile[];
  primaryArchiveLabel?: string;
  cta?: boolean;
}) {
  const { leagueId, name: currentLeagueName, season: currentSeason } = useLeague();
  const scout = scoutPlayer ?? player;
  const { beginLoad, endLoad } = useLoading();
  const [mounted, setMounted] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [lang, setLang] = useState<ReportLang>("pt");
  const [menuOpen, setMenuOpen] = useState(false);
  const [printRequest, setPrintRequest] = useState(0);
  const [reportSheets, setReportSheets] = useState<ReportSheetSpec[]>([
    { player, seasonYear: "", leagueName: "", skipProjection: false },
  ]);
  const [includeArchive, setIncludeArchive] = useState<Record<string, boolean>>({});
  const [similarData, setSimilarData] = useState<SimilarSheetData | null>(null);
  // posição analisada: a da ficha ou uma segunda posição (ficha adaptada, build_alt_positions.py)
  const [altPositions, setAltPositions] = useState<{ family: PositionFamily; minutes: number; share: number }[]>([]);
  const [pickedFamily, setPickedFamily] = useState<PositionFamily>(family);
  const [reportFamily, setReportFamily] = useState<PositionFamily>(family);
  const [altPool, setAltPool] = useState<PlayerProfile[]>([]);
  const [registryRows, setRegistryRows] = useState<{ league: string; season: string; competition?: string | null; minutes?: number }[] | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Registro de identidade dá TODOS os anos disponíveis (cross_season está
  // vazio em linhas de arquivo e não cobre quem saiu da base corrente).
  useEffect(() => {
    // Sempre resolve a linha: identidade carimbada quando existe, senão
    // liga+temporada+player_id cai no persons.json e cobre qualquer linha.
    const qs = new URLSearchParams();
    if (scout.athlete_id) qs.set("athlete_id", scout.athlete_id);
    if (scout.person_key) qs.set("person_key", scout.person_key);
    qs.set("league", leagueId);
    qs.set("season", primaryArchiveLabel ?? currentSeason);
    qs.set("player_id", scout.player_id);
    let cancelled = false;
    fetch(`/api/athlete-rows?${qs}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { rows?: { league: string; season: string; competition?: string | null; minutes?: number }[] } | null) => {
        if (!cancelled) setRegistryRows(data?.rows ?? null);
      })
      .catch(() => {
        if (!cancelled) setRegistryRows(null);
      });
    return () => {
      cancelled = true;
    };
  }, [scout.athlete_id, scout.person_key, scout.player_id, leagueId, primaryArchiveLabel, currentSeason]);

  useEffect(() => {
    setPickedFamily(family);
    setReportFamily(family);
  }, [family, player.player_id]);
  const reportPlayers = reportFamily === family ? players : altPool;

  useEffect(() => {
    setAltPositions([]);
    if (primaryArchiveLabel || player.player_id !== scout.player_id) return;
    let cancelled = false;
    fetch(`/api/alt-position?${new URLSearchParams({ league: leagueId, player_id: player.player_id })}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { alts?: { family: PositionFamily; minutes: number; share: number }[] } | null) => {
        if (!cancelled) setAltPositions(data?.alts ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [leagueId, player.player_id, scout.player_id, primaryArchiveLabel]);

  // Linha = liga+temporada: um atleta pode ter Paulista A2 e Serie C no mesmo ano.
  const archiveRows = useMemo<ArchiveRow[]>(() => {
    const viewedKey = `${leagueId}|${primaryArchiveLabel ?? currentSeason}`;
    const map = new Map<string, ArchiveRow>();
    for (const row of registryRows ?? []) {
      if (!row.league || !row.season) continue;
      const key = `${row.league}|${row.season}`;
      if (!map.has(key)) map.set(key, { ...row, key });
    }
    for (const row of scout.cross_season?.seasons ?? []) {
      if (!row.year) continue;
      const league = row.league ?? leagueId;
      const key = `${league}|${row.year}`;
      if (!map.has(key)) map.set(key, { league, season: row.year, key });
    }
    map.delete(viewedKey);
    const rows = [...map.values()];
    return rows.sort((a, b) => b.season.localeCompare(a.season) || (b.minutes ?? 0) - (a.minutes ?? 0));
  }, [registryRows, scout.cross_season, leagueId, primaryArchiveLabel, currentSeason]);

  const archiveGroups = useMemo(
    () =>
      [
        { key: "est", label: "Estaduais", rows: archiveRows.filter((row) => row.league.startsWith("est")) },
        { key: "nat", label: "Séries nacionais", rows: archiveRows.filter((row) => !row.league.startsWith("est")) },
      ].filter((group) => group.rows.length),
    [archiveRows],
  );

  useEffect(() => {
    setMounted(true);
    setSheetUrl(window.location.href);
  }, [player.player_id]);

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Print only after the sheet re-rendered in the chosen language.
  useEffect(() => {
    if (!printRequest) return;
    beginLoad();
    const previousTitle = document.title;
    document.title = lang === "en" ? `${player.name} - SADA Scout Report` : `${player.name} - Relatório SADA Scout`;
    document.body.classList.add("exporting-player-report");
    const cleanup = () => {
      document.body.classList.remove("exporting-player-report");
      document.title = previousTitle;
      endLoad();
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    const frame = window.requestAnimationFrame(() => {
      window.setTimeout(() => endLoad(), 400);
      window.print();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [printRequest]);

  function leagueNameFor(rowLeague?: string): string {
    if (!rowLeague || rowLeague === leagueId) return currentLeagueName;
    return getLeague(rowLeague)?.name ?? rowLeague;
  }

  function poolNameFor(rowLeague?: string): string {
    const league = rowLeague ? getLeague(rowLeague) : undefined;
    if (league?.poolName) return league.poolName;
    return leagueNameFor(rowLeague);
  }

  async function fetchArchiveProfile(row: ArchiveRow): Promise<{ profile: PlayerProfile; competition?: string | null } | null> {
    const qs = new URLSearchParams({
      league: row.league,
      season: row.season,
      name: scout.name,
      birth_year: String(scout.birth_year ?? ""),
    });
    if (scout.athlete_id) qs.set("athlete_id", scout.athlete_id);
    if (scout.person_key) qs.set("person_key", scout.person_key);
    const res = await fetch(`/api/player-season?${qs}`);
    if (!res.ok) return null;
    const profile = (await res.json()) as PlayerProfile;
    return { profile, competition: row.competition ?? profile.competition ?? null };
  }

  // Página de similares: mesma liga + divisão de baixo (≥75%) e o outro site SADA
  // (top 5, ≥60%), sempre com valor ≤ o do atleta.
  async function similarHits(qs: URLSearchParams): Promise<{ hits: SimilarPlayerHit[]; sourceValue: number | null }> {
    try {
      const res = await fetch(`/api/similar?${qs}`);
      if (!res.ok) return { hits: [], sourceValue: null };
      const data = (await res.json()) as { matches?: SimilarPlayerHit[]; source_value?: number | null };
      return { hits: data.matches ?? [], sourceValue: data.source_value ?? null };
    } catch {
      return { hits: [], sourceValue: null };
    }
  }

  async function fetchSimilarPage(
    league: string,
    season: string,
    sourceId: string = player.player_id,
    fam: PositionFamily = family,
  ): Promise<SimilarSheetData | null> {
    const leagues = [league, lowerLeagueOf(league)].filter((id): id is NonNullable<typeof id> => Boolean(id));
    const playerValue = player.transfermarkt?.market_value_eur ?? player.sada_value ?? null;
    const baseQs = (to: string, minSimilarity: number) => {
      const qs = new URLSearchParams({
        from: league,
        to,
        playerId: sourceId,
        family: fam,
        limit: String(SIMILAR_LIMIT),
        mode: "nivel",
        targetSeason: season,
        minMinutes: "600",
        minSimilarity: String(minSimilarity),
      });
      if (season !== currentSeason) qs.set("season", season);
      if (playerValue != null) qs.set("maxValue", String(playerValue));
      return qs;
    };
    const peerInfo = fetch("/api/similar-peer-leagues")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { site?: string; origin?: string; leagues?: { id: string; name: string; group?: string }[] } | null) => data)
      .catch(() => null);
    const [local, peerList] = await Promise.all([similarHits(baseQs(leagues.join(","), SIMILAR_MIN)), peerInfo]);
    // outro site: só as divisões do mesmo nível (Série A ↔ primeiras; B e C ↔ segundas)
    const peerLeagues = peerLevelLeagues(league, peerList?.leagues ?? []);
    const peer = peerLeagues.length
      ? await similarHits(baseQs(peerLeagues.map((item) => `peer:${item.id}`).join(","), SIMILAR_PEER_MIN))
      : { hits: [], sourceValue: null };
    if (!local.hits.length && !peer.hits.length) return null;
    return {
      season,
      sourceValue: local.sourceValue ?? peer.sourceValue ?? playerValue,
      local: local.hits.length
        ? { hits: local.hits, leagueNames: leagues.map((id) => getLeague(id)?.name ?? id), minSimilarity: SIMILAR_MIN }
        : null,
      peer: peer.hits.length
        ? {
            hits: peer.hits,
            leagueNames: peerLeagueSummary(peerLeagues, peer.hits),
            minSimilarity: SIMILAR_PEER_MIN,
            site: peerList?.site,
            origin: peerList?.origin,
            peerLeagueNames: Object.fromEntries(peerLeagues.map((item) => [`peer:${item.id}`, item.name])),
          }
        : null,
    };
  }

  async function exportPdf(next: ReportLang) {
    setMenuOpen(false);
    setLang(next);
    beginLoad();
    const primaryRow = scout.cross_season?.seasons.find((s) => s.year === primaryArchiveLabel);
    // segunda posição escolhida: ficha adaptada + pool daquela posição
    let mainPlayer = player;
    let fam: PositionFamily = family;
    let pool = players;
    if (pickedFamily !== family) {
      try {
        const qs = new URLSearchParams({ league: leagueId, player_id: player.player_id, family: pickedFamily });
        const [altRes, poolRes] = await Promise.all([
          fetch(`/api/alt-position?${qs}`),
          fetch(`/api/families/${pickedFamily}?league=${leagueId}`),
        ]);
        if (altRes.ok && poolRes.ok) {
          mainPlayer = (await altRes.json()) as PlayerProfile;
          pool = ((await poolRes.json()) as { players?: PlayerProfile[] }).players ?? [];
          fam = pickedFamily;
        }
      } catch {
        /* sem a ficha adaptada: segue na posição da ficha */
      }
    }
    setAltPool(fam === family ? [] : pool);
    setReportFamily(fam);
    const sheets: ReportSheetSpec[] = [
      {
        player: mainPlayer,
        skipProjection: player.player_id !== scout.player_id,
        archiveSeasonLabel: primaryArchiveLabel,
        seasonYear: primaryArchiveLabel ?? currentSeason,
        leagueName: player.competition ?? leagueNameFor(primaryRow?.league),
        poolName: poolNameFor(primaryRow?.league ?? leagueId),
      },
    ];
    const covered = new Set([`${leagueId}|${primaryArchiveLabel ?? currentSeason}`]);
    for (const row of archiveRows) {
      if (!includeArchive[row.key] || covered.has(row.key)) continue;
      const found = await fetchArchiveProfile(row);
      if (found) {
        sheets.push({
          player: found.profile,
          archiveSeasonLabel: row.season,
          seasonYear: row.season,
          leagueName: found.competition ?? leagueNameFor(row.league),
          poolName: poolNameFor(row.league),
          skipProjection: true,
        });
        covered.add(row.key);
      }
    }
    setReportSheets(sheets);
    setSimilarData(
      await fetchSimilarPage(
        primaryRow?.league ?? leagueId,
        primaryArchiveLabel ?? currentSeason,
        fam === family ? player.player_id : `${player.player_id}--${fam}`,
        fam,
      ),
    );
    endLoad();
    setPrintRequest((value) => value + 1);
  }

  const copy = REPORT_COPY[lang];
  const similarPages = similarData ? 1 : 0;
  const totalPages = reportSheets.length * 2 + (reportSheets.length > 1 ? 2 : 0) + 2 + similarPages;
  const summaryRows = useMemo(
    () =>
      reportSheets.map((sheet) => ({
        player: sheet.player,
        year: sheet.seasonYear,
        leagueName: sheet.leagueName,
        poolName: sheet.poolName,
      })),
    [reportSheets],
  );

  return (
    <>
      <div className="shadow-add-menu player-report-menu" ref={rootRef}>
        <button
          type="button"
          className={`btn btn-ghost ${cta ? "hero-report-cta-btn" : "btn-sm"}${menuOpen ? " active" : ""}`}
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={copy.pdfTitle}
        >
          <i className="fa-solid fa-file-lines" aria-hidden="true" /> {cta ? "Gerar Relatório PDF" : "PDF"}
        </button>
        {menuOpen ? (
          <div className="shadow-add-dropdown" role="menu">
            {altPositions.length ? (
              <div className="player-report-archive-picks" role="radiogroup" aria-label="Posição analisada">
                <p className="player-report-archive-picks-title">Posição analisada</p>
                {[{ family, minutes: 0, share: 0 }, ...altPositions].map((item) => (
                  <label key={item.family} className="player-report-archive-pick">
                    <input
                      type="radio"
                      name="report-position"
                      checked={pickedFamily === item.family}
                      onChange={() => setPickedFamily(item.family)}
                    />
                    <span>
                      <strong>{familyBySlug(item.family).label}</strong>
                      {item.family === family
                        ? " · posição da ficha"
                        : ` · adaptado (${Math.round(item.share)}% dos minutos)`}
                    </span>
                  </label>
                ))}
              </div>
            ) : null}
            {archiveRows.length ? (
              <div className="player-report-archive-picks" role="group" aria-label="Temporadas no PDF">
                <p className="player-report-archive-picks-title">Incluir fichas de arquivo</p>
                {archiveGroups.map((group) => {
                  const all = group.rows.every((row) => includeArchive[row.key]);
                  const some = group.rows.some((row) => includeArchive[row.key]);
                  return (
                    <div key={group.key} className="player-report-archive-group">
                      <label className="player-report-archive-pick player-report-archive-pick-group">
                        <input
                          type="checkbox"
                          checked={all}
                          ref={(el) => {
                            if (el) el.indeterminate = !all && some;
                          }}
                          onChange={(event) =>
                            setIncludeArchive((current) => {
                              const next = { ...current };
                              for (const row of group.rows) next[row.key] = event.target.checked;
                              return next;
                            })
                          }
                        />
                        <span>
                          <strong>{group.label}</strong>
                          {` · ${group.rows.length}`}
                        </span>
                      </label>
                      {group.rows.map((row) => (
                        <label key={row.key} className="player-report-archive-pick player-report-archive-pick-child">
                          <input
                            type="checkbox"
                            checked={Boolean(includeArchive[row.key])}
                            onChange={(event) =>
                              setIncludeArchive((current) => ({ ...current, [row.key]: event.target.checked }))
                            }
                          />
                          <span>
                            Temporada {row.season}
                            {` · ${row.competition ?? leagueNameFor(row.league)}`}
                          </span>
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            ) : null}
            <button type="button" role="menuitem" data-report-lang="pt" onClick={() => void exportPdf("pt")}>
              <i className="fa-solid fa-file-pdf" aria-hidden="true" />
              <span>
                <strong>{REPORT_COPY.pt.portuguese}</strong>
                <em>Relatório em português</em>
              </span>
            </button>
            <button type="button" role="menuitem" data-report-lang="en" onClick={() => void exportPdf("en")}>
              <i className="fa-solid fa-file-pdf" aria-hidden="true" />
              <span>
                <strong>{REPORT_COPY.en.english}</strong>
                <em>Report in English</em>
              </span>
            </button>
          </div>
        ) : null}
      </div>
      {mounted
        ? createPortal(
            <>
              {reportSheets.map((sheet, index) => (
                <ReportSheet
                  key={sheet.archiveSeasonLabel ?? `main-${sheet.player.player_id}`}
                  player={sheet.player}
                  family={reportFamily}
                  players={reportPlayers}
                  lang={lang}
                  sheetUrl={sheetUrl}
                  archiveSeasonLabel={sheet.archiveSeasonLabel}
                  leagueName={sheet.leagueName}
                  poolName={sheet.poolName}
                  skipProjection={sheet.skipProjection}
                  pageOffset={index * 2}
                  totalPages={totalPages}
                />
              ))}
              {reportSheets.length > 1 ? (
                <SeasonSummarySheet
                  rows={summaryRows}
                  family={reportFamily}
                  lang={lang}
                  pageNumber={reportSheets.length * 2 + 1}
                  totalPages={totalPages}
                />
              ) : null}
              {reportSheets[0]?.seasonYear ? (
                <AnalystSheet rows={summaryRows} family={reportFamily} lang={lang} pageNumber={totalPages - 1 - similarPages} totalPages={totalPages} />
              ) : null}
              {similarData ? (
                <SimilarSheet
                  player={reportSheets[0]?.player ?? player}
                  family={reportFamily}
                  lang={lang}
                  data={similarData}
                  pageNumber={totalPages}
                  totalPages={totalPages}
                />
              ) : null}
            </>,
            document.body,
          )
        : null}
    </>
  );
}

function metricDisplay(player: PlayerProfile, label: string): string {
  for (const item of flattenAspects(player)) {
    const value = item.sub_metrics?.find((row) => row.label === label)?.display_value?.trim();
    if (value) return value;
  }
  return "—";
}
