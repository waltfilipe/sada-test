"use client";

import type { ShotContext, ShotMetric, ShotResult, ShotTuple } from "@/lib/actionMap";

/**
 * Aba "Finalizações" do mapa de ações: meio-campo de ataque em pé (gol no alto), um círculo por
 * chute (área ∝ xG, cor = resultado), boca do gol com onde a bola foi e os números da temporada
 * (xG em 0 a 0, gols decisivos — scripts/build_shot_maps.py).
 */

export type ShotFilter = "all" | "goals" | "ot" | "head" | "setpiece";

export const SHOT_FILTERS: { id: ShotFilter; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "goals", label: "Gols" },
  { id: "ot", label: "No gol" },
  { id: "head", label: "De cabeça" },
  { id: "setpiece", label: "Bola parada" },
];

const SET_PIECES = new Set(["k", "sp", "fk", "ti", "pen"]);

export const RESULT_LABEL: Record<ShotResult, string> = {
  g: "Gol",
  s: "Defendido",
  m: "Para fora",
  b: "Bloqueado",
  p: "Na trave",
  l: "Tirado em cima da linha",
};
const RESULT_COLOR: Record<ShotResult, string> = {
  g: "#31e981",
  s: "#1be7ff",
  p: "#ff9f43",
  m: "#a3b1c2",
  b: "#a3b1c2",
  l: "#a3b1c2",
};
const SITUATION_LABEL: Record<string, string> = {
  a: "com assistência",
  r: "sem assistência",
  k: "escanteio",
  f: "contra-ataque",
  sp: "bola parada",
  fk: "falta direta",
  ti: "lateral",
  pen: "pênalti",
};
const BODY_LABEL: Record<string, string> = { R: "pé direito", L: "pé esquerdo", H: "cabeça", O: "outro" };

export type ShotItem = { s: ShotTuple; key: string };

export function shotMatches(s: ShotTuple, filter: ShotFilter): boolean {
  if (filter === "goals") return s[7] === "g";
  if (filter === "ot") return s[7] === "g" || s[7] === "s";
  if (filter === "head") return s[9] === "H";
  if (filter === "setpiece") return SET_PIECES.has(s[8]);
  return true;
}

/** Distância ao centro do gol, em metros (campo 105 × 68). */
export function shotDistance(s: ShotTuple): number {
  const dx = (100 - s[3]) * 1.05;
  const dy = (s[4] - 50) * 0.68;
  return Math.sqrt(dx * dx + dy * dy);
}

const fmt = (v: number, d = 1) => v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const minuteLabel = (s: ShotTuple) => `${s[1]}'${s[2] ? `+${s[2]}` : ""}`;

export function shotTitle(s: ShotTuple, hasXg: boolean): string {
  const parts = [
    `${RESULT_LABEL[s[7]]} · ${minuteLabel(s)}`,
    `${BODY_LABEL[s[9]] ?? "outro"}, ${SITUATION_LABEL[s[8]] ?? "jogada"}`,
    `${fmt(shotDistance(s), 0)} m do gol`,
  ];
  if (hasXg && s[5] != null) parts.push(`xG ${fmt(s[5], 2)}${s[6] != null ? ` · xGOT ${fmt(s[6], 2)}` : ""}`);
  return parts.join("\n");
}

// ── campo em pé: largura 68 m, profundidade até 42 m do gol ──
const W = 68;
const DEPTH = 42;
const sx = (y: number) => ((100 - y) * W) / 100; // esquerda de quem ataca à esquerda
const sy = (x: number) => Math.min(DEPTH - 0.8, ((100 - x) * 105) / 100);
const radius = (s: ShotTuple, hasXg: boolean) => (hasXg && s[5] != null ? 0.6 + 2.5 * Math.sqrt(s[5]) : 1);

function ShotMark({ s, hasXg, active, dim, onClick }: { s: ShotTuple; hasXg: boolean; active: boolean; dim: boolean; onClick: () => void }) {
  const res = s[7];
  const color = RESULT_COLOR[res];
  const r = radius(s, hasXg);
  const hollow = res === "m";
  const muted = res === "b" || res === "l";
  return (
    <g className={`sm-shot${active ? " is-active" : ""}`} opacity={dim ? 0.18 : 1} onClick={onClick}>
      <circle
        cx={sx(s[4])}
        cy={sy(s[3])}
        r={r}
        fill={hollow ? "rgba(163,177,194,0.08)" : color}
        fillOpacity={muted ? 0.35 : res === "g" ? 0.95 : 0.6}
        stroke={res === "g" ? "#ffffff" : color}
        strokeWidth={res === "g" ? 0.3 : 0.22}
        strokeDasharray={muted ? "0.5 0.4" : undefined}
      />
      {s[9] === "H" ? <circle cx={sx(s[4])} cy={sy(s[3])} r={Math.min(0.45, r * 0.35)} fill="#06101c" /> : null}
      <title>{shotTitle(s, hasXg)}</title>
    </g>
  );
}

