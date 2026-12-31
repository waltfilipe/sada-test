"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  CONSISTENCY_MIN_GAMES,
  CONSISTENCY_MIN_MINUTES,
  LEAGUE_TM_COMPS,
  gradeClass,
  gradeOf,
} from "@/lib/matchGrades";
import type { MatchLogFile, MatchLogGame, MatchLogInjury } from "@/lib/data.server";
import { StatWindow } from "./ScoutStatsSections";
import { BallIcon, BootIcon } from "./matchLogIcons";

type Props = {
  /** Transfermarkt (padrão). Sem tm, ou competição fora do TM, o histórico vem do SofaScore. */
  tmId?: string | null;
  /** id SofaScore da linha — histórico só pelo SofaScore nas competições sem Transfermarkt */
  ssId?: string | null;
  playerName: string;
  /** Ano da ficha exibida (ex.: "2026") — filtra os jogos do gráfico. */
  seasonYear: string;
  /** Minutos, gols e assistências da ficha (Wyscout) — prevalecem sobre a soma dos jogos do TM na competição da ficha. */
  seasonStats?: { minutes: number; goals: number; assists: number } | null;
  onClose: () => void;
};

type FetchState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ok"; log: MatchLogFile };

function fmtDate(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${day}/${month}`;
}

function fmtDateLong(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
  });
}

/** Competições fora do recorte do histórico (copas nacionais fora do escopo da análise). */
const EXCLUDED_COMPS = new Set(["BRC", "CSUS"]);

/** Ausências do TM que não são lesão — não entram no bloco. */
const NON_INJURY = new Set(["rest", "fitness", "national team", "suspended", "unknown"]);

/** Tradução dos nomes de lesão do Transfermarkt (EN → PT-BR). */
const INJURY_PT: Record<string, string> = {
  // posterior de coxa / coxa
  "hamstring injury": "Lesão no posterior da coxa",
  "hamstring strain": "Estiramento no posterior da coxa",
  "hamstring muscle injury": "Lesão muscular no posterior da coxa",
  "thigh problems": "Problemas na coxa",
  "thigh injury": "Lesão na coxa",
  "dead leg": "Traumatismo na coxa",
  // muscular
  "muscle injury": "Lesão muscular",
  "muscular problems": "Problemas musculares",
  "muscle strain": "Estiramento muscular",
  "muscle tear": "Ruptura muscular",
  "muscle fatigue": "Fadiga muscular",
  "muscle fibre tear": "Estiramento muscular",
  "torn muscle": "Ruptura muscular",
  "torn muscle fiber": "Ruptura de fibra muscular",
  "torn muscle bundle": "Ruptura de feixe muscular",
  "overload": "Sobrecarga muscular",
  // joelho
  "knee injury": "Lesão no joelho",
  "knee problems": "Problemas no joelho",
  "knee surgery": "Cirurgia no joelho",
  "knee bruise": "Contusão no joelho",
  "meniscus injury": "Lesão no menisco",
  "torn knee ligaments": "Ruptura de ligamentos do joelho",
  "torn lateral knee ligament": "Ruptura do ligamento lateral do joelho",
  "inner ligament stretch of the knee": "Estiramento do ligamento interno do joelho",
  "inflammation of ligaments in the knee": "Inflamação de ligamentos no joelho",
  "cruciate ligament tear": "Ruptura do ligamento cruzado",
  "cruciate ligament strain": "Estiramento do ligamento cruzado",
  "cruciate ligament injury": "Lesão do ligamento cruzado",
  "cruciate ligament surgery": "Cirurgia do ligamento cruzado",
  "cartilage damage": "Lesão de cartilagem",
  "patella problems": "Problemas na patela",
  // tornozelo / pe / perna
  "ankle injury": "Lesão no tornozelo",
  "ankle sprain": "Entorse de tornozelo",
  "sprained ankle": "Entorse de tornozelo",
  "ankle problems": "Problemas no tornozelo",
  "injury to the ankle": "Lesão no tornozelo",
  "ankle ligament tear": "Lesão ligamentar do tornozelo",
  "calf injury": "Lesão na panturrilha",
  "calf problems": "Problemas na panturrilha",
  "calf strain": "Estiramento na panturrilha",
  "calf muscle tear": "Ruptura na panturrilha",
  "leg injury": "Lesão na perna",
  "shin injury": "Lesão na canela",
  "shin splints": "Canelite",
  "achilles tendon injury": "Lesão no tendão de aquiles",
  "achilles tendon problems": "Problemas no tendão de aquiles",
  "achilles tendon rupture": "Ruptura do tendão de aquiles",
  "achilles tendonitis": "Tendinite no aquiles",
  "foot injury": "Lesão no pé",
  "foot bruise": "Contusão no pé",
  "foot fracture": "Fratura no pé",
  "toe injury": "Lesão no dedo do pé",
  "fractured toe": "Fratura no dedo do pé",
  "heel injury": "Lesão no calcanhar",
  "heel spur": "Esporão de calcâneo",
  "metatarsal fracture": "Fratura de metatarso",
  "fibula fracture": "Fratura de fíbula",
  "broken leg": "Fratura na perna",
  "stress fracture": "Fratura por estresse",
  // quadril / virilha / adutor
  "adductor injury": "Lesão no adutor",
  "adductor problems": "Problemas no adutor",
  "adductor pain": "Dor no adutor",
  "groin injury": "Lesão na virilha",
  "groin strain": "Estiramento na virilha",
  "hip injury": "Lesão no quadril",
  "hip problems": "Problemas no quadril",
  "hip flexor problems": "Problemas no flexor do quadril",
  "pubalgia": "Pubalgia",
  "inflammation of pubic bone": "Inflamação do osso púbico",
  "pubic bone bruise": "Contusão no osso púbico",
  "pelvic injury": "Lesão pélvica",
  // tronco / cabeca / bracos
  "back injury": "Lesão nas costas",
  "back problems": "Problemas nas costas",
  "lumbar vertebra problems": "Problemas lombares",
  "lower back pain": "Dor lombar",
  "neck injury": "Lesão no pescoço",
  "shoulder injury": "Lesão no ombro",
  "shoulder problems": "Problemas no ombro",
  "dislocated shoulder": "Luxação do ombro",
  "collarbone fracture": "Fratura de clavícula",
  "arm injury": "Lesão no braço",
  "broken arm": "Fratura no braço",
  "elbow injury": "Lesão no cotovelo",
  "wrist injury": "Lesão no punho",
  "hand injury": "Lesão na mão",
  "finger injury": "Lesão no dedo",
  "rib injury": "Lesão nas costelas",
  "bruised ribs": "Contusão nas costelas",
  "abdominal strain": "Estiramento abdominal",
  "abdominal injury": "Lesão abdominal",
  "abdominal problems": "Problemas abdominais",
  "head injury": "Lesão na cabeça",
  "concussion": "Concussão",
  "facial injury": "Lesão facial",
  "nose injury": "Lesão no nariz",
  "broken nose": "Fratura no nariz",
  "eye injury": "Lesão no olho",
  // generico
  "injury": "Lesão não especificada",
  "unknown injury": "Lesão não especificada",
  "knock": "Traumatismo",
  "minor knock": "Traumatismo leve",
  "bruise": "Contusão",
  "contusion": "Contusão",
  "laceration": "Corte",
  "strain": "Estiramento",
  "sprain": "Entorse",
  "fracture": "Fratura",
  "bone injury": "Lesão óssea",
  "ligament injury": "Lesão ligamentar",
  "ligament tear": "Ruptura ligamentar",
  "tendonitis": "Tendinite",
  "tendinitis": "Tendinite",
  "inflammation": "Inflamação",
  "surgery": "Cirurgia",
  // doencas
  "ill": "Doença",
  "illness": "Doença",
  "flu": "Gripe",
  "virus": "Virose",
  "corona virus": "COVID-19",
  "coronavirus": "COVID-19",
  "infection": "Infecção",
  "inflammation of the bladder": "Infecção urinária",
  "quarantine": "Quarentena",
  "appendicitis": "Apendicite",
  "mumps": "Caxumba",
  "chickenpox": "Catapora",
  // complementos do scan real
  "groin problems": "Problemas na virilha",
  "fever": "Febre",
  "bruise on ankle": "Contusão no tornozelo",
  "influenza": "Gripe",
  "arthroscopy": "Artroscopia",
  "meniscus tear": "Ruptura do menisco",
  "tear of the lateral meniscus": "Ruptura do menisco lateral",
  "torn ankle ligaments": "Ruptura de ligamentos do tornozelo",
  "inner ankle ligament tear": "Ruptura do ligamento interno do tornozelo",
  "ankle surgery": "Cirurgia no tornozelo",
  "stomach problems": "Problemas estomacais",
  "stomach flu": "Gastroenterite",
  "rib fracture": "Fratura de costela",
  "torn thigh muscle": "Ruptura muscular na coxa",
  "broken hand": "Fratura na mão",
  "cold": "Resfriado",
  "broken collarbone": "Fratura de clavícula",
  "muscle stiffness": "Rigidez muscular",
  "tonsillitis": "Amigdalite",
  "broken nose bone": "Fratura no nariz",
  "broken fibula": "Fratura de fíbula",
  "facial fracture": "Fratura facial",
  "broken toe": "Fratura no dedo do pé",
};

function injuryLabel(name: string | undefined): string {
  if (!name) return "Lesão não especificada";
  const key = name.trim().toLowerCase();
  return INJURY_PT[key] ?? name;
}

/** Lesões reais (filtra ausências que não são lesão) que tocam o ano da ficha. */
function seasonInjuries(log: MatchLogFile, seasonYear: string): MatchLogInjury[] {
  const yearStart = `${seasonYear}-01-01`;
  const yearEnd = `${seasonYear}-12-31`;
  return (log.inj ?? []).filter((inj) => {
    if (inj.n && NON_INJURY.has(inj.n.trim().toLowerCase())) return false;
    const end = inj.e || "9999-12-31";
    return inj.s <= yearEnd && end >= yearStart;
  });
}

function fmtInjuryDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
  });
}

function participationLabel(game: MatchLogGame): string {
  if (game.st === "in squad") return "Ficou no banco";
  if (game.xi) return "Titular";
  if (game.in != null) return `Entrou aos ${game.in}'`;
  return "Entrou no 2º tempo";
}

