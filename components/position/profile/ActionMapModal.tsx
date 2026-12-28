"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ACTION_ASSIST,
  ACTION_KEYPASS,
  ACTION_LONG,
  ACTION_OK,
  actionGroup,
  actionXt,
  DEFENSIVE_LABELS,
  entersFinalThird,
  inBox,
  isCornerKick,
  ACTION_MAP_DATA_VERSION,
  isKickoff,
  isProgressive,
  isProgressiveCarry,
  passCluster,
  passXkp,
  passXp,
  passXpv,
  type ActionGroup,
  type ActionInsightMetric,
  type ActionInsights,
  type ActionMapFile,
  type ActionMapGame,
  type ActionTuple,
  type ShotTuple,
} from "@/lib/actionMap";
import { StatWindow } from "./ScoutStatsSections";
import { COMPASS_FILTERS, CompassLegend, CompassModeToggle, CompassPitch, ZoneStatsTable, type CompassFilter, type CompassMode } from "./PassCompass";
import { zonesFromGames } from "@/lib/passZones";
import { GoalFace, SHOT_FILTERS, ShotLegend, ShotPitch, ShotSide, shotMatches, type ShotFilter, type ShotItem } from "./ShotMap";

type Props = {
  league: string;
  season: string;
  ssId: string | null;
  athleteId: string | null;
  playerName: string;
  onClose: () => void;
};

type View = "patterns" | "compass" | "highlights" | "carries" | "shots" | "defense" | "all";
type Highlight = "hard_ok" | "hard_try" | "value" | "danger";
type CarryMode = "prog" | "shot" | "value" | "box" | "dribbles";
type DefMode = "all" | "prog";
type PassFilter = "all" | "ok" | "fail" | "prog" | "final3" | "key";

const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: "patterns", label: "Padrões de passe", icon: "fa-diagram-project" },
  { id: "compass", label: "Bússola de passes", icon: "fa-compass" },
  { id: "highlights", label: "Passes em destaque", icon: "fa-star" },
  { id: "carries", label: "Conduções e dribles", icon: "fa-person-running" },
  { id: "shots", label: "Finalizações", icon: "fa-futbol" },
  { id: "defense", label: "Defesa", icon: "fa-shield-halved" },
  { id: "all", label: "Todas as ações", icon: "fa-layer-group" },
];

const HIGHLIGHTS: { id: Highlight; label: string; needsOutcome?: boolean }[] = [
  { id: "hard_ok", label: "Mais difíceis acertados", needsOutcome: true },
  { id: "hard_try", label: "Mais difíceis tentados" },
  { id: "value", label: "Maior valor", needsOutcome: true },
  { id: "danger", label: "Mais perigosos" },
];

const CARRY_MODES: { id: CarryMode; label: string }[] = [
  { id: "prog", label: "Progressivas" },
  { id: "shot", label: "Viraram finalização" },
  { id: "value", label: "Mais valiosas" },
  { id: "box", label: "Para a área" },
  { id: "dribbles", label: "Dribles em zona de valor" },
];

const DEF_MODES: { id: DefMode; label: string }[] = [
  { id: "all", label: "Por tipo" },
  { id: "prog", label: "Viraram progressão" },
];

const PASS_FILTERS: { id: PassFilter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "ok", label: "Certos" },
  { id: "fail", label: "Errados" },
  { id: "prog", label: "Progressivos" },
  { id: "final3", label: "Ao terço final" },
  { id: "key", label: "Passes-chave" },
];

const LAYERS: { id: ActionGroup; label: string; color: string }[] = [
  { id: "passes", label: "Passes", color: "#1be7ff" },
  { id: "carries", label: "Conduções", color: "#8980f5" },
  { id: "defensive", label: "Ações defensivas", color: "#31e981" },
  { id: "dribbles", label: "Dribles", color: "#ff9f43" },
];

const CLUSTER_COLORS = ["#1be7ff", "#ff9f43", "#c77dff", "#31e981", "#fed766"];
const DEF_STYLE: Record<string, { color: string; shape: "circle" | "triangle" | "square" | "cross" | "ring" }> = {
  tk: { color: "#31e981", shape: "circle" },
  int: { color: "#4ea8de", shape: "triangle" },
  clr: { color: "#f4d35e", shape: "square" },
  blk: { color: "#ff6b9a", shape: "cross" },
  rec: { color: "#a3b1c2", shape: "ring" },
};
const DEF_ORDER = ["tk", "int", "clr", "blk", "rec"];
const DEF_HINT: Record<string, string> = {
  tk: "tira a bola do adversário",
  int: "corta a linha de passe",
  clr: "afasta a bola do perigo",
  blk: "bloqueia passe ou chute",
  rec: "fica com a bola solta",
};
const FAM_LABEL: Record<string, string> = {
  gk: "goleiros",
  cb: "zagueiros",
  fb: "laterais",
  mf: "meio-campistas",
  fw: "atacantes",
};

const FAIL = "#fe4a49";
const KEY = "#fed766";
const CARRY = "#8980f5";
const PITCH_W = 105;
const PITCH_H = 68;
const TOP_N = 10;
const px = (x: number) => (x * PITCH_W) / 100;
// y do SofaScore: 0 = direita do time → com o ataque para a direita, a esquerda fica no alto
const py = (y: number) => ((100 - y) * PITCH_H) / 100;