export function ShotPitch({
  items,
  hasXg,
  selected,
  onSelect,
  caption,
}: {
  items: ShotItem[];
  hasXg: boolean;
  selected: string | null;
  onSelect: (key: string | null) => void;
  caption: string;
}) {
  const sel = items.find((it) => it.key === selected)?.s ?? null;
  // menores por cima: chance grande não esconde as pequenas
  const ordered = [...items].sort((a, b) => (b.s[5] ?? 0) - (a.s[5] ?? 0));
  return (
    <figure className="action-map-pitch sm-figure">
      <svg viewBox={`-2 -3.2 ${W + 4} ${DEPTH + 4.2}`} role="img" aria-label="Finalizações; o gol atacado fica no alto">
        <defs>
          <linearGradient id="sm-turf" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#0d2a24" />
            <stop offset="1" stopColor="#0a211d" />
          </linearGradient>
        </defs>
        <rect x={0} y={0} width={W} height={DEPTH} fill="url(#sm-turf)" onClick={() => onSelect(null)} />
        {Array.from({ length: 7 }, (_, i) =>
          i % 2 ? <rect key={i} x={0} y={i * 6} width={W} height={6} className="am-stripe" pointerEvents="none" /> : null,
        )}
        <g className="action-map-lines" pointerEvents="none">
          <line x1={0} y1={0} x2={W} y2={0} />
          <line x1={0} y1={0} x2={0} y2={DEPTH} />
          <line x1={W} y1={0} x2={W} y2={DEPTH} />
          <rect x={(W - 40.3) / 2} y={0} width={40.3} height={16.5} />
          <rect x={(W - 18.32) / 2} y={0} width={18.32} height={5.5} />
          <rect x={(W - 7.32) / 2} y={-1.8} width={7.32} height={1.8} />
          <path d={`M${W / 2 - 7.31},16.5 A9.15,9.15 0 0 0 ${W / 2 + 7.31},16.5`} />
        </g>
        <circle cx={W / 2} cy={11} r={0.3} className="sm-spot" pointerEvents="none" />
        {sel ? (
          <line
            className="sm-ray"
            x1={sx(sel[4])}
            y1={sy(sel[3])}
            x2={W / 2 - (sel[10] != null ? (sel[10] - 50) * 0.732 : 0)}
            y2={0}
            stroke={RESULT_COLOR[sel[7]]}
          />
        ) : null}
        {ordered.map((it) => (
          <ShotMark
            key={it.key}
            s={it.s}
            hasXg={hasXg}
            active={it.key === selected}
            dim={selected != null && it.key !== selected}
            onClick={() => onSelect(it.key === selected ? null : it.key)}
          />
        ))}
      </svg>
      <figcaption>
        <span>Gol atacado ↑</span>
        <span>{caption}</span>
      </figcaption>
    </figure>
  );
}

// ── boca do gol (vista de quem chuta), em metros: traves y≈45/55 = 7,32 m, travessão z≈38 = 2,44 m ──
const GOAL_HALF = 3.66;
const gx = (y: number) => -(y - 50) * 0.732; // y > 50 = canto esquerdo → esquerda da figura
const gz = (z: number) => (z / 38) * 2.44;