function minutesLabel(game: MatchLogGame): string {
  if (game.st !== "played") return "0 min";
  if (game.min == null) return "min —";
  return `${game.min}'${game.out != null ? ` (saiu ${game.out}')` : ""}`;
}


const MONTHS_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

type TimelineItem =
  | { kind: "game"; game: MatchLogGame }
  | { kind: "injury"; band: number };

type InjuryBand = { inj: MatchLogInjury; start: number; slots: number };

function injurySlots(inj: MatchLogInjury): number {
  return Math.min(10, Math.max(1, inj.mg ?? Math.ceil((inj.d ?? 7) / 7)));
}

function buildTimeline(games: MatchLogGame[], injuries: MatchLogInjury[]) {
  const sortedGames = [...games].sort((a, b) => a.d.localeCompare(b.d));
  const sortedInjuries = [...injuries].sort((a, b) => a.s.localeCompare(b.s));
  const items: TimelineItem[] = [];
  const bands: InjuryBand[] = [];
  let next = 0;
  const pushBand = (inj: MatchLogInjury) => {
    const slots = injurySlots(inj);
    const band = bands.length;
    bands.push({ inj, start: items.length, slots });
    for (let k = 0; k < slots; k += 1) items.push({ kind: "injury", band });
  };
  for (const game of sortedGames) {
    while (next < sortedInjuries.length && sortedInjuries[next].s <= game.d) {
      pushBand(sortedInjuries[next]);
      next += 1;
    }
    items.push({ kind: "game", game });
  }
  while (next < sortedInjuries.length) {
    pushBand(sortedInjuries[next]);
    next += 1;
  }
  return { items, bands };
}

/** Escala de cores das notas (mesmos cortes do SofaScore). */
/** Classe de cor da letra do jogo (nota SofaScore → F…A+). */
const gradeCls = (rating: number) => gradeClass(gradeOf(rating));

/** Liga e família da URL (/[liga]/posicao/[família]) — o modal abre sobre a ficha. */
function routeContext(pathname: string | null): { league: string | null; family: string | null } {
  const parts = (pathname ?? "").split("/").filter(Boolean);
  const at = parts.indexOf("posicao");
  if (at < 0) return { league: null, family: null };
  return { league: at > 0 ? parts[at - 1] : "serie-a", family: parts[at + 1] ?? null };
}

function CardChip({ tone }: { tone: "yellow" | "red" }) {
  return <i className={`matchlog-card-chip ${tone}`} aria-hidden="true" />;
}

function MedicalMark({ x, y, size = 12 }: { x: number; y: number; size?: number }) {
  const arm = size * 0.16;
  const mid = size / 2;
  return (
    <g transform={`translate(${x},${y})`}>
      <rect width={size} height={size} rx={size * 0.26} className="matchlog-med-mark" />
      <rect x={mid - arm} y={size * 0.2} width={arm * 2} height={size * 0.6} rx={0.6} fill="#fff" />
      <rect x={size * 0.2} y={mid - arm} width={size * 0.6} height={arm * 2} rx={0.6} fill="#fff" />
    </g>
  );
}

/** Faixas do resumo de desempenho (mesmas notas das letras: A/A+ · B/B+ · C/C+ · D/F). */
const PERF_BANDS = [
  { key: "hi", label: "Destaque", hint: "A e A+", min: 7.8 },
  { key: "ok", label: "Bom", hint: "B e B+", min: 7.1 },
  { key: "mid", label: "Normal", hint: "C e C+", min: 6.6 },
  { key: "lo", label: "Abaixo", hint: "D e F", min: -Infinity },
] as const;

/** Intensidade do quadradinho de cada jogo (uma cor só, mais forte = nota maior). */
const GRADE_ALPHA: Record<string, number> = { "A+": 1, A: 0.84, "B+": 0.64, B: 0.5, "C+": 0.36, C: 0.26, D: 0.16, F: 0.08 };

type BandKey = (typeof PERF_BANDS)[number]["key"];

function bandOf(rating: number): BandKey {
  return PERF_BANDS.find((band) => rating >= band.min)!.key;
}

/** Jogo de 45+ min com nota: entra nas faixas. */
function isFullRated(game: MatchLogGame): boolean {
  return game.st === "played" && Boolean(game.ss?.r) && (game.min ?? 0) >= CONSISTENCY_MIN_MINUTES;
}

/**
 * Resumo por faixa (45+ min). Passar o mouse acende os jogos da faixa no gráfico; clicar
 * deixa a faixa selecionada (clicar de novo solta).
 */
function PerformancePanel({
  games,
  active,
  picked,
  onHover,
  onPick,
}: {
  games: MatchLogGame[];
  active: BandKey | null;
  picked: BandKey | null;
  onHover: (band: BandKey | null) => void;
  onPick: (band: BandKey | null) => void;
}) {
  const full = games.filter(isFullRated);
  const counts = PERF_BANDS.map((band) => ({
    ...band,
    n: full.filter((game) => bandOf(game.ss!.r as number) === band.key).length,
  }));
  const total = full.length || 1;
  const props = (key: BandKey) => ({
    onMouseEnter: () => onHover(key),
    onMouseLeave: () => onHover(null),
    onClick: () => onPick(picked === key ? null : key),
    role: "button" as const,
    tabIndex: 0,
    "aria-pressed": picked === key,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onPick(picked === key ? null : key);
      }
    },
  });
  const state = (key: BandKey) =>
    `${active === key ? " is-on" : ""}${active && active !== key ? " is-off" : ""}${picked === key ? " is-picked" : ""}`;
  return (
    <section className="matchlog-perf" aria-label="Desempenho por faixa de nota">
      <div className="matchlog-perf-bar">
        {counts.map((c) =>
          c.n ? (
            <span
              key={c.key}
              className={`pf-${c.key}${state(c.key)}`}
              style={{ flexGrow: c.n }}
              title={`${c.label} (${c.hint}): ${c.n} jogos`}
              aria-label={`${c.label}: ${c.n} jogos`}
              {...props(c.key)}
            />
          ) : null,
        )}
      </div>
      <ul className="matchlog-perf-legend">
        {counts.map((c) => (
          <li key={c.key} className={`pf-${c.key}${state(c.key)}`} {...props(c.key)}>
            <i aria-hidden="true" />
            <span>{c.label}</span>
            <b className="tabular">{c.n}</b>
            <small className="tabular">{Math.round((c.n / total) * 100)}%</small>
          </li>
        ))}
      </ul>
      <p className="matchlog-perf-note">
        {full.length} jogos com 45+ min · {picked ? "clique de novo para soltar a faixa" : "clique numa faixa para marcar os jogos dela"}
      </p>
    </section>
  );
}