function fmt(value: number, digits = 1): string {
  return value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function meters(a: ActionTuple): number {
  if (a[3] == null || a[4] == null) return 0;
  return Math.hypot((a[3] - a[1]) * 1.05, (a[4] - a[2]) * 0.68);
}

/** Sem resultado na coleta (v1), toda ação conta como tentada — nada é "errado". */
function isOk(a: ActionTuple, known: boolean): boolean {
  return !known || Boolean(a[5] & ACTION_OK);
}

function isRestart(a: ActionTuple): boolean {
  return isCornerKick(a[1], a[2]) || isKickoff(a[1], a[2]);
}

function passMatches(a: ActionTuple, filter: PassFilter, known: boolean): boolean {
  const [, x, y, ex, , f] = a;
  const corner = isCornerKick(x, y);
  if (filter === "ok") return isOk(a, known);
  if (filter === "fail") return !isOk(a, known);
  if (filter === "prog") return !corner && isOk(a, known) && isProgressive(x, ex);
  if (filter === "final3") return !corner && isOk(a, known) && entersFinalThird(x, ex);
  if (filter === "key") return Boolean(f & (ACTION_KEYPASS | ACTION_ASSIST));
  return true;
}

function gameLabel(g: ActionMapGame): string {
  const where = g.v === "h" ? "(c)" : "(f)";
  const rd = g.rd ? `R${g.rd} · ` : "";
  return `${rd}${g.opp ?? "?"} ${where}${g.sc ? ` ${g.sc}` : ""}`;
}

function shortGame(g: ActionMapGame): string {
  return `${g.rd ? `R${g.rd} ` : ""}${g.opp ?? "?"} ${g.v === "h" ? "(c)" : "(f)"}`;
}

type Item = { a: ActionTuple; g: ActionMapGame };
type ShotCarry = Item & { shot: ShotTuple; drib: ActionTuple | null };
type WonBall = { g: ActionMapGame; win: ActionTuple; carry: ActionTuple | null; pass: ActionTuple | null; bits: number };

/** Seta de destaque: haste fina + ponta pequena (metros do campo). */
function Arrow({
  a,
  color,
  width,
  opacity = 1,
  title,
}: {
  a: ActionTuple;
  color: string;
  width: number;
  opacity?: number;
  title?: string;
}) {
  if (a[3] == null || a[4] == null) return null;
  const x1 = px(a[1]);
  const y1 = py(a[2]);
  const x2 = px(a[3]);
  const y2 = py(a[4]);
  const len = Math.hypot(x2 - x1, y2 - y1) || 0.001;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const head = Math.min(len * 0.4, 1.1 + width * 1.6);
  const hw = head * 0.42;
  const bx = x2 - ux * head;
  const by = y2 - uy * head;
  return (
    <g className="am-arrow" opacity={opacity}>
      <line x1={x1} y1={y1} x2={bx + ux * 0.1} y2={by + uy * 0.1} stroke={color} strokeWidth={width} strokeLinecap="round" />
      <path d={`M${x2},${y2} L${bx - uy * hw},${by + ux * hw} L${bx + uy * hw},${by - ux * hw} Z`} fill={color} />
      <circle cx={x1} cy={y1} r={width * 0.9} fill={color} />
      {title ? <title>{title}</title> : null}
    </g>
  );
}

/** Traço de volume (muitas ações): linha fina com ponto no destino. */
function Comet({
  a,
  color,
  width,
  opacity,
  dashed,
  failed,
  title,
}: {
  a: ActionTuple;
  color: string;
  width: number;
  opacity: number;
  dashed?: boolean;
  failed?: boolean;
  title?: string;
}) {
  if (a[3] == null || a[4] == null) return null;
  const x1 = px(a[1]);
  const y1 = py(a[2]);
  const x2 = px(a[3]);
  const y2 = py(a[4]);
  return (
    <g opacity={opacity}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={width * 0.6}
        strokeDasharray={dashed ? "0.8 0.6" : undefined}
        strokeLinecap="round"
      />
      {failed ? (
        <path
          d={`M${x2 - 0.5},${y2 - 0.5} L${x2 + 0.5},${y2 + 0.5} M${x2 + 0.5},${y2 - 0.5} L${x2 - 0.5},${y2 + 0.5}`}
          stroke={color}
          strokeWidth={0.25}
        />
      ) : (
        <circle cx={x2} cy={y2} r={width * 0.85} fill={color} />
      )}
      {title ? <title>{title}</title> : null}
    </g>
  );
}

function Badge({ x, y, n, color, active }: { x: number; y: number; n: number; color: string; active?: boolean }) {
  return (
    <g className="am-badge" transform={`translate(${px(x)} ${py(y)})`}>
      <circle r={active ? 1.75 : 1.45} fill={color} stroke="#0a211d" strokeWidth={0.3} />
      <text y={0.6} textAnchor="middle">
        {n}
      </text>
    </g>
  );
}

function DefMark({ a, known, size = 1 }: { a: ActionTuple; known: boolean; size?: number }) {
  const style = DEF_STYLE[a[0]] ?? DEF_STYLE.rec;
  const x = px(a[1]);
  const y = py(a[2]);
  const ok = isOk(a, known);
  const fill = ok ? style.color : "none";
  const label = `${DEFENSIVE_LABELS[a[0]] ?? a[0]}${known && !ok ? " (sem sucesso)" : ""}`;
  const r = 1.15 * size;
  if (style.shape === "triangle") {
    return (
      <path d={`M${x},${y - r * 1.2} L${x + r * 1.1},${y + r * 0.8} L${x - r * 1.1},${y + r * 0.8} Z`} fill={fill} fillOpacity={0.95} stroke={ok ? "#06101c" : style.color} strokeWidth={ok ? 0.22 : 0.32}>
        <title>{label}</title>
      </path>
    );
  }
  if (style.shape === "square") {
    return (
      <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} fill={fill} fillOpacity={0.95} stroke={ok ? "#06101c" : style.color} strokeWidth={ok ? 0.22 : 0.32}>
        <title>{label}</title>
      </rect>
    );
  }
  if (style.shape === "cross") {
    return (
      <path d={`M${x - r},${y - r} L${x + r},${y + r} M${x + r},${y - r} L${x - r},${y + r}`} stroke={style.color} strokeWidth={0.5}>
        <title>{label}</title>
      </path>
    );
  }
  if (style.shape === "ring") {
    return (
      <circle cx={x} cy={y} r={r * 0.75} fill="none" stroke={style.color} strokeOpacity={0.75} strokeWidth={0.3}>
        <title>{label}</title>
      </circle>
    );
  }
  return (
    <circle cx={x} cy={y} r={r} fill={fill} fillOpacity={0.95} stroke={ok ? "#06101c" : style.color} strokeWidth={ok ? 0.22 : 0.32}>
      <title>{label}</title>
    </circle>
  );
}

function DefLegendIcon({ type }: { type: string }) {
  const s = DEF_STYLE[type] ?? DEF_STYLE.rec;
  return (
    <svg className="am-def-icon" viewBox="-2 -2 4 4" aria-hidden="true">
      {s.shape === "triangle" ? <path d="M0,-1.4 L1.3,1 L-1.3,1 Z" fill={s.color} /> : null}
      {s.shape === "square" ? <rect x={-1.1} y={-1.1} width={2.2} height={2.2} fill={s.color} /> : null}
      {s.shape === "cross" ? <path d="M-1.2,-1.2 L1.2,1.2 M1.2,-1.2 L-1.2,1.2" stroke={s.color} strokeWidth={0.6} /> : null}
      {s.shape === "ring" ? <circle r={1} fill="none" stroke={s.color} strokeWidth={0.45} /> : null}
      {s.shape === "circle" ? <circle r={1.2} fill={s.color} /> : null}
    </svg>
  );
}