export function GoalFace({
  items,
  hasXg,
  selected,
  onSelect,
}: {
  items: ShotItem[];
  hasXg: boolean;
  selected: string | null;
  onSelect: (key: string | null) => void;
}) {
  const shown = items.filter(
    (it) =>
      (it.s[7] === "g" || it.s[7] === "s" || it.s[7] === "p" || it.s[7] === "m") &&
      it.s[10] != null &&
      it.s[11] != null &&
      Math.abs(gx(it.s[10] as number)) <= 6.4 &&
      gz(it.s[11] as number) <= 3.7,
  );
  const onGoal = items.filter((it) => it.s[7] === "g" || it.s[7] === "s").length;
  return (
    <figure className="sm-goal">
      <svg viewBox="-6.8 -0.6 13.6 4.6" role="img" aria-label="Onde a bola foi no gol, vista de quem chuta">
        <rect x={-6.8} y={3.2} width={13.6} height={0.8} className="sm-goal-grass" />
        <g className="sm-goal-net">
          {Array.from({ length: 15 }, (_, i) => (
            <line key={`v${i}`} x1={-GOAL_HALF + (i * 7.32) / 14} y1={3.2 - 2.44} x2={-GOAL_HALF + (i * 7.32) / 14} y2={3.2} />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <line key={`h${i}`} x1={-GOAL_HALF} y1={3.2 - (i * 2.44) / 5} x2={GOAL_HALF} y2={3.2 - (i * 2.44) / 5} />
          ))}
        </g>
        <path className="sm-goal-frame" d={`M${-GOAL_HALF},3.2 V${3.2 - 2.44} H${GOAL_HALF} V3.2`} />
        {shown.map((it) => {
          const s = it.s;
          const res = s[7];
          const r = hasXg && s[6] != null && s[6] > 0 ? 0.09 + 0.22 * Math.sqrt(s[6]) : 0.13;
          const active = it.key === selected;
          return (
            <circle
              key={it.key}
              className={`sm-shot${active ? " is-active" : ""}`}
              cx={gx(s[10] as number)}
              cy={3.2 - gz(s[11] as number)}
              r={r}
              fill={res === "m" ? "none" : RESULT_COLOR[res]}
              fillOpacity={res === "g" ? 0.95 : 0.65}
              stroke={res === "g" ? "#ffffff" : RESULT_COLOR[res]}
              strokeWidth={0.04}
              opacity={selected != null && !active ? 0.2 : 1}
              onClick={() => onSelect(active ? null : it.key)}
            >
              <title>{shotTitle(s, hasXg)}</title>
            </circle>
          );
        })}
      </svg>
      <figcaption>
        <span>Onde a bola foi · vista de quem chuta</span>
        <span>{onGoal} no gol{hasXg ? " · tamanho = xGOT" : ""}</span>
      </figcaption>
    </figure>
  );
}

export function ShotLegend({ hasXg }: { hasXg: boolean }) {
  const rows: [ShotResult, string][] = [
    ["g", "Gol"],
    ["s", "Defendido"],
    ["p", "Na trave"],
    ["m", "Para fora"],
    ["b", "Bloqueado"],
  ];
  return (
    <div className="sm-legend">
      {rows.map(([res, label]) => (
        <span key={res}>
          <svg viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true">
            <circle
              r={0.95}
              fill={res === "m" ? "none" : RESULT_COLOR[res]}
              fillOpacity={res === "b" ? 0.35 : 0.8}
              stroke={res === "g" ? "#fff" : RESULT_COLOR[res]}
              strokeWidth={0.22}
              strokeDasharray={res === "b" ? "0.5 0.4" : undefined}
            />
          </svg>
          {label}
        </span>
      ))}
      <span>
        <svg viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true">
          <circle r={0.95} fill="#a3b1c2" fillOpacity={0.5} />
          <circle r={0.38} fill="#06101c" />
        </svg>
        De cabeça
      </span>
      {hasXg ? <span className="sm-legend-note">tamanho = xG</span> : null}
    </div>
  );
}

// ── coluna de números ──

