"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ACTION_ASSIST,
  ACTION_KEYPASS,
  ACTION_LONG,
  ACTION_OK,
  actionGroup,
  DEFENSIVE_LABELS,
  entersFinalThird,
  isCornerKick,
  isProgressive,
  type ActionGroup,
  type ActionMapFile,
  type ActionTuple,
} from "@/lib/actionMap";
import { StatWindow } from "./ScoutStatsSections";

type Props = {
  league: string;
  season: string;
  ssId: string | null;
  athleteId: string | null;
  playerName: string;
  onClose: () => void;
};

type PassFilter = "all" | "ok" | "fail" | "prog" | "final3" | "key";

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

const FAIL = "#fe4a49";
const KEY = "#fed766";
const PITCH_W = 105;
const PITCH_H = 68;
const px = (x: number) => (x * PITCH_W) / 100;
// y do SofaScore: 0 = direita do time → com o ataque para a direita, a esquerda fica no alto
const py = (y: number) => ((100 - y) * PITCH_H) / 100;

function fmt(value: number, digits = 1): string {
  return value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Sem resultado na coleta (v1), toda ação conta como tentada — nada é "errado". */
function isOk(a: ActionTuple, known: boolean): boolean {
  return !known || Boolean(a[5] & ACTION_OK);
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

function gameLabel(g: ActionMapFile["games"][number]): string {
  const where = g.v === "h" ? "(c)" : "(f)";
  const rd = g.rd ? `R${g.rd} · ` : "";
  return `${rd}${g.opp ?? "?"} ${where}${g.sc ? ` ${g.sc}` : ""}`;
}

export function ActionMapModal({ league, season, ssId, athleteId, playerName, onClose }: Props) {
  const [data, setData] = useState<ActionMapFile | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "empty">("loading");
  const [layers, setLayers] = useState<Set<ActionGroup>>(() => new Set<ActionGroup>(["passes"]));
  const [passFilter, setPassFilter] = useState<PassFilter>("all");
  const [game, setGame] = useState<string>("all");

  useEffect(() => {
    const qs = new URLSearchParams({ league, season });
    if (ssId) qs.set("ss", ssId);
    if (athleteId) qs.set("athlete_id", athleteId);
    let cancelled = false;
    fetch(`/api/action-map?${qs}`)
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

  const games = useMemo(
    () => (data?.games ?? []).filter((g) => game === "all" || String(g.e) === game),
    [data, game],
  );

  const actions = useMemo(() => games.flatMap((g) => g.a), [games]);
  const minutes = useMemo(() => games.reduce((sum, g) => sum + (g.min ?? 0), 0), [games]);
  // certo/errado só quando todos os jogos do recorte vêm da coleta com resultado
  const known = useMemo(() => games.length > 0 && games.every((g) => !g.no_outcome), [games]);

  const summary = useMemo(() => {
    const passes = actions.filter((a) => actionGroup(a[0]) === "passes");
    const okPasses = passes.filter((a) => isOk(a, known));
    const openPlay = okPasses.filter((a) => !isCornerKick(a[1], a[2]));
    const carries = actions.filter((a) => a[0] === "bc");
    const def = actions.filter((a) => actionGroup(a[0]) === "defensive");
    const dribbles = actions.filter((a) => a[0] === "dr");
    const defByType: Record<string, number> = {};
    for (const a of def) defByType[a[0]] = (defByType[a[0]] ?? 0) + 1;
    return {
      passes: passes.length,
      passPct: known && passes.length ? (okPasses.length / passes.length) * 100 : null,
      prog: openPlay.filter((a) => isProgressive(a[1], a[3])).length,
      final3: openPlay.filter((a) => entersFinalThird(a[1], a[3])).length,
      key: passes.filter((a) => a[5] & (ACTION_KEYPASS | ACTION_ASSIST)).length,
      long: passes.filter((a) => a[5] & ACTION_LONG).length,
      corners: passes.filter((a) => isCornerKick(a[1], a[2])).length,
      carries: carries.length,
      progCarries: carries.filter((a) => isProgressive(a[1], a[3])).length,
      def: def.length,
      defByType,
      dribbles: dribbles.length,
      dribblesOk: dribbles.filter((a) => isOk(a, known)).length,
    };
  }, [actions, known]);

  const passFilters = known ? PASS_FILTERS : PASS_FILTERS.filter((item) => item.id !== "ok" && item.id !== "fail");
  useEffect(() => {
    if (!known && (passFilter === "ok" || passFilter === "fail")) setPassFilter("all");
  }, [known, passFilter]);

  const per90 = (n: number) => (minutes > 0 ? (n * 90) / minutes : 0);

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

  // muitas setas na temporada inteira → traço mais fino e transparente
  const dense = drawn.length > 250;
  const lineOpacity = drawn.length > 900 ? 0.32 : dense ? 0.5 : 0.85;

  const toggleLayer = (id: ActionGroup) => {
    setLayers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else next.add(id);
      return next;
    });
  };

  return (
    <StatWindow title={`Mapa de ações · ${playerName}`} onClose={onClose}>
      <div className="action-map">
        {status === "loading" ? <p className="action-map-note">Carregando ações…</p> : null}
        {status === "empty" ? (
          <p className="action-map-note">Sem coordenadas de ações para este atleta nesta temporada.</p>
        ) : null}
        {status === "ok" && data ? (
          <>
            <div className="action-map-controls">
              <div className="action-map-chips" role="group" aria-label="Camadas">
                {LAYERS.map((layer) => (
                  <button
                    key={layer.id}
                    type="button"
                    className={`action-map-chip${layers.has(layer.id) ? " is-on" : ""}`}
                    style={{ "--chip": layer.color } as React.CSSProperties}
                    aria-pressed={layers.has(layer.id)}
                    onClick={() => toggleLayer(layer.id)}
                  >
                    <span className="action-map-chip-dot" aria-hidden="true" />
                    {layer.label}
                  </button>
                ))}
              </div>
              <label className="action-map-select">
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
            </div>

            {layers.has("passes") ? (
              <div className="action-map-chips action-map-filters" role="group" aria-label="Filtro de passes">
                {passFilters.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`action-map-filter${passFilter === item.id ? " is-on" : ""}`}
                    aria-pressed={passFilter === item.id}
                    onClick={() => setPassFilter(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="action-map-body">
              <figure className="action-map-pitch">
                <svg viewBox={`-2 -2 ${PITCH_W + 4} ${PITCH_H + 4}`} role="img" aria-label="Campo com as ações; o time ataca para a direita">
                  <defs>
                    {[
                      ["ok", "#1be7ff"],
                      ["fail", FAIL],
                      ["key", KEY],
                      ["carry", "#8980f5"],
                    ].map(([id, color]) => (
                      <marker
                        key={id}
                        id={`am-arrow-${id}`}
                        viewBox="0 0 6 6"
                        refX="5"
                        refY="3"
                        markerWidth="4"
                        markerHeight="4"
                        orient="auto-start-reverse"
                      >
                        <path d="M0,0 L6,3 L0,6 z" fill={color} />
                      </marker>
                    ))}
                  </defs>
                  <g className="action-map-lines">
                    <rect x="0" y="0" width={PITCH_W} height={PITCH_H} />
                    <line x1={PITCH_W / 2} y1="0" x2={PITCH_W / 2} y2={PITCH_H} />
                    <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r="9.15" />
                    <rect x="0" y="13.85" width="16.5" height="40.3" />
                    <rect x={PITCH_W - 16.5} y="13.85" width="16.5" height="40.3" />
                    <rect x="0" y="24.85" width="5.5" height="18.3" />
                    <rect x={PITCH_W - 5.5} y="24.85" width="5.5" height="18.3" />
                    <line className="action-map-third" x1={PITCH_W * (2 / 3)} y1="0" x2={PITCH_W * (2 / 3)} y2={PITCH_H} />
                  </g>
                  {drawn.map(({ a, group }, i) => {
                    const [t, x, y, ex, ey, f] = a;
                    const ok = isOk(a, known);
                    const result = known ? (ok ? " certo" : " errado") : "";
                    if (group === "passes" && ex != null && ey != null) {
                      const key = Boolean(f & (ACTION_KEYPASS | ACTION_ASSIST));
                      const kind = key ? "key" : ok ? "ok" : "fail";
                      const color = key ? KEY : ok ? "#1be7ff" : FAIL;
                      return (
                        <line
                          key={i}
                          x1={px(x)}
                          y1={py(y)}
                          x2={px(ex)}
                          y2={py(ey)}
                          stroke={color}
                          strokeWidth={dense ? 0.28 : 0.4}
                          strokeOpacity={key ? 1 : lineOpacity}
                          markerEnd={`url(#am-arrow-${kind})`}
                        >
                          <title>
                            {isCornerKick(x, y) ? "Escanteio" : t === "c" ? "Cruzamento" : "Passe"}
                            {result}
                            {f & ACTION_ASSIST ? " · assistência" : f & ACTION_KEYPASS ? " · passe-chave" : ""}
                            {f & ACTION_LONG ? " · bola longa" : ""}
                          </title>
                        </line>
                      );
                    }
                    if (group === "carries" && ex != null && ey != null) {
                      return (
                        <line
                          key={i}
                          x1={px(x)}
                          y1={py(y)}
                          x2={px(ex)}
                          y2={py(ey)}
                          stroke="#8980f5"
                          strokeWidth={dense ? 0.3 : 0.42}
                          strokeDasharray="1 0.7"
                          strokeOpacity={lineOpacity}
                          markerEnd="url(#am-arrow-carry)"
                        >
                          <title>Condução</title>
                        </line>
                      );
                    }
                    if (group === "dribbles") {
                      const s = 1.1;
                      return (
                        <rect
                          key={i}
                          x={px(x) - s}
                          y={py(y) - s}
                          width={s * 2}
                          height={s * 2}
                          transform={`rotate(45 ${px(x)} ${py(y)})`}
                          fill={ok ? "#ff9f43" : "none"}
                          stroke="#ff9f43"
                          strokeWidth={0.3}
                        >
                          <title>Drible{result}</title>
                        </rect>
                      );
                    }
                    if (group === "defensive") {
                      return (
                        <circle
                          key={i}
                          cx={px(x)}
                          cy={py(y)}
                          r={dense ? 0.85 : 1.05}
                          fill={ok ? "#31e981" : "none"}
                          fillOpacity={0.85}
                          stroke="#31e981"
                          strokeWidth={0.3}
                        >
                          <title>
                            {DEFENSIVE_LABELS[t] ?? t}
                            {known && !ok ? " (sem sucesso)" : ""}
                          </title>
                        </circle>
                      );
                    }
                    return null;
                  })}
                </svg>
                <figcaption>
                  <span>Ataque →</span>
                  <span>
                    {drawn.length.toLocaleString("pt-BR")} ações no campo · {minutes.toLocaleString("pt-BR")} min
                  </span>
                </figcaption>
              </figure>

              <aside className="action-map-summary" aria-label="Resumo">
                <section>
                  <h4>Passes</h4>
                  <dl>
                    <div>
                      <dt>Total</dt>
                      <dd>
                        {summary.passes} <small>{fmt(per90(summary.passes))}/90</small>
                      </dd>
                    </div>
                    {summary.passPct != null ? (
                      <div>
                        <dt>Acerto</dt>
                        <dd>{fmt(summary.passPct, 0)}%</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>Progressivos</dt>
                      <dd>
                        {summary.prog} <small>{fmt(per90(summary.prog))}/90</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Ao terço final</dt>
                      <dd>
                        {summary.final3} <small>{fmt(per90(summary.final3))}/90</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Passes-chave</dt>
                      <dd>{summary.key}</dd>
                    </div>
                    <div>
                      <dt>Bolas longas</dt>
                      <dd>{summary.long}</dd>
                    </div>
                    {summary.corners ? (
                      <div>
                        <dt>Escanteios</dt>
                        <dd>{summary.corners}</dd>
                      </div>
                    ) : null}
                  </dl>
                </section>
                <section>
                  <h4>Conduções</h4>
                  <dl>
                    <div>
                      <dt>Total</dt>
                      <dd>
                        {summary.carries} <small>{fmt(per90(summary.carries))}/90</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Progressivas</dt>
                      <dd>
                        {summary.progCarries} <small>{fmt(per90(summary.progCarries))}/90</small>
                      </dd>
                    </div>
                    <div>
                      <dt>{known ? "Dribles certos" : "Dribles"}</dt>
                      <dd>{known ? `${summary.dribblesOk}/${summary.dribbles}` : summary.dribbles}</dd>
                    </div>
                  </dl>
                </section>
                <section>
                  <h4>Defensivas</h4>
                  <dl>
                    <div>
                      <dt>Total</dt>
                      <dd>
                        {summary.def} <small>{fmt(per90(summary.def))}/90</small>
                      </dd>
                    </div>
                    {Object.entries(DEFENSIVE_LABELS).map(([code, label]) =>
                      summary.defByType[code] ? (
                        <div key={code}>
                          <dt>{label}</dt>
                          <dd>{summary.defByType[code]}</dd>
                        </div>
                      ) : null,
                    )}
                  </dl>
                </section>
              </aside>
            </div>
            <p className="action-map-note">
              Coordenadas do SofaScore. Progressivo: avança 30 m no campo de defesa, 15 m cruzando o meio ou 10 m no
              campo de ataque (escanteios fora). Linha tracejada vertical = início do terço final.
              {known ? "" : " Certo/errado indisponível nesta coleta — os números contam as ações tentadas."}
            </p>
          </>
        ) : null}
      </div>
    </StatWindow>
  );
}