function Pitch({ children, label, caption }: { children: ReactNode; label: string; caption: ReactNode }) {
  return (
    <figure className="action-map-pitch">
      <svg viewBox={`-3 -2 ${PITCH_W + 6} ${PITCH_H + 4}`} role="img" aria-label={label}>
        <defs>
          <linearGradient id="am-turf" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#0d2a24" />
            <stop offset="1" stopColor="#0a211d" />
          </linearGradient>
        </defs>
        <rect x={0} y={0} width={PITCH_W} height={PITCH_H} fill="url(#am-turf)" />
        {Array.from({ length: 12 }, (_, i) =>
          i % 2 ? <rect key={i} x={(PITCH_W / 12) * i} y={0} width={PITCH_W / 12} height={PITCH_H} className="am-stripe" /> : null,
        )}
        <g className="action-map-lines">
          <rect x="0" y="0" width={PITCH_W} height={PITCH_H} />
          <line x1={PITCH_W / 2} y1="0" x2={PITCH_W / 2} y2={PITCH_H} />
          <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r="9.15" />
          <rect x="0" y="13.85" width="16.5" height="40.3" />
          <rect x={PITCH_W - 16.5} y="13.85" width="16.5" height="40.3" />
          <rect x="0" y="24.85" width="5.5" height="18.3" />
          <rect x={PITCH_W - 5.5} y="24.85" width="5.5" height="18.3" />
          <path d={`M16.5,${PITCH_H / 2 - 7.3} A9.15,9.15 0 0 1 16.5,${PITCH_H / 2 + 7.3}`} />
          <path d={`M${PITCH_W - 16.5},${PITCH_H / 2 - 7.3} A9.15,9.15 0 0 0 ${PITCH_W - 16.5},${PITCH_H / 2 + 7.3}`} />
          <rect x={-1.6} y={PITCH_H / 2 - 3.66} width={1.6} height={7.32} />
          <rect x={PITCH_W} y={PITCH_H / 2 - 3.66} width={1.6} height={7.32} />
          <line className="action-map-third" x1={PITCH_W * (2 / 3)} y1="0" x2={PITCH_W * (2 / 3)} y2={PITCH_H} />
        </g>
        <g className="am-spots">
          <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r={0.35} />
          <circle cx={11} cy={PITCH_H / 2} r={0.3} />
          <circle cx={PITCH_W - 11} cy={PITCH_H / 2} r={0.3} />
        </g>
        {children}
      </svg>
      <figcaption>
        <span>Ataque →</span>
        <span>{caption}</span>
      </figcaption>
    </figure>
  );
}

/** Linha de número: rótulo + valor à direita e, com percentil, barra fina da posição na liga. */
function SideStat({
  label,
  value,
  sub,
  ins,
  metric,
}: {
  label: string;
  value: string;
  sub?: string;
  ins?: ActionInsights | null;
  metric?: ActionInsightMetric;
}) {
  const pct = metric ? ins?.pct?.[metric] : undefined;
  const tone = pct == null ? "" : pct >= 65 ? " is-up" : pct <= 35 ? " is-down" : "";
  return (
    <div className={`am-stat${tone}`}>
      <div className="am-stat-head">
        <span className="am-stat-label">{label}</span>
        <span className="am-stat-value">{value}</span>
      </div>
      {pct != null ? (
        <div
          className="am-stat-bar"
          title={`Percentil ${pct} entre ${FAM_LABEL[ins?.fam ?? ""] ?? "a posição"} da liga com 450+ min (${ins?.ref ?? 0} atletas)`}
        >
          <span className="am-stat-track">
            <span style={{ width: `${Math.max(3, pct)}%` }} />
          </span>
          <b>P{pct}</b>
        </div>
      ) : null}
      {sub ? <span className="am-stat-sub">{sub}</span> : null}
    </div>
  );
}