/** Os três níveis de adversário (terços da classificação da temporada). */
const OPP_TIERS = [
  { tier: 1, label: "Melhores times", short: "Melhores", cls: "ot-top" },
  { tier: 2, label: "Times medianos", short: "Medianos", cls: "ot-mid" },
  { tier: 3, label: "Piores times", short: "Piores", cls: "ot-low" },
] as const;

/** Placar do ponto de vista do time do atleta ("2-1" = venceu). */
function resultOf(game: MatchLogGame): "V" | "E" | "D" | null {
  const [own, opp] = (game.sc ?? "").split("-").map(Number);
  if (!Number.isFinite(own) || !Number.isFinite(opp)) return null;
  return own > opp ? "V" : own === opp ? "E" : "D";
}

type TierStats = {
  tier: 1 | 2 | 3;
  games: MatchLogGame[];
  played: number;
  xi: number;
  minutes: number;
  goals: number;
  assists: number;
  ga90: number | null;
  mean: number | null;
  full: number;
  bands: Record<BandKey, number>;
  good: number | null;
  res: { V: number; E: number; D: number };
  range: [number, number] | null;
};

function tierStats(games: MatchLogGame[], tier: 1 | 2 | 3): TierStats {
  const list = games.filter((game) => game.ss?.ot === tier);
  const played = list.filter((game) => game.st === "played" && (game.min ?? 0) > 0);
  const minutes = played.reduce((sum, game) => sum + (game.min ?? 0), 0);
  const goals = played.reduce((sum, game) => sum + (game.g ?? 0), 0);
  const assists = played.reduce((sum, game) => sum + (game.a ?? 0), 0);
  const full = played.filter(isFullRated);
  const bands = { hi: 0, ok: 0, mid: 0, lo: 0 } as Record<BandKey, number>;
  for (const game of full) bands[bandOf(game.ss!.r as number)] += 1;
  const res = { V: 0, E: 0, D: 0 };
  for (const game of played) {
    const r = resultOf(game);
    if (r) res[r] += 1;
  }
  const pos = list.map((game) => game.ss?.op).filter((p): p is number => p != null);
  return {
    tier,
    games: list,
    played: played.length,
    xi: played.filter((game) => game.xi).length,
    minutes,
    goals,
    assists,
    ga90: minutes >= 90 ? ((goals + assists) * 90) / minutes : null,
    mean: full.length ? full.reduce((sum, game) => sum + (game.ss!.r as number), 0) / full.length : null,
    full: full.length,
    bands,
    good: full.length ? (bands.hi + bands.ok) / full.length : null,
    res,
    range: pos.length ? [Math.min(...pos), Math.max(...pos)] : null,
  };
}

const fmt1 = (value: number) => value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Tela "Contra quem jogou": o desempenho do atleta contra o terço de cima, o meio e o terço de
 * baixo da classificação da temporada (pontos por jogo, scripts/build_opponent_tiers.py).
 */