function ShotStat({
  label,
  value,
  sub,
  ctx,
  metric,
  famLabel,
}: {
  label: string;
  value: string;
  sub?: string;
  ctx: ShotContext;
  metric?: ShotMetric;
  famLabel: string;
}) {
  const pct = metric ? ctx.pct?.[metric] : undefined;
  const tone = pct == null ? "" : pct >= 65 ? " is-up" : pct <= 35 ? " is-down" : "";
  return (
    <div className={`am-stat${tone}`}>
      <div className="am-stat-head">
        <span className="am-stat-label">{label}</span>
        <span className="am-stat-value">{value}</span>
      </div>
      {pct != null ? (
        <div className="am-stat-bar" title={`Percentil ${pct} entre ${famLabel} da liga com 450+ min (${ctx.ref} atletas)`}>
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

export function ShotSide({
  ctx,
  hasXg,
  items,
  selected,
  onSelect,
  gameMode,
  gameLabel,
  famLabel,
}: {
  ctx: ShotContext;
  hasXg: boolean;
  items: ShotItem[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  gameMode: boolean;
  gameLabel: (eventId: number) => string;
  famLabel: string;
}) {
  const per90 = (v: number) => (ctx.min > 0 ? (v * 90) / ctx.min : 0);
  const sel = items.find((it) => it.key === selected)?.s ?? null;
  const npg = ctx.g - ctx.gp;
  const gxg = ctx.npxg != null ? npg - ctx.npxg : null;
  const list = gameMode ? items : [...items].sort((a, b) => (b.s[5] ?? 0) - (a.s[5] ?? 0)).slice(0, 8);
  return (
    <>
      {sel ? (
        <div className="sm-detail" style={{ "--c": RESULT_COLOR[sel[7]] } as React.CSSProperties}>
          <b>
            {RESULT_LABEL[sel[7]]} · {minuteLabel(sel)}
          </b>
          <span>
            {BODY_LABEL[sel[9]] ?? "outro"} · {SITUATION_LABEL[sel[8]] ?? "jogada"} · {fmt(shotDistance(sel), 0)} m do gol
          </span>
          {hasXg && sel[5] != null ? (
            <span>
              xG {fmt(sel[5], 2)}
              {sel[6] != null ? ` · xGOT ${fmt(sel[6], 2)}` : ""}
            </span>
          ) : null}
          <small>{gameLabel(sel[0])}</small>
        </div>
      ) : null}
      <div className="am-stats">
        <ShotStat
          label="Finalizações"
          value={`${fmt(per90(ctx.n), 2)}/90`}
          sub={`${ctx.n} na temporada · ${ctx.ot} no gol${ctx.n ? ` (${fmt((ctx.ot / ctx.n) * 100, 0)}%)` : ""}`}
          ctx={ctx}
          metric="shots_p90"
          famLabel={famLabel}
        />
        {hasXg && ctx.xg != null ? (
          <>
            <ShotStat
              label="xG"
              value={`${fmt(per90(ctx.xg), 2)}/90`}
              sub={`${fmt(ctx.xg, 1)} na temporada · ${ctx.n ? fmt(ctx.xg / ctx.n, 2) : "—"} por chute`}
              ctx={ctx}
              metric="xg_p90"
              famLabel={famLabel}
            />
            <ShotStat
              label="Qualidade da chance"
              value={ctx.n ? `${fmt(ctx.xg / ctx.n, 2)} xG/chute` : "—"}
              sub="o quanto as finalizações são boas chances (10+ chutes)"
              ctx={ctx}
              metric="xg_shot"
              famLabel={famLabel}
            />
            {gxg != null ? (
              <ShotStat
                label="Gols − xG (sem pênaltis)"
                value={`${gxg >= 0 ? "+" : ""}${fmt(gxg, 1)}`}
                sub={`${npg} gols · xG ${fmt(ctx.npxg ?? 0, 1)}${ctx.gp ? ` · +${ctx.gp} de pênalti` : ""}`}
                ctx={ctx}
                metric="gxg"
                famLabel={famLabel}
              />
            ) : null}
            {ctx.xg00 != null ? (
              <ShotStat
                label="xG com o jogo 0 a 0"
                value={ctx.min00 >= 90 ? `${fmt((ctx.xg00 * 90) / ctx.min00, 2)}/90` : "—"}
                sub={`${fmt(ctx.xg00, 1)} xG em ${ctx.min00.toLocaleString("pt-BR")} min de 0 a 0 · ${ctx.n00} chutes`}
                ctx={ctx}
                metric="xg00_p90"
                famLabel={famLabel}
              />
            ) : null}
          </>
        ) : (
          <p className="action-map-note">O SofaScore não tem xG nesta temporada.</p>
        )}
        <ShotStat
          label="Gols decisivos"
          value={ctx.g ? `${ctx.dec} de ${ctx.g}` : "—"}
          sub={`${ctx.deq} empataram · ${ctx.dfr} puseram o time à frente`}
          ctx={ctx}
          metric="dec_p90"
          famLabel={famLabel}
        />
        <ShotStat
          label="Gols que valeram pontos"
          value={`${ctx.gw + ctx.gd}`}
          sub={`${ctx.gw} da vitória · ${ctx.gd} do empate · +${ctx.pts} pontos`}
          ctx={ctx}
          metric="pts"
          famLabel={famLabel}
        />
      </div>
      {list.length ? (
        <>
          <p className="am-side-intro">{gameMode ? "Finalizações do jogo — clique para destacar." : "Maiores chances da temporada (xG)."}</p>
          <ol className="am-list">
            {list.map((it, i) => (
              <li
                key={it.key}
                className={it.key === selected ? "is-focus" : ""}
                onClick={() => onSelect(it.key === selected ? null : it.key)}
                style={{ cursor: "pointer" }}
              >
                <span className="am-list-n">{gameMode ? minuteLabel(it.s) : i + 1}</span>
                <span className="am-list-body">
                  <b>
                    {RESULT_LABEL[it.s[7]]}
                    {hasXg && it.s[5] != null ? <em className={it.s[7] === "g" ? "is-ok" : "is-key"}>xG {fmt(it.s[5], 2)}</em> : null}
                  </b>
                  <small>
                    {gameMode ? "" : `${gameLabel(it.s[0])} · ${minuteLabel(it.s)} · `}
                    {BODY_LABEL[it.s[9]] ?? "outro"} · {SITUATION_LABEL[it.s[8]] ?? "jogada"}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <p className="am-side-intro">
        Decisivo = empatou ou pôs o time à frente. "Valeram pontos" = o gol da vitória (o que o adversário não alcançou, +2) ou o
        que fixou o empate (+1). Percentis contra {famLabel} da liga.
      </p>
    </>
  );
}