export function ActionMapModal({ league, season, ssId, athleteId, playerName, onClose }: Props) {
  const [data, setData] = useState<ActionMapFile | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "empty">("loading");
  const [view, setView] = useState<View>("patterns");
  const [highlight, setHighlight] = useState<Highlight>("hard_try");
  const [carryMode, setCarryMode] = useState<CarryMode>("prog");
  const [defTypes, setDefTypes] = useState<Set<string>>(() => new Set(["tk", "int", "clr", "blk"]));
  const [layers, setLayers] = useState<Set<ActionGroup>>(() => new Set<ActionGroup>(["passes"]));
  const [passFilter, setPassFilter] = useState<PassFilter>("all");
  const [game, setGame] = useState<string>("all");
  const [focus, setFocus] = useState<number | null>(null);
  const [zoneSel, setZoneSel] = useState<number | null>(null);
  const [compassFilter, setCompassFilter] = useState<CompassFilter>("all");
  const [compassMode, setCompassMode] = useState<CompassMode>("all");
  const changeCompassMode = (mode: CompassMode) => {
    setCompassMode(mode);
    setCompassFilter(mode === "prog" ? "prog" : "all");
  };
  const [shotFilter, setShotFilter] = useState<ShotFilter>("all");
  const [shotSel, setShotSel] = useState<string | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams({ league, season });
    if (ssId) qs.set("ss", ssId);
    if (athleteId) qs.set("athlete_id", athleteId);
    let cancelled = false;
    fetch(`/api/action-map?${qs}&v=${ACTION_MAP_DATA_VERSION}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: ActionMapFile | null) => {
        if (cancelled) return;
        setData(payload);
        setStatus(payload?.games?.length ? "ok" : "empty");
      })
      .catch(() => {
        if (!cancelled) setStatus("empty");
      });
    return () => {
      cancelled = true;
    };
  }, [league, season, ssId, athleteId]);

  const [defMode, setDefMode] = useState<DefMode>("all");

  useEffect(() => setFocus(null), [view, highlight, carryMode, defMode, game]);

  const ins = data?.ins ?? null;
  const hasScores = Boolean(ins);
  const games = useMemo(() => (data?.games ?? []).filter((g) => game === "all" || String(g.e) === game), [data, game]);
  // ── ligações (condução → chute, recuperação → progressão) ──
  const links = data?.links ?? null;
  const insLinks = useMemo<ActionInsights | null>(() => (ins && links ? { ...ins, pct: { ...ins.pct, ...links.pct } } : ins), [ins, links]);
  const shotCarries = useMemo<ShotCarry[]>(() => {
    const byId = new Map(games.map((g) => [g.e, g]));
    return (links?.cs ?? []).flatMap(([e, c, s, d]) => {
      const g = byId.get(e);
      const shot = data?.shots?.s[s];
      return g?.a[c] && shot ? [{ g, a: g.a[c], shot, drib: d >= 0 ? g.a[d] : null }] : [];
    });
  }, [links, games, data]);
  const wonBalls = useMemo<WonBall[]>(() => {
    const byId = new Map(games.map((g) => [g.e, g]));
    return (links?.rp ?? []).flatMap(([e, w, c, p, bits]) => {
      const g = byId.get(e);
      return g?.a[w] ? [{ g, win: g.a[w], carry: c >= 0 ? g.a[c] : null, pass: p >= 0 ? g.a[p] : null, bits }] : [];
    });
  }, [links, games]);
  const items = useMemo<Item[]>(() => games.flatMap((g) => g.a.map((a) => ({ a, g }))), [games]);
  const actions = useMemo(() => items.map((it) => it.a), [items]);
  const minutes = useMemo(() => games.reduce((sum, g) => sum + (g.min ?? 0), 0), [games]);
  // certo/errado só quando todos os jogos do recorte vêm da coleta com resultado
  const known = useMemo(() => games.length > 0 && games.every((g) => !g.no_outcome), [games]);
  const per90 = (n: number) => (minutes > 0 ? (n * 90) / minutes : 0);

  useEffect(() => {
    if (!known && HIGHLIGHTS.find((h) => h.id === highlight)?.needsOutcome) setHighlight("hard_try");
    if (!known && (passFilter === "ok" || passFilter === "fail")) setPassFilter("all");
  }, [known, highlight, passFilter]);

  // ── passes em destaque ──
  const top = useMemo<Item[]>(() => {
    // passe errado com menos de 3 m = bloqueado na saída (a coleta grava o fim onde parou): sem destino real
    const passes = items.filter(
      (it) => (it.a[0] === "p" || it.a[0] === "c") && it.a[3] != null && !isRestart(it.a) && meters(it.a) >= 3,
    );
    let pool: Item[] = [];
    if (highlight === "hard_ok") pool = passes.filter((it) => passXp(it.a) != null && isOk(it.a, known));
    if (highlight === "hard_try") pool = passes.filter((it) => passXp(it.a) != null);
    if (highlight === "value") pool = passes.filter((it) => passXpv(it.a) != null);
    if (highlight === "danger") pool = passes.filter((it) => passXkp(it.a) != null && (!known || isOk(it.a, known)));
    const key = (it: Item) =>
      highlight === "hard_ok" || highlight === "hard_try" ? passXp(it.a) ?? 1 : -(highlight === "value" ? passXpv(it.a) ?? 0 : passXkp(it.a) ?? 0);
    return [...pool].sort((x, y) => key(x) - key(y)).slice(0, TOP_N);
  }, [items, highlight, known]);

  // ── conduções e dribles ──
  const carries = useMemo(() => items.filter((it) => it.a[0] === "bc" && it.a[3] != null), [items]);
  const topCarries = useMemo(
    () => [...carries].filter((it) => (actionXt(it.a) ?? 0) > 0).sort((x, y) => (actionXt(y.a) ?? 0) - (actionXt(x.a) ?? 0)).slice(0, TOP_N),
    [carries],
  );
  const boxCarries = useMemo(
    () => carries.filter((it) => inBox(it.a[3] as number, it.a[4] as number) && !inBox(it.a[1], it.a[2])),
    [carries],
  );
  const progCarries = useMemo(() => carries.filter((it) => isProgressiveCarry(it.a[1], it.a[3])), [carries]);
  const progMeters = useMemo(
    () => (progCarries.length ? progCarries.reduce((sum, it) => sum + meters(it.a), 0) / progCarries.length : null),
    [progCarries],
  );
  const dribbles = useMemo(() => items.filter((it) => it.a[0] === "dr"), [items]);
  const valueDribbles = useMemo(() => dribbles.filter((it) => it.a[1] >= 66.7), [dribbles]);

  // ── defesa ──
  const defItems = useMemo(() => items.filter((it) => DEF_STYLE[it.a[0]]), [items]);
  const defCount = useMemo(() => {
    const out: Record<string, { n: number; ok: number }> = {};
    for (const it of defItems) {
      const c = (out[it.a[0]] ??= { n: 0, ok: 0 });
      c.n += 1;
      if (isOk(it.a, known)) c.ok += 1;
    }
    return out;
  }, [defItems, known]);
  const defHeight = useMemo(() => {
    const xs = defItems.filter((it) => defTypes.has(it.a[0])).map((it) => it.a[1] * 1.05);
    return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
  }, [defItems, defTypes]);

  // ── todas as ações (camadas) ──
  const summary = useMemo(() => {
    const passes = actions.filter((a) => actionGroup(a[0]) === "passes");
    const okPasses = passes.filter((a) => isOk(a, known));
    const openPlay = okPasses.filter((a) => !isCornerKick(a[1], a[2]));
    return {
      passes: passes.length,
      passPct: known && passes.length ? (okPasses.length / passes.length) * 100 : null,
      prog: openPlay.filter((a) => isProgressive(a[1], a[3])).length,
      final3: openPlay.filter((a) => entersFinalThird(a[1], a[3])).length,
      key: passes.filter((a) => a[5] & (ACTION_KEYPASS | ACTION_ASSIST)).length,
      long: passes.filter((a) => a[5] & ACTION_LONG).length,
    };
  }, [actions, known]);
  const drawn = useMemo(() => {
    const out: { a: ActionTuple; group: ActionGroup }[] = [];
    for (const a of actions) {
      const group = actionGroup(a[0]);
      if (!group || !layers.has(group)) continue;
      if (group === "passes" && !passMatches(a, passFilter, known)) continue;
      out.push({ a, group });
    }
    return out;
  }, [actions, layers, passFilter, known]);
  const dense = drawn.length > 250;
  const lineOpacity = drawn.length > 900 ? 0.32 : dense ? 0.5 : 0.85;

  const toggle = <T,>(set: Set<T>, id: T, keepOne = true) => {
    const next = new Set(set);
    if (next.has(id)) {
      if (!keepOne || next.size > 1) next.delete(id);
    } else next.add(id);
    return next;
  };

  const clusters = ins?.clusters ?? [];
  const clusterItems = useMemo(
    () => items.filter((it) => it.a[0] === "p" && passCluster(it.a) >= 0),
    [items],
  );

  const famLabel = FAM_LABEL[ins?.fam ?? ""] ?? "posição";
  const zones = useMemo(() => zonesFromGames(games), [games]);
  useEffect(() => setCompassFilter(compassMode === "prog" ? "prog" : "all"), [zoneSel, compassMode]);

  // ── finalizações (shotmap do SofaScore) ──
  const shotData = data?.shots ?? null;
  const hasXg = Boolean(shotData?.has_xg);
  const gameById = useMemo(() => new Map((data?.games ?? []).map((g) => [g.e, g])), [data]);
  const shotItems = useMemo<ShotItem[]>(
    () =>
      (shotData?.s ?? [])
        .map((s, i) => ({ s, key: `${s[0]}-${i}` }))
        .filter((it) => (game === "all" || String(it.s[0]) === game) && shotMatches(it.s, shotFilter)),
    [shotData, game, shotFilter],
  );
  useEffect(() => setShotSel(null), [game, shotFilter]);
  const shotGameLabel = (e: number) => {
    const g = gameById.get(e);
    return g ? shortGame(g) : "jogo sem ações no mapa";
  };

  function renderPitch() {
    if (view === "patterns") {
      return (
        <Pitch label="Cinco padrões de passe mais frequentes" caption={`${clusterItems.length} passes nos 5 padrões · ${minutes.toLocaleString("pt-BR")} min`}>
          {clusterItems.map(({ a }, i) => {
            const c = passCluster(a);
            const dim = focus != null && focus !== c;
            return (
              <Comet key={i} a={a} color={CLUSTER_COLORS[c]} width={0.3} opacity={dim ? 0.03 : focus === c ? 0.5 : 0.16} />
            );
          })}
          {clusters.map((c) => {
            const dim = focus != null && focus !== c.id;
            return (
              <g key={c.id} opacity={dim ? 0.2 : 1}>
                <Arrow a={["p", c.x, c.y, c.ex, c.ey, 1]} color={CLUSTER_COLORS[c.id]} width={focus === c.id ? 0.7 : 0.55} />
                <Badge x={c.x} y={c.y} n={c.id + 1} color={CLUSTER_COLORS[c.id]} active={focus === c.id} />
              </g>
            );
          })}
        </Pitch>
      );
    }
    if (view === "compass") {
      return (
        <figure className="action-map-pitch pc-figure">
          <CompassPitch
            zones={zones}
            refZones={data?.zref ?? null}
            actions={actions}
            selected={zoneSel}
            onSelect={setZoneSel}
            filter={compassFilter}
            mode={compassMode}
            label="Bússola de passes por zona; o time ataca para a direita"
          />
          <figcaption>
            <span>Ataque →</span>
            <CompassModeToggle mode={compassMode} onChange={changeCompassMode} />
            <span>{zoneSel == null ? "clique numa zona para ver só os passes dali" : "clique de novo na zona para voltar"}</span>
          </figcaption>
          <CompassLegend />
        </figure>
      );
    }
    if (view === "shots") {
      const goals = shotItems.filter((it) => it.s[7] === "g").length;
      const xg = shotItems.reduce((sum, it) => sum + (it.s[5] ?? 0), 0);
      return (
        <div className="sm-stage">
          <GoalFace items={shotItems} hasXg={hasXg} selected={shotSel} onSelect={setShotSel} />
          <ShotPitch
            items={shotItems}
            hasXg={hasXg}
            selected={shotSel}
            onSelect={setShotSel}
            caption={`${shotItems.length} ${shotItems.length === 1 ? "finalização" : "finalizações"} · ${goals} ${goals === 1 ? "gol" : "gols"}${hasXg ? ` · xG ${fmt(xg, 1)}` : ""}`}
          />
          <ShotLegend hasXg={hasXg} />
        </div>
      );
    }
    if (view === "highlights") {
      return (
        <Pitch label="Passes em destaque" caption={`${top.length} passes em destaque · ${minutes.toLocaleString("pt-BR")} min`}>
          {top.map((it, i) => {
            const ok = isOk(it.a, known);
            const color = highlight === "danger" ? KEY : highlight === "value" ? "#31e981" : ok ? "#1be7ff" : FAIL;
            const dim = focus != null && focus !== i;
            return (
              <g key={i} opacity={dim ? 0.15 : 1}>
                <Arrow a={it.a} color={color} width={focus === i ? 0.5 : 0.36} />
                <Badge x={it.a[1]} y={it.a[2]} n={i + 1} color={color} active={focus === i} />
              </g>
            );
          })}
        </Pitch>
      );
    }
    if (view === "carries") {
      if (carryMode === "dribbles") {
        return (
          <Pitch label="Dribles" caption={`${valueDribbles.length} dribles no terço final · ${dribbles.length} no total`}>
            <rect className="am-zone" x={PITCH_W * (2 / 3)} y={0} width={PITCH_W / 3} height={PITCH_H} />
            {dribbles.map(({ a }, i) => {
              const hot = a[1] >= 66.7;
              const ok = isOk(a, known);
              const s = hot ? 0.9 + Math.min(1.6, (actionXt(a) ?? 0) * 18) : 0.7;
              return (
                <rect
                  key={i}
                  x={px(a[1]) - s}
                  y={py(a[2]) - s}
                  width={s * 2}
                  height={s * 2}
                  transform={`rotate(45 ${px(a[1])} ${py(a[2])})`}
                  fill={ok ? "#ff9f43" : "none"}
                  fillOpacity={hot ? 0.95 : 0.25}
                  stroke="#ff9f43"
                  strokeOpacity={hot ? 1 : 0.35}
                  strokeWidth={0.3}
                >
                  <title>
                    Drible{known ? (ok ? " certo" : " errado") : ""} · valor da zona {fmt((actionXt(a) ?? 0) * 100, 1)}
                  </title>
                </rect>
              );
            })}
          </Pitch>
        );
      }
      if (carryMode === "shot") {
        const goals = shotCarries.filter((it) => it.shot[7] === "g").length;
        return (
          <Pitch
            label="Conduções que terminaram em finalização"
            caption={`${shotCarries.length} conduções até o chute · ${goals} ${goals === 1 ? "gol" : "gols"}`}
          >
            {shotCarries.map((it, i) => {
              const goal = it.shot[7] === "g";
              const color = goal ? KEY : "#ffffff";
              const [sx, sy] = [px(it.shot[3]), py(it.shot[4])];
              return (
                <g key={i} opacity={focus != null && focus !== i ? 0.12 : 1}>
                  <Arrow a={it.a} color={CARRY} width={focus === i ? 0.5 : 0.36} />
                  <line x1={sx} y1={sy} x2={PITCH_W} y2={PITCH_H / 2} stroke={color} strokeWidth={0.18} strokeOpacity={goal ? 0.7 : 0.25} strokeDasharray="0.9 0.7" />
                  {it.drib ? (
                    <rect
                      x={px(it.drib[1]) - 0.8}
                      y={py(it.drib[2]) - 0.8}
                      width={1.6}
                      height={1.6}
                      transform={`rotate(45 ${px(it.drib[1])} ${py(it.drib[2])})`}
                      fill="#ff9f43"
                    />
                  ) : null}
                  <circle cx={sx} cy={sy} r={goal ? 1.1 : 0.8} fill={goal ? KEY : "none"} stroke={color} strokeWidth={0.28}>
                    <title>
                      {goal ? "Gol" : "Finalização"} aos {it.shot[1]}&apos;{it.drib ? " · com drible no caminho" : ""}
                    </title>
                  </circle>
                </g>
              );
            })}
          </Pitch>
        );
      }
      const list = carryMode === "value" ? topCarries : carryMode === "prog" ? progCarries : boxCarries;
      return (
        <Pitch label="Conduções" caption={`${list.length} conduções · ${carries.length} no total`}>
          {carryMode === "box" ? <rect className="am-zone" x={PITCH_W - 16.5} y={13.85} width={16.5} height={40.3} /> : null}
          {carries.map(({ a }, i) => (
            <Comet key={`b${i}`} a={a} color={CARRY} width={0.22} opacity={0.14} dashed />
          ))}
          {list.map((it, i) => {
            const dim = focus != null && focus !== i;
            return (
              <g key={i} opacity={dim ? 0.15 : 1}>
                <Arrow a={it.a} color={CARRY} width={focus === i ? 0.5 : 0.36} />
                {carryMode === "value" ? <Badge x={it.a[1]} y={it.a[2]} n={i + 1} color={CARRY} active={focus === i} /> : null}
              </g>
            );
          })}
        </Pitch>
      );
    }
    if (view === "defense" && defMode === "prog") {
      return (
        <Pitch label="Bolas recuperadas que viraram progressão" caption={`${wonBalls.length} recuperações viraram progressão · ${minutes.toLocaleString("pt-BR")} min`}>
          {wonBalls.map((it, i) => (
            <g key={i} opacity={focus != null && focus !== i ? 0.12 : 1}>
              {it.carry ? <Arrow a={it.carry} color={CARRY} width={0.32} title="Condução depois da recuperação" /> : null}
              {it.pass ? <Arrow a={it.pass} color="#1be7ff" width={0.32} title="Passe progressivo certo" /> : null}
              <DefMark a={it.win} known={known} />
            </g>
          ))}
        </Pitch>
      );
    }
    if (view === "defense") {
      const shown = defItems.filter((it) => defTypes.has(it.a[0]));
      return (
        <Pitch label="Ações defensivas por tipo" caption={`${shown.length} ações defensivas · ${minutes.toLocaleString("pt-BR")} min`}>
          {defHeight != null ? (
            <g className="am-height">
              <line x1={defHeight} x2={defHeight} y1={0} y2={PITCH_H} />
              <text x={defHeight + 0.8} y={3}>
                altura média {fmt(defHeight, 0)} m
              </text>
            </g>
          ) : null}
          {shown.map((it, i) => (
            <DefMark key={i} a={it.a} known={known} />
          ))}
        </Pitch>
      );
    }
    return (
      <Pitch label="Campo com as ações; o time ataca para a direita" caption={`${drawn.length.toLocaleString("pt-BR")} ações no campo · ${minutes.toLocaleString("pt-BR")} min`}>
        {drawn.map(({ a, group }, i) => {
          const [t, x, y, ex, ey, f] = a;
          const ok = isOk(a, known);
          const result = known ? (ok ? " certo" : " errado") : "";
          if (group === "passes" && ex != null && ey != null) {
            const key = Boolean(f & (ACTION_KEYPASS | ACTION_ASSIST));
            const color = key ? KEY : ok ? "#1be7ff" : FAIL;
            const title = `${isCornerKick(x, y) ? "Escanteio" : t === "c" ? "Cruzamento" : "Passe"}${result}${
              f & ACTION_ASSIST ? " · assistência" : f & ACTION_KEYPASS ? " · passe-chave" : ""
            }${f & ACTION_LONG ? " · bola longa" : ""}`;
            return key ? (
              <Arrow key={i} a={a} color={color} width={0.32} title={title} />
            ) : (
              <Comet key={i} a={a} color={color} width={dense ? 0.3 : 0.4} opacity={lineOpacity} failed={!ok} title={title} />
            );
          }
          if (group === "carries") return <Comet key={i} a={a} color={CARRY} width={dense ? 0.3 : 0.4} opacity={lineOpacity} dashed title="Condução" />;
          if (group === "dribbles") {
            const s = 1.1;
            return (
              <rect key={i} x={px(x) - s} y={py(y) - s} width={s * 2} height={s * 2} transform={`rotate(45 ${px(x)} ${py(y)})`} fill={ok ? "#ff9f43" : "none"} stroke="#ff9f43" strokeWidth={0.3}>
                <title>Drible{result}</title>
              </rect>
            );
          }
          if (group === "defensive") return <DefMark key={i} a={a} known={known} size={dense ? 0.8 : 1} />;
          return null;
        })}
      </Pitch>
    );
  }

  function renderSide() {
    if (view === "shots") {
      return shotData ? (
        <ShotSide
          ctx={shotData.c}
          hasXg={hasXg}
          items={shotItems}
          selected={shotSel}
          onSelect={setShotSel}
          gameMode={game !== "all"}
          gameLabel={shotGameLabel}
          famLabel={FAM_LABEL[shotData.c.fam ?? ""] ?? famLabel}
        />
      ) : null;
    }
    if (!hasScores && view !== "all" && view !== "defense") {
      return <p className="action-map-note">Leituras ainda não calculadas para esta temporada.</p>;
    }
    if (view === "patterns") {
      return (
        <>
          <p className="am-side-intro">
            Os 5 caminhos de passe que o atleta mais repete na temporada (agrupamento por origem e destino). Passe o mouse para isolar um.
          </p>
          {clusters.length === 0 ? <p className="action-map-note">Poucos passes para encontrar padrões (mínimo 40).</p> : null}
          {clusters.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`am-card${focus === c.id ? " is-focus" : ""}`}
              style={{ "--c": CLUSTER_COLORS[c.id] } as React.CSSProperties}
              onMouseEnter={() => setFocus(c.id)}
              onMouseLeave={() => setFocus(null)}
              onClick={() => setFocus(focus === c.id ? null : c.id)}
            >
              <span className="am-card-n">{c.id + 1}</span>
              <span className="am-card-body">
                <b>{c.kind}</b>
                <span>
                  {c.from} → {c.to}
                </span>
                <small>
                  {fmt(c.share, 0)}% dos passes · {c.n} · {fmt(c.m, 0)} m
                  {c.acc != null ? ` · acerto ${fmt(c.acc, 0)}%` : ""}
                  {c.xpv != null ? ` · valor ${fmt(c.xpv, 2)}` : ""}
                </small>
              </span>
            </button>
          ))}
        </>
      );
    }
    if (view === "compass") {
      return (
        <>
          <p className="am-side-intro">
            Um polar por zona com quatro setores (frente, direita, trás e esquerda do time): o tamanho é a parcela dos passes da zona
            para aquele lado e a cor compara com a média de {famLabel} da liga (arco tracejado) — laranja = acima, verde-claro =
            abaixo. Em &quot;Progressivos&quot; o polar conta só os passes progressivos.
          </p>
          <ZoneStatsTable columns={[{ name: playerName, zones, refZones: data?.zref ?? null }]} zone={zoneSel} famLabel={famLabel} />
        </>
      );
    }
    if (view === "highlights") {
      const intro: Record<Highlight, string> = {
        hard_ok: "Passes certos com menor chance de chegar, pelo xPass da posição.",
        hard_try: "Passes tentados com menor chance de chegar — certos em azul, errados em vermelho.",
        value: "Passes certos que levaram a bola às zonas mais valiosas (xPV).",
        danger: "Passes com maior chance de virar finalização (xKP).",
      };
      return (
        <>
          <p className="am-side-intro">{intro[highlight]}</p>
          {top.length === 0 ? <p className="action-map-note">Sem passes neste recorte.</p> : null}
          <ol className="am-list">
            {top.map((it, i) => {
              const ok = isOk(it.a, known);
              const metric =
                highlight === "hard_ok" || highlight === "hard_try"
                  ? `${fmt((passXp(it.a) ?? 0) * 100, 0)}% de chance`
                  : highlight === "value"
                    ? `valor ${fmt(passXpv(it.a) ?? 0, 2)}`
                    : `${fmt((passXkp(it.a) ?? 0) * 100, 0)}% de virar finalização`;
              return (
                <li key={i} className={focus === i ? "is-focus" : ""} onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(null)}>
                  <span className="am-list-n">{i + 1}</span>
                  <span className="am-list-body">
                    <b>
                      {metric}
                      {known && highlight === "hard_try" ? <em className={ok ? "is-ok" : "is-fail"}>{ok ? "certo" : "errado"}</em> : null}
                      {it.a[5] & ACTION_ASSIST ? <em className="is-key">assistência</em> : it.a[5] & ACTION_KEYPASS ? <em className="is-key">passe-chave</em> : null}
                    </b>
                    <small>
                      {shortGame(it.g)} · {it.a[0] === "c" ? "cruzamento" : "passe"} de {fmt(meters(it.a), 0)} m
                    </small>
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      );
    }
    if (view === "carries") {
      const shotStat = links && shotData ? (
        <SideStat
          label="Viraram finalização"
          value={`${fmt(links.cs_p90, 2)}/90`}
          sub={`${shotCarries.length} no recorte · ${shotCarries.filter((it) => it.drib).length} com drible certo no caminho`}
          ins={insLinks}
          metric="cs_p90"
        />
      ) : null;
      return (
        <>
          <div className="am-stats">
            {carryMode === "shot" ? shotStat : null}
            <SideStat
              label="Conduções progressivas"
              value={`${fmt(ins?.carry_prog_p90 ?? 0, 1)}/90`}
              sub={`${progCarries.length} no recorte · régua 15/10/5 m`}
              ins={ins}
              metric="carry_prog_p90"
            />
            {ins?.carry_prog_rec100 != null ? (
              <SideStat
                label="Progressivas por 100 recebidos"
                value={fmt(ins.carry_prog_rec100, 1)}
                sub={`o que faz quando a bola chega · ${fmt(ins.rec_p90 ?? 0, 1)} passes recebidos/90`}
                ins={ins}
                metric="carry_prog_rec100"
              />
            ) : null}
            <SideStat
              label="Distância média"
              value={ins?.carry_prog_m != null ? `${fmt(ins.carry_prog_m, 1)} m` : "—"}
              sub={progMeters != null && game !== "all" ? `${fmt(progMeters, 1)} m neste jogo` : "das progressivas (8+ na temporada)"}
              ins={ins}
              metric="carry_prog_m"
            />
            <SideStat
              label="Metros rumo ao gol"
              value={`${fmt(ins?.carry_prog_gain_p90 ?? 0, 0)} m/90`}
              sub="avanço somado nas progressivas"
              ins={ins}
              metric="carry_prog_gain_p90"
            />
            <SideStat
              label="Valor das conduções"
              value={`${fmt((ins?.carry_xt_p90 ?? 0) * 100, 1)}/90`}
              sub="ameaça (xT) ganha conduzindo, ×100"
              ins={ins}
              metric="carry_xt_p90"
            />
            {carryMode === "shot" ? null : shotStat}
            <SideStat label="Conduções para a área" value={`${fmt(ins?.carry_box_p90 ?? 0, 2)}/90`} sub={`${boxCarries.length} no recorte`} ins={ins} metric="carry_box_p90" />
            {ins?.drib_rec100 != null ? (
              <SideStat
                label="Dribles por 100 recebidos"
                value={fmt(ins.drib_rec100, 1)}
                sub={`${fmt(((ins.drib_n ?? 0) * 90) / Math.max(ins.min, 1), 1)} dribles/90 · todos os dribles`}
                ins={ins}
                metric="drib_rec100"
              />
            ) : null}
            <SideStat
              label="Dribles no terço final"
              value={`${fmt(ins?.drib_ft_p90 ?? 0, 2)}/90`}
              sub={known ? `${valueDribbles.filter((it) => isOk(it.a, known)).length}/${valueDribbles.length} certos no recorte` : `${valueDribbles.length} no recorte`}
              ins={ins}
              metric="drib_ft_p90"
            />
          </div>
          {carryMode === "value" ? (
            <ol className="am-list">
              {topCarries.map((it, i) => (
                <li key={i} className={focus === i ? "is-focus" : ""} onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(null)}>
                  <span className="am-list-n">{i + 1}</span>
                  <span className="am-list-body">
                    <b>+{fmt((actionXt(it.a) ?? 0) * 100, 1)} de ameaça</b>
                    <small>
                      {shortGame(it.g)} · {fmt(meters(it.a), 0)} m{inBox(it.a[3] as number, it.a[4] as number) ? " · até a área" : ""}
                    </small>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="am-side-intro">
              {carryMode === "shot"
                ? "Conduções que acabam no ponto do chute do próprio atleta, no mesmo jogo. Círculo = finalização (amarelo = gol); losango laranja = drible certo no caminho. Sem pênalti e falta direta."
                : carryMode === "prog"
                ? "Conduções que avançam 15 m no próprio campo, 10 m cruzando o meio ou 5 m no campo de ataque."
                : carryMode === "box"
                ? "Conduções que começam fora e terminam dentro da área adversária."
                : "Dribles no terço final em destaque (maior = zona mais perigosa); preenchido = certo."}
            </p>
          )}
        </>
      );
    }
    if (view === "defense") {
      return (
        <>
          <div className="am-stats">
            <SideStat label="Ações defensivas" value={`${fmt(per90(defItems.length), 1)}/90`} sub={`${defItems.length} no recorte`} ins={ins} metric="def_p90" />
            {links ? (
              <SideStat
                label="Viraram progressão"
                value={`${fmt(links.rp_p90, 2)}/90`}
                sub={`${wonBalls.length} no recorte · ${wonBalls.filter((it) => it.bits & 2).length} com passe · ${wonBalls.filter((it) => it.bits & 1).length} conduzindo`}
                ins={insLinks}
                metric="rp_p90"
              />
            ) : null}
            {defHeight != null ? (
              <SideStat
                label="Altura média"
                value={`${fmt(defHeight, 0)} m`}
                sub={`do próprio gol · tipos marcados`}
                ins={ins} metric="def_height"
              />
            ) : null}
          </div>
          {defMode === "prog" ? (
            <p className="am-side-intro">
              Desarmes, interceptações e recuperações em que o próprio atleta seguiu com uma condução progressiva (roxo) ou um passe
              progressivo certo (azul), a partir do mesmo ponto e no mesmo jogo.
            </p>
          ) : (
          <>
          <div className="am-def-list">
            {DEF_ORDER.map((t) => {
              const c = defCount[t];
              const on = defTypes.has(t);
              return (
                <button key={t} type="button" className={`am-def-row${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => setDefTypes(toggle(defTypes, t))}>
                  <DefLegendIcon type={t} />
                  <span className="am-def-name">
                    <b>{DEFENSIVE_LABELS[t]}</b>
                    <small>{DEF_HINT[t]}</small>
                  </span>
                  <span className="am-def-n">
                    {c?.n ?? 0}
                    {known && t === "tk" && c ? <small> {c.ok} certos</small> : <small> {fmt(per90(c?.n ?? 0), 1)}/90</small>}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="am-side-intro">Clique nos tipos para mostrar ou esconder. Altura e percentis contra {famLabel} da liga.</p>
          </>
          )}
        </>
      );
    }
    return (
      <div className="am-stats">
        <SideStat label="Passes" value={`${summary.passes}`} sub={`${fmt(per90(summary.passes))}/90${summary.passPct != null ? ` · acerto ${fmt(summary.passPct, 0)}%` : ""}`} />
        <SideStat label="Progressivos" value={`${summary.prog}`} sub={`${fmt(per90(summary.prog))}/90`} />
        <SideStat label="Ao terço final" value={`${summary.final3}`} sub={`${fmt(per90(summary.final3))}/90`} />
        <SideStat label="Passes-chave" value={`${summary.key}`} sub={`${summary.long} bolas longas`} />
      </div>
    );
  }

  const subChips =
    view === "compass" && zoneSel != null
      ? COMPASS_FILTERS.filter((f) => known || !f.needsOutcome).map((f) => ({
          id: f.id,
          label: f.label,
          on: compassFilter === f.id,
          set: () => setCompassFilter(f.id),
        }))
      : view === "shots"
      ? SHOT_FILTERS.map((f) => ({ id: f.id, label: f.label, on: shotFilter === f.id, set: () => setShotFilter(f.id) }))
      : view === "highlights"
      ? HIGHLIGHTS.filter((h) => known || !h.needsOutcome).map((h) => ({ id: h.id, label: h.label, on: highlight === h.id, set: () => setHighlight(h.id) }))
      : view === "carries"
        ? CARRY_MODES.filter((m) => m.id !== "shot" || (links && shotData)).map((m) => ({ id: m.id, label: m.label, on: carryMode === m.id, set: () => setCarryMode(m.id) }))
        : view === "defense" && links
          ? DEF_MODES.map((m) => ({ id: m.id, label: m.label, on: defMode === m.id, set: () => setDefMode(m.id) }))
        : view === "all" && layers.has("passes")
          ? (known ? PASS_FILTERS : PASS_FILTERS.filter((f) => f.id !== "ok" && f.id !== "fail")).map((f) => ({
              id: f.id,
              label: f.label,
              on: passFilter === f.id,
              set: () => setPassFilter(f.id),
            }))
          : [];

  return (
    <StatWindow title={`Mapa de ações · ${playerName}`} onClose={onClose}>
      <div className="action-map">
        {status === "loading" ? <p className="action-map-note">Carregando ações…</p> : null}
        {status === "empty" ? <p className="action-map-note">Sem coordenadas de ações para este atleta nesta temporada.</p> : null}
        {status === "ok" && data ? (
          <>
            <div className="am-layout">
              <aside className="am-rail" aria-label="Tipo de ação e leitura">
                <label className="am-game">
                  <span>Jogo</span>
                  <select value={game} onChange={(event) => setGame(event.target.value)}>
                    <option value="all">Temporada inteira ({data.games.length} jogos)</option>
                    {data.games.map((g) => (
                      <option key={g.e} value={String(g.e)}>
                        {gameLabel(g)}
                      </option>
                    ))}
                  </select>
                </label>
                <nav className="am-nav" role="tablist" aria-label="Tipo de ação">
                  {VIEWS.filter((v) => v.id !== "shots" || (shotData?.s.length ?? 0) > 0).map((v) => {
                    const active = view === v.id;
                    return (
                      <div key={v.id} className={`am-nav-item${active ? " is-active" : ""}`}>
                        <button type="button" role="tab" aria-selected={active} onClick={() => setView(v.id)}>
                          <i className={`fa-solid ${v.icon}`} aria-hidden="true" />
                          <span>{v.label}</span>
                        </button>
                        {active && v.id === "all" ? (
                          <div className="am-sub" role="group" aria-label="Camadas">
                            {LAYERS.map((layer) => (
                              <button
                                key={layer.id}
                                type="button"
                                className={`am-sub-opt is-check${layers.has(layer.id) ? " is-on" : ""}`}
                                style={{ "--chip": layer.color } as React.CSSProperties}
                                aria-pressed={layers.has(layer.id)}
                                onClick={() => setLayers(toggle(layers, layer.id))}
                              >
                                <span className="am-sub-dot" aria-hidden="true" />
                                {layer.label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        {active && subChips.length ? (
                          <div className="am-sub" role="group" aria-label="Recorte">
                            {subChips.map((c) => (
                              <button key={c.id} type="button" className={`am-sub-opt${c.on ? " is-on" : ""}`} aria-pressed={c.on} onClick={c.set}>
                                {c.label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </nav>
                <div className="am-readout">{renderSide()}</div>
              </aside>
              <div className="am-stage">{renderPitch()}</div>
            </div>
            <p className="action-map-note">
              Coordenadas do SofaScore. Chance de chegar = xPass da posição; valor = xPV (destino do passe certo); perigo = xKP
              (chance de virar finalização); ameaça das conduções = xT ganho (grade Markov europeia). Percentis contra {famLabel} da
              liga com 450+ min. Finalizações: mapa de chutes do SofaScore (xG e xGOT dele); placar refeito chute a chute para o 0 a 0 e os
              gols decisivos.
              {known ? "" : " Certo/errado indisponível em parte desta coleta — os números contam as ações tentadas."}
            </p>
          </>
        ) : null}
      </div>
    </StatWindow>
  );
}