function OpponentView({ games, onBack }: { games: MatchLogGame[]; onBack: () => void }) {
  const stats = OPP_TIERS.map((t) => tierStats(games, t.tier));
  const untiered = games.filter((game) => game.st === "played" && (game.min ?? 0) > 0 && !game.ss?.ot).length;
  const n = games.find((game) => game.ss?.on)?.ss?.on ?? null;
  const cut1 = n ? Math.round(n / 3) : null;
  const cut2 = n ? Math.round((2 * n) / 3) : null;
  const ranges: Record<number, string> = n
    ? { 1: `1º a ${cut1}º`, 2: `${cut1! + 1}º a ${cut2}º`, 3: `${cut2! + 1}º a ${n}º` }
    : {};
  const withMean = stats.filter((s) => s.mean != null && s.full >= 3);
  const sorted = [...withMean].sort((a, b) => b.mean! - a.mean!);
  // "melhor rendimento" só quando a faixa se separa das outras (0,15 de nota)
  const best = sorted.length >= 2 && sorted[0].mean! - sorted[1].mean! >= 0.15 ? sorted[0] : null;
  const top = stats[0];
  const low = stats[2];
  let reading: string | null = null;
  if (top.mean != null && low.mean != null && top.full >= 3 && low.full >= 3) {
    const gap = top.mean - low.mean;
    reading =
      gap >= -0.15 && gap <= 0.15
        ? "Rende parecido contra os melhores e contra os piores: o nível do adversário pouco muda o jogo dele."
        : gap > 0.15
          ? "Cresce contra os melhores: as notas sobem quando o adversário é do terço de cima."
          : gap < -0.5
            ? "Cai bastante contra os melhores: as notas são bem maiores contra o terço de baixo."
            : "Rende mais contra os times de baixo, o caminho mais comum: contra os melhores a nota cai um pouco.";
  }
  const maxGa = Math.max(0.01, ...stats.map((s) => s.ga90 ?? 0));
  const maxGood = 1;
  return (
    <section className="matchlog-opp" aria-label="Desempenho por nível do adversário">
      <div className="matchlog-opp-head">
        <button type="button" className="matchlog-opp-back" onClick={onBack}>
          <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Voltar ao histórico
        </button>
        <p>
          Adversários divididos pela classificação da temporada{n ? ` (${n} times)` : ""}, em pontos por jogo. Nota só
          em jogos de 45+ min.
        </p>
      </div>
      {reading ? <p className="matchlog-opp-reading">{reading}</p> : null}
      <div className="matchlog-opp-grid">
        {OPP_TIERS.map((t, i) => {
          const s = stats[i];
          const total = s.full || 1;
          return (
            <article key={t.tier} className={`matchlog-opp-card ${t.cls}${best && best.tier === t.tier ? " is-best" : ""}`}>
              <header>
                <span className="matchlog-opp-title">{t.label}</span>
                <span className="matchlog-opp-range">{ranges[t.tier] ?? ""}</span>
                {best && best.tier === t.tier ? <span className="matchlog-opp-tag">Melhor rendimento</span> : null}
              </header>
              {s.played ? (
                <>
                  <div className="matchlog-opp-grade">
                    {s.mean != null ? (
                      <b className={`matchlog-grade ${gradeCls(s.mean)}`}>{gradeOf(s.mean)}</b>
                    ) : (
                      <b className="matchlog-grade is-mono">–</b>
                    )}
                    <span>
                      nota média
                      <small className="tabular">{s.full} jogos com 45+ min</small>
                    </span>
                  </div>
                  <div className="matchlog-perf-bar matchlog-opp-bands" aria-hidden="true">
                    {PERF_BANDS.map((b) =>
                      s.bands[b.key] ? (
                        <span
                          key={b.key}
                          className={`pf-${b.key}`}
                          style={{ flexGrow: s.bands[b.key] }}
                          title={`${b.label}: ${s.bands[b.key]} de ${total}`}
                        />
                      ) : null,
                    )}
                  </div>
                  <dl className="matchlog-opp-stats">
                    <div>
                      <dt>Jogos</dt>
                      <dd className="tabular">
                        {s.played}
                        <small>{s.xi} como titular</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Minutos</dt>
                      <dd className="tabular">
                        {s.minutes.toLocaleString("pt-BR")}
                        <small>{Math.round(s.minutes / s.played)} min/jogo</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Gols · Assist.</dt>
                      <dd className="tabular">
                        {s.goals} · {s.assists}
                        <small>{s.ga90 != null ? `${fmt1(s.ga90)} por 90 min` : "menos de 90 min"}</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Time</dt>
                      <dd className="tabular matchlog-opp-res">
                        <span className="r-v">{s.res.V}V</span> <span className="r-e">{s.res.E}E</span>{" "}
                        <span className="r-d">{s.res.D}D</span>
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <p className="matchlog-opp-none">Não jogou contra times desta faixa.</p>
              )}
            </article>
          );
        })}
      </div>

      <div className="matchlog-opp-compare">
        <div className="matchlog-opp-row">
          <span className="matchlog-opp-row-label">Jogos bons (Destaque + Bom)</span>
          {stats.map((s, i) => (
            <span key={s.tier} className={`matchlog-opp-meter ${OPP_TIERS[i].cls}`}>
              <i style={{ width: `${((s.good ?? 0) / maxGood) * 100}%` }} />
              <em className="tabular">{s.good != null ? `${Math.round(s.good * 100)}%` : "–"}</em>
            </span>
          ))}
        </div>
        <div className="matchlog-opp-row">
          <span className="matchlog-opp-row-label">Gols + assist. por 90</span>
          {stats.map((s, i) => (
            <span key={s.tier} className={`matchlog-opp-meter ${OPP_TIERS[i].cls}`}>
              <i style={{ width: `${((s.ga90 ?? 0) / maxGa) * 100}%` }} />
              <em className="tabular">{s.ga90 != null ? fmt1(s.ga90) : "–"}</em>
            </span>
          ))}
        </div>
      </div>

      <div className="matchlog-opp-lists">
        {OPP_TIERS.map((t, i) => (
          <ul key={t.tier} className={`matchlog-opp-games ${t.cls}`} aria-label={`Jogos contra ${t.short.toLowerCase()}`}>
            {stats[i].games
              .filter((game) => game.st === "played" && (game.min ?? 0) > 0)
              .map((game) => {
                const r = resultOf(game);
                const short = (game.min ?? 0) < CONSISTENCY_MIN_MINUTES;
                return (
                  <li key={`${game.d}-${game.opp}`}>
                    <span className="tabular d">{game.d.slice(8, 10)}/{game.d.slice(5, 7)}</span>
                    <span className="o" title={game.opp ?? ""}>
                      {game.opp}
                      {game.ss?.op ? <small> {game.ss.op}º</small> : null}
                    </span>
                    <span className={`tabular s${r ? ` r-${r.toLowerCase()}` : ""}`}>{game.sc}</span>
                    {game.ss?.r && !short ? (
                      <b className={`matchlog-grade ${gradeCls(game.ss.r)}`}>{gradeOf(game.ss.r)}</b>
                    ) : (
                      <b className="matchlog-grade is-mono" title="menos de 45 min">–</b>
                    )}
                  </li>
                );
              })}
          </ul>
        ))}
      </div>
      {untiered ? (
        <p className="matchlog-perf-note">
          {untiered} {untiered === 1 ? "jogo fica" : "jogos ficam"} de fora: adversário sem classificação nesta
          competição.
        </p>
      ) : null}
    </section>
  );
}

