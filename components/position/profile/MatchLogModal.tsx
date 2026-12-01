"use client";

import { useEffect, useMemo, useState } from "react";
import type { MatchLogFile, MatchLogGame, MatchLogInjury } from "@/lib/data.server";
import { StatWindow } from "./ScoutStatsSections";

type Props = {
  tmId: string;
  playerName: string;
  /** Ano da ficha exibida (ex.: "2026") — filtra os jogos do gráfico. */
  seasonYear: string;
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

/** Resumo de eventos de um jogo, na ordem gol → assist → cartões. */
function gameEvents(game: MatchLogGame): string[] {
  const events: string[] = [];
  if (game.g) events.push(`${game.g} ${game.g === 1 ? "gol" : "gols"}`);
  if (game.a) events.push(`${game.a} ${game.a === 1 ? "assistência" : "assistências"}`);
  if (game.yrc) events.push("2º amarelo (expulso)");
  else if (game.yc) events.push(game.yc > 1 ? `${game.yc} amarelos` : "amarelo");
  if (game.rc) events.push("vermelho direto");
  return events;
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

export function MatchLogModal({ tmId, playerName, seasonYear, onClose }: Props) {
  const [state, setState] = useState<FetchState>({ status: "loading" });
  const [compFilter, setCompFilter] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/match-log?tm=${encodeURIComponent(tmId)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((log: MatchLogFile) => {
        if (!cancelled) setState({ status: "ok", log });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [tmId]);

  const yearGames = useMemo(() => {
    if (state.status !== "ok") return [];
    return state.log.games.filter(
      (game) =>
        game.d.startsWith(seasonYear) &&
        (game.st === "played" || game.st === "in squad") &&
        !EXCLUDED_COMPS.has(game.cid ?? ""),
    );
  }, [state, seasonYear]);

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

  const totals = useMemo(() => {
    const played = games.filter((game) => game.st === "played");
    return {
      apps: played.length,
      xi: played.filter((game) => game.xi).length,
      minutes: played.reduce((sum, game) => sum + (game.min ?? 0), 0),
      goals: played.reduce((sum, game) => sum + (game.g ?? 0), 0),
      assists: played.reduce((sum, game) => sum + (game.a ?? 0), 0),
      yellows: played.reduce((sum, game) => sum + (game.yc ?? 0), 0),
      reds: played.reduce((sum, game) => sum + (game.rc ?? 0) + (game.yrc ?? 0), 0),
    };
  }, [games]);

  const injuries = useMemo(
    () => (state.status === "ok" ? seasonInjuries(state.log, seasonYear) : []),
    [state, seasonYear],
  );

  const W = 780;
  const H = 210;
  const laneTop = 26;
  const barAreaH = 150;
  const baseY = laneTop + barAreaH;
  const n = Math.max(games.length, 1);
  const slot = W / n;
  const barW = Math.max(4, Math.min(16, slot * 0.62));
  const maxMin = 100;
  const labelEvery = Math.max(1, Math.ceil(n / 8));

  return (
    <StatWindow title={`Histórico da Temporada — ${playerName}`} onClose={onClose}>
      <div className="matchlog">
        {state.status === "loading" ? <p className="matchlog-empty">Carregando partidas…</p> : null}
        {state.status === "error" ? (
          <p className="matchlog-empty">Histórico de partidas indisponível para este atleta.</p>
        ) : null}
        {state.status === "ok" ? (
          <>
            {competitions.length > 1 ? (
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

            {!games.length ? (
              <p className="matchlog-empty">Nenhuma partida registrada em {seasonYear}.</p>
            ) : (
              <>
                <div className="matchlog-summary">
                  <span>
                    <strong className="tabular">{totals.apps}</strong> jogos
                  </span>
                  <span>
                    <strong className="tabular">{totals.xi}</strong> titular
                  </span>
                  <span>
                    <strong className="tabular">{totals.minutes.toLocaleString("pt-BR")}</strong> min
                  </span>
                  <span className="matchlog-summary-goal">
                    <strong className="tabular">{totals.goals}</strong> gols
                  </span>
                  <span className="matchlog-summary-assist">
                    <strong className="tabular">{totals.assists}</strong> assist.
                  </span>
                  <span className="matchlog-summary-yellow">
                    <strong className="tabular">{totals.yellows}</strong> amarelos
                  </span>
                  {totals.reds ? (
                    <span className="matchlog-summary-red">
                      <strong className="tabular">{totals.reds}</strong> {totals.reds === 1 ? "vermelho" : "vermelhos"}
                    </span>
                  ) : null}
                </div>

                <div className="matchlog-chart-wrap">
                  <svg
                    className="matchlog-chart"
                    viewBox={`0 0 ${W} ${H}`}
                    role="img"
                    aria-label="Minutos por partida na temporada"
                  >
                    {[30, 60, 90].map((tick) => {
                      const y = baseY - (tick / maxMin) * barAreaH;
                      return (
                        <g key={tick}>
                          <line x1="0" x2={W} y1={y} y2={y} className="matchlog-gridline" />
                          <text x="2" y={y - 3} className="matchlog-tick">
                            {tick}
                          </text>
                        </g>
                      );
                    })}
                    {games.map((game, index) => {
                      const x = index * slot + (slot - barW) / 2;
                      const minutes = game.st === "played" ? (game.min ?? 0) : 0;
                      const h = Math.max(2, (Math.min(minutes, maxMin) / maxMin) * barAreaH);
                      const y = baseY - h;
                      const bench = game.st !== "played";
                      const markerX = index * slot + slot / 2;
                      return (
                        <g
                          key={`${game.d}-${index}`}
                          onMouseEnter={() => setHovered(index)}
                          onMouseLeave={() => setHovered((current) => (current === index ? null : current))}
                        >
                          <rect x={index * slot} y={0} width={slot} height={H} fill="transparent" />
                          {/* marcadores de evento acima da barra */}
                          {(() => {
                            let my = laneTop - 6;
                            const markers = [];
                            if (game.g) {
                              markers.push(
                                <g key="g">
                                  <circle cx={markerX} cy={my} r="5.2" className="matchlog-dot-goal" />
                                  {game.g > 1 ? (
                                    <text x={markerX} y={my + 2.6} className="matchlog-dot-count">
                                      {game.g}
                                    </text>
                                  ) : null}
                                </g>,
                              );
                              my -= 8;
                            }
                            if (game.a) {
                              markers.push(<circle key="a" cx={markerX} cy={my + 3} r="3.4" className="matchlog-dot-assist" />);
                            }
                            return markers;
                          })()}
                          {(game.yc || game.rc || game.yrc) && game.st === "played" ? (
                            <g transform={`translate(${markerX - (game.yrc || (game.yc && game.rc) ? 6 : 3)},${laneTop + 3})`}>
                              {game.yrc ? (
                                <>
                                  <rect width="4.4" height="6.4" rx="0.8" className="matchlog-card-yellow" />
                                  <rect x="4.8" width="4.4" height="6.4" rx="0.8" className="matchlog-card-red" />
                                </>
                              ) : (
                                <>
                                  {game.yc ? <rect width="4.4" height="6.4" rx="0.8" className="matchlog-card-yellow" /> : null}
                                  {game.rc ? (
                                    <rect x={game.yc ? 4.8 : 0} width="4.4" height="6.4" rx="0.8" className="matchlog-card-red" />
                                  ) : null}
                                </>
                              )}
                            </g>
                          ) : null}
                          <rect
                            x={x}
                            y={bench ? baseY - 3 : y}
                            width={barW}
                            height={bench ? 3 : h}
                            rx={Math.min(2.5, barW / 3)}
                            className={
                              bench
                                ? "matchlog-bar bench"
                                : game.xi
                                  ? `matchlog-bar xi${hovered === index ? " is-hover" : ""}`
                                  : `matchlog-bar sub${hovered === index ? " is-hover" : ""}`
                            }
                          />
                          {index % labelEvery === 0 || index === games.length - 1 ? (
                            <text x={markerX} y={baseY + 16} className="matchlog-xlabel" textAnchor="middle">
                              {fmtDate(game.d)}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}
                  </svg>

                  {hovered != null && games[hovered] ? (
                    <div className="matchlog-tip" role="tooltip">
                      {(() => {
                        const game = games[hovered];
                        const events = gameEvents(game);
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
                            {events.length ? <div className="matchlog-tip-events">{events.join(" · ")}</div> : null}
                          </>
                        );
                      })()}
                    </div>
                  ) : null}
                </div>

                <div className="matchlog-legend" aria-hidden="true">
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
                    <i className="matchlog-swatch goal" /> Gol
                  </span>
                  <span>
                    <i className="matchlog-swatch assist" /> Assist.
                  </span>
                  <span>
                    <i className="matchlog-swatch yellow" /> Amarelo
                  </span>
                  <span>
                    <i className="matchlog-swatch red" /> Vermelho
                  </span>
                </div>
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
                          <span>
                            <strong className="tabular">{inj.d}</strong> {inj.d === 1 ? "dia" : "dias"} fora
                          </span>
                        ) : null}
                        {inj.mg ? (
                          <span>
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