export function MatchLogModal({ tmId, ssId, playerName, seasonYear, seasonStats, onClose }: Props) {
  const [state, setState] = useState<FetchState>({ status: "loading" });
  const [compFilter, setCompFilter] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [bandHover, setBandHover] = useState<BandKey | null>(null);
  const [bandPick, setBandPick] = useState<BandKey | null>(null);
  const activeBand = bandHover ?? bandPick;
  const [view, setView] = useState<"main" | "opp">("main");
  const uid = useId().replace(/:/g, "");
  const outerRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tipPos, setTipPos] = useState<{ x: number; flip: boolean } | null>(null);
  const { league, family } = routeContext(usePathname());
  // competição sem Transfermarkt (ou atleta sem tm): histórico pelo SofaScore
  // tm sem histórico baixado (404): cai para o SofaScore quando a linha tem id SS
  const [ssFallback, setSsFallback] = useState(false);
  const fromSofascore =
    Boolean(ssId) && (ssFallback || !tmId || (league != null && LEAGUE_TM_COMPS[league]?.length === 0));
  // histórico só da competição da ficha aberta (Série C → só jogos da Série C)
  const leagueComps = fromSofascore ? (league ? [league] : undefined) : league ? LEAGUE_TM_COMPS[league] : undefined;
  const logUrl = fromSofascore
    ? `/api/match-log?ss=${encodeURIComponent(String(ssId))}${league ? `&lg=${encodeURIComponent(league)}` : ""}`
    : `/api/match-log?tm=${encodeURIComponent(String(tmId))}`;

  useEffect(() => {
    let cancelled = false;
    fetch(logUrl)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((log: MatchLogFile) => {
        if (!cancelled) setState({ status: "ok", log });
      })
      .catch(() => {
        if (cancelled) return;
        if (!fromSofascore && ssId) setSsFallback(true);
        else setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [logUrl, fromSofascore, ssId]);

  const yearGames = useMemo(() => {
    if (state.status !== "ok") return [];
    return state.log.games.filter(
      (game) =>
        game.d.startsWith(seasonYear) &&
        (game.st === "played" || game.st === "in squad") &&
        !EXCLUDED_COMPS.has(game.cid ?? "") &&
        (!leagueComps || leagueComps.includes(game.cid ?? "")),
    );
  }, [state, seasonYear, leagueComps]);

  const competitions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const game of yearGames) {
      if (game.cid) seen.set(game.cid, game.comp ?? game.cid);
    }
    return [...seen.entries()].map(([cid, name]) => ({ cid, name }));
  }, [yearGames]);

  const games = useMemo(
    () => (compFilter ? yearGames.filter((game) => game.cid === compFilter) : yearGames),
    [yearGames, compFilter],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  // largura real do gráfico: o SVG é desenhado em escala 1:1 (sem esticar a altura)
  const [availW, setAvailW] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvailW(el.clientWidth - 8));
    ro.observe(el);
    setAvailW(el.clientWidth - 8);
    return () => ro.disconnect();
  }, [state.status, games.length]);

  // Wyscout vale para a competição da ficha inteira: só sem filtro de competição
  const wyscout = leagueComps && !compFilter && seasonStats ? seasonStats : null;
  const totals = useMemo(() => {
    const played = games.filter((game) => game.st === "played");
    return {
      apps: played.length,
      xi: played.filter((game) => game.xi).length,
      minutes: wyscout?.minutes ?? played.reduce((sum, game) => sum + (game.min ?? 0), 0),
      // média por jogo sempre pelos próprios jogos (o total do Wyscout pode incluir jogos sem registro)
      gameMinutes: played.reduce((sum, game) => sum + (game.min ?? 0), 0),
      goals: wyscout?.goals ?? played.reduce((sum, game) => sum + (game.g ?? 0), 0),
      assists: wyscout?.assists ?? played.reduce((sum, game) => sum + (game.a ?? 0), 0),
      yellows: played.reduce((sum, game) => sum + (game.yc ?? 0), 0),
      reds: played.reduce((sum, game) => sum + (game.rc ?? 0) + (game.yrc ?? 0), 0),
      rated: played.filter((game) => game.ss?.r).length,
      best: played.reduce((best, game) => Math.max(best, game.ss?.r ?? 0), 0) || null,
      // consistência: só jogos de 45+ min (nota de jogo curto é achatada)
      fullRatings: played
        .filter((game) => game.ss?.r && (game.min ?? 0) >= CONSISTENCY_MIN_MINUTES)
        .map((game) => game.ss!.r as number),
    };
  }, [games, wyscout]);

  const compName = games.find((game) => game.comp)?.comp ?? null;

  const injuries = useMemo(
    () => (state.status === "ok" ? seasonInjuries(state.log, seasonYear) : []),
    [state, seasonYear],
  );

  const { items, bands } = useMemo(() => buildTimeline(games, injuries), [games, injuries]);
  const hasRatings = totals.rated > 0;
  const hasOppTiers = games.some((game) => game.st === "played" && game.ss?.ot);
  const gutterL = 30;
  const padR = 8;
  // fileira de notas (um quadradinho por jogo, na mesma largura da barra) acima das barras
  const cellY = 4;
  const cellH = 16;
  const laneTop = hasRatings ? cellY + cellH + 46 : 44;
  const barAreaH = 170;
  const baseY = laneTop + barAreaH;
  const H = baseY + 26;
  const W = Math.max(520, availW, items.length * (hasRatings ? 16 : 12) + gutterL + padR);
  const n = Math.max(items.length, 1);
  const slot = (W - gutterL - padR) / n;
  // barras largas e próximas: o vão entre jogos fica em ~30% do espaço
  const barW = Math.max(5, Math.min(44, slot * 0.7));
  const maxMin = 100;
  const slotX = (index: number) => gutterL + index * slot;
  const slotCx = (index: number) => slotX(index) + slot / 2;

  const monthMarks = useMemo(() => {
    const marks: { index: number; label: string }[] = [];
    let lastMonth = "";
    items.forEach((item, index) => {
      if (item.kind !== "game") return;
      const month = item.game.d.slice(0, 7);
      if (month === lastMonth) return;
      lastMonth = month;
      marks.push({ index, label: MONTHS_PT[Number(month.slice(5, 7)) - 1] });
    });
    return marks;
  }, [items]);

  const hoveredItem = hovered != null ? items[hovered] : null;
  const tipAnchor = (() => {
    if (!hoveredItem) return 0;
    if (hoveredItem.kind === "injury") {
      const band = bands[hoveredItem.band];
      return slotX(band.start) + (band.slots * slot) / 2;
    }
    return slotCx(hovered!);
  })();

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const wrap = wrapRef.current;
    if (hovered == null || !outer || !wrap) {
      setTipPos(null);
      return;
    }
    const outerRect = outer.getBoundingClientRect();
    const wrapRect = wrap.getBoundingClientRect();
    const x = wrapRect.left - outerRect.left + (tipAnchor / W) * wrapRect.width;
    setTipPos({ x, flip: x > outerRect.width / 2 });
  }, [hovered, tipAnchor, W]);

  return (
    <StatWindow title={`Histórico da Temporada — ${playerName}`} onClose={onClose}>
      <div className="matchlog">
        {state.status === "loading" ? <p className="matchlog-empty">Carregando partidas…</p> : null}
        {state.status === "error" ? (
          <p className="matchlog-empty">Histórico de partidas indisponível para este atleta.</p>
        ) : null}
        {state.status === "ok" ? (
          <>
            {!leagueComps && competitions.length > 1 ? (
              <div className="matchlog-comps" role="tablist" aria-label="Competição">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!compFilter}
                  className={!compFilter ? "is-active" : ""}
                  onClick={() => setCompFilter(null)}
                >
                  Todas
                </button>
                {competitions.map((comp) => (
                  <button
                    key={comp.cid}
                    type="button"
                    role="tab"
                    aria-selected={compFilter === comp.cid}
                    className={compFilter === comp.cid ? "is-active" : ""}
                    onClick={() => setCompFilter(comp.cid)}
                  >
                    {comp.name}
                  </button>
                ))}
              </div>
            ) : null}

            {games.length && (leagueComps || hasOppTiers) ? (
              <div className="matchlog-toolbar">
                {leagueComps ? (
                  <p className="matchlog-scope">
                    <i className="fa-solid fa-filter" aria-hidden="true" /> Só jogos de <strong>{compName}</strong> em{" "}
                    {seasonYear}
                  </p>
                ) : (
                  <span />
                )}
                {hasOppTiers ? (
                  <button
                    type="button"
                    className={`matchlog-opp-btn${view === "opp" ? " is-active" : ""}`}
                    onClick={() => setView(view === "opp" ? "main" : "opp")}
                    aria-pressed={view === "opp"}
                  >
                    <i className="fa-solid fa-layer-group" aria-hidden="true" /> Contra melhores, medianos e piores
                  </button>
                ) : null}
              </div>
            ) : null}
            {!games.length ? (
              <p className="matchlog-empty">
                {leagueComps && !leagueComps.length
                  ? "O Transfermarkt não registra partidas desta competição."
                  : fromSofascore
                    ? `O SofaScore não tem partidas do atleta nesta competição em ${seasonYear}.`
                  : leagueComps
                    ? `Nenhuma partida desta competição registrada em ${seasonYear}.`
                    : `Nenhuma partida registrada em ${seasonYear}.`}
              </p>
            ) : view === "opp" && hasOppTiers ? (
              <OpponentView games={games} onBack={() => setView("main")} />
            ) : (
              <>
                <div className="matchlog-kpis">
                  <div className="matchlog-kpi">
                    <span className="matchlog-kpi-label">Jogos</span>
                    <strong className="tabular">{totals.apps}</strong>
                  </div>
                  <div className="matchlog-kpi">
                    <span className="matchlog-kpi-label">Titular</span>
                    <strong className="tabular">{totals.xi}</strong>
                    <span className="matchlog-kpi-sub tabular">
                      {totals.apps ? Math.round((totals.xi / totals.apps) * 100) : 0}% dos jogos
                    </span>
                  </div>
                  <div className="matchlog-kpi">
                    <span className="matchlog-kpi-label">Minutos</span>
                    <strong className="tabular">{totals.minutes.toLocaleString("pt-BR")}</strong>
                    <span className="matchlog-kpi-sub tabular">
                      {totals.apps ? Math.round(totals.gameMinutes / totals.apps) : 0} min/jogo
                    </span>
                  </div>
                  <div className="matchlog-kpi tone-goal">
                    <span className="matchlog-kpi-label">Gols</span>
                    <strong className="tabular">
                      <BallIcon size={18} />
                      {totals.goals}
                    </strong>
                  </div>
                  <div className="matchlog-kpi tone-assist">
                    <span className="matchlog-kpi-label">Assistências</span>
                    <strong className="tabular">
                      <BootIcon size={18} />
                      {totals.assists}
                    </strong>
                  </div>
                  <div className="matchlog-kpi">
                    <span className="matchlog-kpi-label">Cartões</span>
                    <strong className="tabular matchlog-kpi-cards">
                      <span>
                        <CardChip tone="yellow" />
                        {totals.yellows}
                      </span>
                      <span>
                        <CardChip tone="red" />
                        {totals.reds}
                      </span>
                    </strong>
                  </div>
                </div>

                {hasRatings ? (
                  <PerformancePanel
                    games={games}
                    active={activeBand}
                    picked={bandPick}
                    onHover={setBandHover}
                    onPick={setBandPick}
                  />
                ) : null}

                {(
                <>
                <div className="matchlog-chart-outer" ref={outerRef}>
                <div className="matchlog-chart-scroll" ref={scrollRef}>
                  <div className="matchlog-chart-wrap" ref={wrapRef} style={{ width: W }}>
                    <svg
                      className="matchlog-chart"
                      viewBox={`0 0 ${W} ${H}`}
                      role="img"
                      aria-label="Minutos por partida na temporada, com lesões"
                    >
                      <defs>
                        <pattern
                          id={`${uid}-hatch`}
                          width="7"
                          height="7"
                          patternUnits="userSpaceOnUse"
                          patternTransform="rotate(45)"
                        >
                          <rect width="7" height="7" fill="rgba(251,113,133,0.07)" />
                          <line x1="0" y1="0" x2="0" y2="7" stroke="rgba(251,113,133,0.4)" strokeWidth="2.2" />
                        </pattern>
                        <linearGradient id={`${uid}-xi`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#bae6fd" />
                          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.85" />
                        </linearGradient>
                        <linearGradient id={`${uid}-sub`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.55" />
                          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.28" />
                        </linearGradient>
                      </defs>

                      {[0, 45, 90].map((tick) => {
                        const y = baseY - (tick / maxMin) * barAreaH;
                        return (
                          <g key={tick}>
                            <line
                              x1={gutterL}
                              x2={W - padR}
                              y1={y}
                              y2={y}
                              className={tick === 0 ? "matchlog-baseline" : "matchlog-gridline"}
                            />
                            <text x={gutterL - 6} y={y + 3} className="matchlog-tick" textAnchor="end">
                              {tick}
                            </text>
                          </g>
                        );
                      })}

                      {monthMarks.map((mark, markIndex) => (
                        <g key={mark.index}>
                          {markIndex > 0 ? (
                            <line
                              x1={slotX(mark.index)}
                              x2={slotX(mark.index)}
                              y1={laneTop - 4}
                              y2={baseY + 5}
                              className="matchlog-month-sep"
                            />
                          ) : null}
                          {markIndex === 0 || slotX(mark.index) - slotX(monthMarks[markIndex - 1].index) >= 22 ? (
                            <text x={slotX(mark.index) + 3} y={baseY + 17} className="matchlog-xlabel">
                              {mark.label}
                            </text>
                          ) : null}
                        </g>
                      ))}

                      {hovered != null ? (
                        <rect
                          x={
                            hoveredItem?.kind === "injury"
                              ? slotX(bands[hoveredItem.band].start)
                              : slotX(hovered)
                          }
                          y={laneTop - 4}
                          width={hoveredItem?.kind === "injury" ? bands[hoveredItem.band].slots * slot : slot}
                          height={barAreaH + 4}
                          rx="3"
                          className="matchlog-hover-col"
                        />
                      ) : null}

                      {bands.map((band, bandIndex) => {
                        const x = slotX(band.start);
                        const width = band.slots * slot;
                        const cx = x + width / 2;
                        return (
                          <g key={`${band.inj.s}-${bandIndex}`} className="matchlog-injury-band">
                            <rect
                              x={x + 0.5}
                              y={laneTop - 4}
                              width={Math.max(width - 1, 1)}
                              height={barAreaH + 4}
                              rx="3"
                              fill={`url(#${uid}-hatch)`}
                              className="matchlog-injury-fill"
                            />
                            <line x1={x + 0.5} x2={x + 0.5} y1={laneTop - 4} y2={baseY} className="matchlog-injury-edge" />
                            <MedicalMark x={cx - 6} y={laneTop + 2} />
                            <text
                              transform={`translate(${cx + 3},${laneTop + 64}) rotate(-90)`}
                              className="matchlog-injury-label"
                              textAnchor="middle"
                            >
                              Lesão{band.inj.mg ? ` · ${band.inj.mg} ${band.inj.mg === 1 ? "jogo" : "jogos"}` : ""}
                            </text>
                          </g>
                        );
                      })}

                      {items.map((item, index) => {
                        if (item.kind === "injury") {
                          return (
                            <rect
                              key={`inj-${index}`}
                              x={slotX(index)}
                              y={0}
                              width={slot}
                              height={H}
                              fill="transparent"
                              onMouseEnter={() => setHovered(index)}
                              onMouseLeave={() => setHovered((current) => (current === index ? null : current))}
                            />
                          );
                        }
                        const { game } = item;
                        const x = slotX(index) + (slot - barW) / 2;
                        const minutes = game.st === "played" ? (game.min ?? 0) : 0;
                        const h = Math.max(2, (Math.min(minutes, maxMin) / maxMin) * barAreaH);
                        const bench = game.st !== "played";
                        const top = bench ? baseY - 4 : baseY - h;
                        const markerX = slotCx(index);
                        let cursor = top - 3;
                        const stack: ReactNode[] = [];
                        if (!bench && (game.yc || game.rc || game.yrc)) {
                          const two = Boolean(game.yrc || (game.yc && game.rc));
                          cursor -= 6.4;
                          stack.push(
                            <g key="cards" transform={`translate(${markerX - (two ? 4.8 : 2.2)},${cursor})`}>
                              {game.yrc ? (
                                <>
                                  <rect width="4.4" height="6.4" rx="0.9" className="matchlog-card-yellow" />
                                  <rect x="5.2" width="4.4" height="6.4" rx="0.9" className="matchlog-card-red" />
                                </>
                              ) : (
                                <>
                                  {game.yc ? (
                                    <rect width="4.4" height="6.4" rx="0.9" className="matchlog-card-yellow" />
                                  ) : null}
                                  {game.rc ? (
                                    <rect x={game.yc ? 5.2 : 0} width="4.4" height="6.4" rx="0.9" className="matchlog-card-red" />
                                  ) : null}
                                </>
                              )}
                            </g>,
                          );
                          cursor -= 3;
                        }
                        const iconSize = Math.min(16, Math.max(13, slot * 0.9));
                        if (game.g) {
                          cursor -= iconSize;
                          stack.push(
                            <g key="g">
                              <BallIcon size={iconSize} x={markerX - iconSize / 2} y={cursor} />
                              {game.g > 1 ? (
                                <g transform={`translate(${markerX + iconSize / 2 - 1},${cursor + 1})`}>
                                  <circle r="4.4" className="matchlog-badge" />
                                  <text y="2.6" className="matchlog-badge-text" textAnchor="middle">
                                    {game.g}
                                  </text>
                                </g>
                              ) : null}
                            </g>,
                          );
                          cursor -= 2;
                        }
                        if (game.a) {
                          cursor -= iconSize;
                          stack.push(
                            <g key="a">
                              <BootIcon size={iconSize} x={markerX - iconSize / 2} y={cursor} />
                              {game.a > 1 ? (
                                <g transform={`translate(${markerX + iconSize / 2 - 1},${cursor + 1})`}>
                                  <circle r="4.4" className="matchlog-badge assist" />
                                  <text y="2.6" className="matchlog-badge-text" textAnchor="middle">
                                    {game.a}
                                  </text>
                                </g>
                              ) : null}
                            </g>,
                          );
                        }
                        const fill = bench ? undefined : `url(#${uid}-${game.xi ? "xi" : "sub"})`;
                        const rating = !bench ? game.ss?.r : undefined;
                        const lit = activeBand != null && isFullRated(game) && bandOf(rating as number) === activeBand;
                        const dim = activeBand != null && !lit;
                        const short = (game.min ?? 0) < CONSISTENCY_MIN_MINUTES;
                        return (
                          <g
                            key={`${game.d}-${index}`}
                            className={dim ? "matchlog-game is-dim" : lit ? "matchlog-game is-lit" : "matchlog-game"}
                            onMouseEnter={() => setHovered(index)}
                            onMouseLeave={() => setHovered((current) => (current === index ? null : current))}
                          >
                            <rect x={slotX(index)} y={0} width={slot} height={H} fill="transparent" />
                            {hasRatings && rating ? (
                              <rect
                                x={x}
                                y={cellY}
                                width={barW}
                                height={cellH}
                                rx={Math.min(3, barW / 3)}
                                className={`matchlog-cell${short ? " is-short" : ""}`}
                                style={{ ["--a" as string]: GRADE_ALPHA[gradeOf(rating)] ?? 0.2 }}
                              />
                            ) : null}
                            {stack}
                            <rect
                              x={x}
                              y={top}
                              width={barW}
                              height={bench ? 4 : h}
                              rx={Math.min(3, barW / 3)}
                              fill={fill}
                              className={`matchlog-bar ${bench ? "bench" : game.xi ? "xi" : "sub"}${hovered === index ? " is-hover" : ""}`}
                            />
                          </g>
                        );
                      })}
                    </svg>

                  </div>
                </div>
                    {hoveredItem && tipPos ? (
                      <div
                        className={`matchlog-tip${tipPos.flip ? " is-left" : " is-right"}`}
                        style={{ left: tipPos.x }}
                        role="tooltip"
                      >
                        {hoveredItem.kind === "game" ? (
                          (() => {
                            const { game } = hoveredItem;
                            return (
                              <>
                                <div className="matchlog-tip-head">
                                  <strong>{fmtDateLong(game.d)}</strong>
                                  <span>{game.comp}</span>
                                  {game.rd ? <span>R{game.rd}</span> : null}
                                </div>
                                <div className="matchlog-tip-score">
                                  {game.v === "h" ? "vs" : "em"} {game.opp ?? "adversário —"}
                                  {game.sc ? <strong className="tabular"> {game.sc}</strong> : null}
                                </div>
                                <div className="matchlog-tip-line">
                                  <span>{participationLabel(game)}</span>
                                  <span className="tabular">{minutesLabel(game)}</span>
                                </div>
                                {game.st === "played" && (game.ss?.r || game.ss?.rl) ? (
                                  <div className="matchlog-tip-ss">
                                    {game.ss?.r ? (
                                      <span>
                                        Desempenho{" "}
                                        <b className={`matchlog-grade ${gradeCls(game.ss.r)}`}>{gradeOf(game.ss.r)}</b>
                                        {(game.min ?? 0) < CONSISTENCY_MIN_MINUTES ? (
                                          <em className="matchlog-tip-short"> jogo curto</em>
                                        ) : null}
                                      </span>
                                    ) : null}
                                    {game.ss?.rl ? (
                                      <span>
                                        {game.ss.rl}
                                        {game.ss.form ? ` · ${game.ss.form}` : ""}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                                {game.st === "played" && (game.g || game.a || game.yc || game.rc || game.yrc) ? (
                                  <div className="matchlog-tip-events">
                                    {game.g ? (
                                      <span>
                                        <BallIcon size={13} /> {game.g} {game.g === 1 ? "gol" : "gols"}
                                      </span>
                                    ) : null}
                                    {game.a ? (
                                      <span>
                                        <BootIcon size={13} /> {game.a} {game.a === 1 ? "assistência" : "assistências"}
                                      </span>
                                    ) : null}
                                    {game.yrc ? (
                                      <span>
                                        <CardChip tone="yellow" />
                                        <CardChip tone="red" /> 2º amarelo (expulso)
                                      </span>
                                    ) : game.yc ? (
                                      <span>
                                        <CardChip tone="yellow" /> {game.yc > 1 ? `${game.yc} amarelos` : "amarelo"}
                                      </span>
                                    ) : null}
                                    {game.rc ? (
                                      <span>
                                        <CardChip tone="red" /> vermelho direto
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                              </>
                            );
                          })()
                        ) : (
                          (() => {
                            const { inj } = bands[hoveredItem.band];
                            return (
                              <>
                                <div className="matchlog-tip-head is-injury">
                                  <i className="fa-solid fa-kit-medical" aria-hidden="true" />
                                  <strong>{injuryLabel(inj.n)}</strong>
                                </div>
                                <div className="matchlog-tip-score">
                                  {fmtInjuryDate(inj.s)}
                                  {inj.e ? ` — ${fmtInjuryDate(inj.e)}` : " — em aberto"}
                                </div>
                                <div className="matchlog-tip-line">
                                  {inj.d ? (
                                    <span className="tabular">
                                      {inj.d} {inj.d === 1 ? "dia" : "dias"} fora
                                    </span>
                                  ) : (
                                    <span />
                                  )}
                                  {inj.mg ? (
                                    <span className="tabular">
                                      {inj.mg} {inj.mg === 1 ? "jogo perdido" : "jogos perdidos"}
                                    </span>
                                  ) : null}
                                </div>
                              </>
                            );
                          })()
                        )}
                      </div>
                    ) : null}
                </div>

                <div className="matchlog-legend" aria-hidden="true">
                  {hasRatings ? (
                    <span>
                      <i className="matchlog-perf-ramp" /> Nota do jogo (mais forte = melhor; vazado = &lt;45 min)
                    </span>
                  ) : null}
                  <span>
                    <i className="matchlog-swatch xi" /> Titular
                  </span>
                  <span>
                    <i className="matchlog-swatch sub" /> Entrou
                  </span>
                  <span>
                    <i className="matchlog-swatch bench" /> Banco
                  </span>
                  <span>
                    <BallIcon size={13} /> Gol
                  </span>
                  <span>
                    <BootIcon size={13} /> Assist.
                  </span>
                  <span>
                    <CardChip tone="yellow" /> Amarelo
                  </span>
                  <span>
                    <CardChip tone="red" /> Vermelho
                  </span>
                  {bands.length ? (
                    <span>
                      <i className="matchlog-swatch injury" /> Lesão (jogos perdidos)
                    </span>
                  ) : null}
                </div>
                </>
                )}
              </>
            )}

            {injuries.length ? (
              <section className="matchlog-injuries" aria-label="Lesões na temporada">
                <header className="matchlog-injuries-head">
                  <i className="fa-solid fa-kit-medical" aria-hidden="true" />
                  <h4>Lesões na temporada</h4>
                  <span className="matchlog-injuries-count tabular">{injuries.length}</span>
                </header>
                <ul>
                  {injuries.map((inj, index) => (
                    <li key={`${inj.s}-${index}`} className="matchlog-injury">
                      <span className="matchlog-injury-icon" aria-hidden="true">
                        <i className="fa-solid fa-user-injured" />
                      </span>
                      <div className="matchlog-injury-body">
                        <strong>{injuryLabel(inj.n)}</strong>
                        <span className="matchlog-injury-period">
                          {fmtInjuryDate(inj.s)}
                          {inj.e ? ` — ${fmtInjuryDate(inj.e)}` : " — em aberto"}
                        </span>
                      </div>
                      <div className="matchlog-injury-meta">
                        {inj.d ? (
                          <span className="matchlog-chip">
                            <strong className="tabular">{inj.d}</strong> {inj.d === 1 ? "dia" : "dias"} fora
                          </span>
                        ) : null}
                        {inj.mg ? (
                          <span className="matchlog-chip">
                            <strong className="tabular">{inj.mg}</strong>{" "}
                            {inj.mg === 1 ? "jogo perdido" : "jogos perdidos"}
                          </span>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="matchlog-injuries-src">Histórico de lesões documentado pelo Transfermarkt.</p>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </StatWindow>
  );
}
