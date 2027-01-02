"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClubLogo } from "@/components/ClubLogo";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { MetricAxisPicker } from "@/components/scatter/MetricAxisPicker";
import { ScatterSavedChartsBar } from "@/components/scatter/ScatterSavedChartsBar";
import { ScatterPlot, type ScatterHighlight } from "@/components/scatter/ScatterPlot";
import { ScatterPresetGallery } from "@/components/scatter/ScatterPresetGallery";
import { ScatterQuadrants, ScatterRanking } from "@/components/scatter/ScatterAltViews";
import { ScatterSwarm, type SwarmRow } from "@/components/scatter/ScatterSwarm";
import { statProfileScores } from "@/components/position/profile/PlayerReport";
import { PositionFamilyTabs } from "@/components/PositionFamilyTabs";
import { useLeague } from "@/components/LeagueProvider";
import { ScoutTopbar } from "@/components/ScoutTopbar";
import { useSeasonRoster } from "@/hooks/useSeasonRoster";
import { statSectionsForFamily } from "@/lib/aspectStatSections";
import { isProjectionEligible, realisticProjection } from "@/lib/minuteProjection";
import { familyBySlug } from "@/lib/positions";
import { resolveSeasonPlayerId } from "@/lib/seasonRosterMatch";
import { leaguePath } from "@/lib/leagues";
import { BRASILEIRAO_SEASONS, CURRENT_SEASON, hasSeasonArchive, withSeasonQuery } from "@/lib/seasons";
import {
  axisKeyFor,
  axisReadingOf,
  familySectionStats,
  hasAxisReadings,
  scatterAxis,
  scatterAxisLabel,
  type AxisReading,
} from "@/lib/scatterAxis";
import {
  newSavedChartId,
  readSavedScatterCharts,
  writeSavedScatterCharts,
  type SavedScatterChart,
} from "@/lib/scatterSavedCharts";
import { availablePresets, sortPresetsForProfile, type ScatterPreset } from "@/lib/scatterPresets";
import { playerInitials } from "@/lib/scoutTheme";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

type Metric = { key: string; label: string; section?: string };

/** Ganhos · Tentados · % de um eixo (só nas métricas com taxa de acerto). */
function AxisReadingSwitch({
  axisKey,
  readable,
  onChange,
}: {
  axisKey: string;
  readable: Set<string>;
  onChange: (key: string) => void;
}) {
  if (axisKey.includes("||")) return null;
  const { base, reading } = axisReadingOf(axisKey);
  if (!readable.has(base)) return null;
  const wonLabel = /duel|disput|aére|1v1|vencid/i.test(base) ? "Ganhos" : "Certos";
  const options: { id: AxisReading; label: string; title: string }[] = [
    { id: "won", label: wonLabel, title: `${wonLabel} por 90 minutos` },
    { id: "tried", label: "Tentados", title: "Tentados por 90 minutos" },
    { id: "rate", label: "%", title: "% de eficiência (certos ÷ tentados)" },
  ];
  return (
    <div className="axis-reading" role="group" aria-label="Leitura do eixo">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          title={option.title}
          aria-pressed={reading === option.id}
          className={reading === option.id ? "is-active" : undefined}
          onClick={() => onChange(axisKeyFor(base, option.id))}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
type Tone = ScatterHighlight["tone"];

function normName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

/** Nome da métrica sem o sufixo "/90" — sempre completo, nunca cortado. */
function shortLabel(label: string): string {
  return label.split("/")[0]?.trim() || label;
}

function deltaText(value: number, avg: number): string {
  const d = value - avg;
  const formatted = Math.abs(d).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return d >= 0 ? `+${formatted}` : `−${formatted}`;
}

function ShapeMark({ tone }: { tone: Tone }) {
  return (
    <svg viewBox="0 0 14 14" className={`sc-shape sc-shape-${tone}`} aria-hidden>
      {tone === "b" ? (
        <circle cx="7" cy="7" r="5.4" />
      ) : tone === "c" ? (
        <rect x="1.8" y="1.8" width="10.4" height="10.4" rx="1.6" />
      ) : (
        <rect x="2.6" y="2.6" width="8.8" height="8.8" transform="rotate(45 7 7)" />
      )}
    </svg>
  );
}

type SlotCardProps = {
  tone: Tone;
  ordinal: string;
  player: PlayerProfile | null;
  dossierHref?: string;
  xShort: string;
  yShort: string;
  xVal?: number;
  yVal?: number;
  outOfFilter?: boolean;
  avgX: number;
  avgY: number;
  xPct?: number;
  yPct?: number;
  options: PlayerProfile[];
  onPick: (id: string) => void;
  onClear: () => void;
};

function ScatterSlotCard({ tone, ordinal, player, dossierHref, xShort, yShort, xVal, yVal, outOfFilter, avgX, avgY, xPct, yPct, options, onPick, onClear }: SlotCardProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const q = normName(query.trim());
    const pool = q
      ? options.filter((p) => normName(`${p.name} ${p.club}`).includes(q))
      : options;
    return pool.slice(0, 8);
  }, [options, query]);

  useEffect(() => {
    if (player) {
      setOpen(false);
      setQuery("");
    }
  }, [player]);

  if (!player) {
    return (
      <div className={`sc-card sc-card-empty side-${tone}`}>
        {open ? (
          <div className="sc-search">
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setOpen(false);
              }}
              placeholder="Buscar atleta ou clube…"
              aria-label={`Buscar ${ordinal} atleta`}
            />
            <ul className="sc-search-results">
              {results.map((option) => (
                <li key={option.player_id}>
                  <button type="button" onClick={() => onPick(option.player_id)}>
                    <span>{option.name}</span>
                    <em>{option.club}</em>
                  </button>
                </li>
              ))}
              {!results.length ? <li className="sc-search-none">Nenhum atleta</li> : null}
            </ul>
          </div>
        ) : (
          <button type="button" className="sc-add" onClick={() => setOpen(true)}>
            <i className="fa-solid fa-plus" aria-hidden /> Adicionar {ordinal} atleta
          </button>
        )}
      </div>
    );
  }

  const photo = player.transfermarkt?.photo ? (
    <PlayerPhoto src={player.transfermarkt.photo} alt="" />
  ) : (
    <span className="sc-card-initials">{playerInitials(player.name)}</span>
  );

  const statRow = (axis: "X" | "Y", label: string, value: number | undefined, avg: number, pct: number | undefined) => (
    <div className="sc-pcard-stat">
      <dt>
        <span className="sc-pcard-axis">{axis}</span>
        {label}
      </dt>
      <dd>
        <strong className="tabular">{value != null ? formatMetric(value) : "—"}</strong>
        {value != null ? (
          <em className={value >= avg ? "is-up" : "is-down"} title="Diferença para a média do grupo">
            {deltaText(value, avg)} vs média
          </em>
        ) : null}
      </dd>
      {pct != null ? (
        <div className="sc-pcard-pct" title={`Melhor que ${pct}% do grupo`}>
          <span className="sc-pcard-pct-track">
            <span style={{ width: `${pct}%` }} />
          </span>
          <small>melhor que {pct}%</small>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className={`sc-pcard side-${tone}`}>
      <div className="sc-pcard-top">
        {dossierHref ? (
          <Link href={dossierHref} className="sc-pcard-photo" aria-label={`Abrir dossiê de ${player.name}`}>
            {photo}
          </Link>
        ) : (
          <span className="sc-pcard-photo">{photo}</span>
        )}
        <div className="sc-pcard-id">
          <strong>
            <ShapeMark tone={tone} />
            {player.name}
          </strong>
          <span>
            <ClubLogo club={player.display_club ?? player.club} size={14} />
            {player.display_club ?? player.club} · {player.position}
          </span>
        </div>
        <button type="button" className="sc-pcard-remove" onClick={onClear} aria-label={`Remover ${player.name}`}>
          <i className="fa-solid fa-xmark" aria-hidden />
        </button>
      </div>
      {outOfFilter ? (
        <p className="sc-pcard-out">Fora dos filtros atuais (minutos ou perfil).</p>
      ) : (
        <dl className="sc-pcard-stats">
          {statRow("X", xShort, xVal, avgX, xPct)}
          {statRow("Y", yShort, yVal, avgY, yPct)}
        </dl>
      )}
    </div>
  );
}

/** Linha do atleta numa temporada somada — guarda as passagens para a média ponderada. */
type MergedPlayer = PlayerProfile & {
  __rows: { player: PlayerProfile; season: string }[];
  __repSeason: string;
  /** Id real do perfil da temporada exibida (links/API) — `player_id` pode ter sufixo anti-colisão. */
  __repId: string;
  __merged: boolean;
};

function personKey(player: {
  name: string;
  birth_year?: number | null;
  athlete_id?: string | null;
}): string {
  // athlete_id é o join canônico do registro (athletes.json); sem ele, cai no
  // heurístico local de nome+ano — linhas fora do grafo não têm id garantido.
  return player.athlete_id ?? `${normName(player.name)}|${player.birth_year ?? 0}`;
}

type Props = {
  family: PositionFamily;
  players: PlayerProfile[];
  metrics: Metric[];
  /** Temporadas arquivadas com dados desta família nesta liga (ex.: ["2025","2024"]). */
  extraSeasons?: string[];
  /** Temporadas pré-selecionadas vindas da URL (`?temporadas=2026,2025`). */
  initialSeasons?: string[];
  initialA?: string;
  initialB?: string;
  initialC?: string;
  initialAName?: string;
  initialANasc?: number;
  initialBName?: string;
  initialBNasc?: number;
  initialCName?: string;
  initialCNasc?: number;
  initialX?: string;
  initialY?: string;
  /** `?eixos=aleatorio` (vindo da ficha): sorteia X e Y entre as métricas da posição. */
  randomAxes?: boolean;
};

const TONES: Tone[] = ["a", "b", "c"];

function positionMetrics(family: PositionFamily): Metric[] {
  const labels = statSectionsForFamily(family).flatMap((section) => section.labels);
  return [...new Set(labels)].map((label) => ({ key: label, label }));
}

function formatMetric(value: number): string {
  const digits = Math.abs(value) >= 10 ? 1 : Math.abs(value) >= 1 ? 1 : 2;
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function ScatterClient({
  family,
  players: initialPlayers,
  metrics,
  extraSeasons = [],
  initialSeasons,
  initialA,
  initialB,
  initialC,
  initialAName,
  initialANasc,
  initialBName,
  initialBNasc,
  initialCName,
  initialCNasc,
  initialX,
  initialY,
  randomAxes = false,
}: Props) {
  const { href, leagueId, name: leagueName } = useLeague();
  // Static props always carry the current season; in ?temporada=YYYY the family
  // roster is fetched client-side and the a=/b=/c= ids are re-resolved against it.
  const { players, season, isCurrentSeason, seasonLoading, archiveFailed, retry } =
    useSeasonRoster<PlayerProfile>({
      initial: initialPlayers,
      scope: family,
      resource: `families/${family}`,
    });
  const rootRef = useRef<HTMLDivElement>(null);

  // — Somar temporadas: pool une as temporadas marcadas; quem está em mais de
  // uma entra com a média ponderada pelos minutos de cada ano. —
  const seasonOptions = useMemo(() => {
    if (!hasSeasonArchive(leagueId)) return [] as string[];
    return [...new Set([CURRENT_SEASON, season, ...extraSeasons])].sort((a, b) => Number(b) - Number(a));
  }, [leagueId, season, extraSeasons]);
  const [pickedSeasons, setPickedSeasons] = useState<ReadonlySet<string>>(
    () => new Set(initialSeasons?.length ? initialSeasons : [season]),
  );
  const [extraRosters, setExtraRosters] = useState<Record<string, PlayerProfile[]>>({});
  const [rosterStatus, setRosterStatus] = useState<Record<string, "loading" | "error" | "ok">>({});
  const seasonRef = useRef(season);
  /** Dedupe de fetch por ano — resposta atrasada é idempotente, não precisa cancelar. */
  const requestedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (seasonRef.current === season) return;
    seasonRef.current = season;
    setPickedSeasons(new Set(initialSeasons?.length ? initialSeasons : [season]));
    setExtraRosters({});
    setRosterStatus({});
    requestedRef.current = new Set();
  }, [season, initialSeasons]);

  useEffect(() => {
    for (const year of pickedSeasons) {
      if (year === season || requestedRef.current.has(year)) continue;
      requestedRef.current.add(year);
      setRosterStatus((s) => ({ ...s, [year]: "loading" }));
      fetch(`/api/families/${family}?league=${leagueId}&season=${year}`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
        .then((payload: { players?: PlayerProfile[] }) => {
          setExtraRosters((map) => ({ ...map, [year]: payload.players ?? [] }));
          setRosterStatus((s) => ({ ...s, [year]: "ok" }));
        })
        .catch(() => {
          requestedRef.current.delete(year);
          setRosterStatus((s) => ({ ...s, [year]: "error" }));
        });
    }
  }, [pickedSeasons, season, family, leagueId]);

  const toggleSeason = useCallback(
    (year: string) => {
      setPickedSeasons((prev) => {
        if (prev.has(year)) {
          if (prev.size === 1) return prev;
          const next = new Set(prev);
          next.delete(year);
          return next;
        }
        const next = new Set(prev);
        next.add(year);
        return next;
      });
    },
    [],
  );

  const retrySeason = useCallback((year: string) => {
    requestedRef.current.delete(year);
    setExtraRosters((map) => {
      const next = { ...map };
      delete next[year];
      return next;
    });
    setRosterStatus((s) => {
      const next = { ...s };
      delete next[year];
      return next;
    });
  }, []);

  const multiSeason = pickedSeasons.size > 1;

  const poolPlayers = useMemo<MergedPlayer[]>(() => {
    const groups = new Map<string, { player: PlayerProfile; season: string }[]>();
    const push = (roster: PlayerProfile[], year: string) => {
      for (const player of roster) {
        const key = personKey(player);
        const group = groups.get(key) ?? [];
        group.push({ player, season: year });
        groups.set(key, group);
      }
    };
    if (pickedSeasons.has(season)) push(players, season);
    for (const year of pickedSeasons) {
      if (year === season) continue;
      const roster = extraRosters[year];
      if (roster) push(roster, year);
    }
    const merged: MergedPlayer[] = [];
    const usedIds = new Set<string>();
    for (const rows of groups.values()) {
      rows.sort((a, b) => Number(b.season) - Number(a.season));
      const rep = rows[0]!;
      // ids são por temporada (slug posicional): a mesma string pode ser pessoas
      // diferentes em anos distintos — sufixa colisões para não repetir key/id.
      let displayId = rep.player.player_id;
      if (usedIds.has(displayId)) displayId = `${rep.player.player_id}#${rep.season}`;
      usedIds.add(displayId);
      merged.push({
        ...rep.player,
        player_id: displayId,
        minutes: rows.reduce((sum, row) => sum + (row.player.minutes || 0), 0),
        __rows: rows,
        __repSeason: rep.season,
        __repId: rep.player.player_id,
        __merged: rows.length > 1,
      });
    }
    return merged;
  }, [players, season, pickedSeasons, extraRosters]);

  /** Eixo somado: média dos valores por-90 de cada temporada, peso = minutos daquele ano. */
  const axisValueOf = useCallback((merged: MergedPlayer, key: string): number => {
    if (!merged.__merged) return scatterAxis(merged, key).value;
    let num = 0;
    let den = 0;
    for (const row of merged.__rows) {
      const weight = Math.max(0, row.player.minutes || 0);
      num += scatterAxis(row.player, key).value * weight;
      den += weight;
    }
    return den > 0 ? num / den : scatterAxis(merged, key).value;
  }, []);

  const dossierHrefFor = useCallback(
    (merged: MergedPlayer) =>
      hasSeasonArchive(leagueId)
        ? withSeasonQuery(leaguePath(leagueId, `/posicao/${family}?atleta=${merged.__repId}`), merged.__repSeason)
        : href(`/posicao/${family}?atleta=${merged.__repId}`),
    [leagueId, family, href],
  );
  const familyMeta = familyBySlug(family);
  // Eixos = mesmas stats permenorizadas das seções da página de posição
  // (certos/90; gols/assist/xG/xA como totais). Deriva do pool → sempre o
  // conjunto exato que a página mostra para aquela posição.
  const axisMetrics = useMemo(() => {
    const map = new Map<string, Metric>();
    const seenLabels = new Set<string>();
    for (const player of poolPlayers) {
      for (const stat of familySectionStats(player, family)) {
        // Scatter só plota volumes — eficiência/score não agrega ao gráfico.
        if (stat.kind === "efficiency" || stat.kind === "score") continue;
        // Dedupe pelo rótulo exibido: chaves distintas podem convergir para o
        // mesmo label (ex.: "Duelos Defensivos/90" via item e sub-métrica).
        const labelKey = stat.label.toLowerCase();
        if (map.has(stat.key) || seenLabels.has(labelKey)) continue;
        seenLabels.add(labelKey);
        map.set(stat.key, { key: stat.key, label: stat.label, section: stat.section });
      }
    }
    const list = [...map.values()];
    return list.length ? list : positionMetrics(family);
  }, [poolPlayers, family]);
  // Métricas com as três leituras (ganhos/certos, tentados e %) no pool da posição.
  const readableMetrics = useMemo(() => {
    const out = new Set<string>();
    for (const metric of axisMetrics) {
      if (poolPlayers.some((player) => hasAxisReadings(player, metric.key))) out.add(metric.key);
    }
    return out;
  }, [axisMetrics, poolPlayers]);

  // Abre já no primeiro gráfico pronto da posição (ex.: dribles x xA nos extremos).
  const firstPreset = availablePresets(family, new Set(axisMetrics.map((metric) => metric.key)))[0];
  const defaultX = firstPreset?.x ?? axisMetrics[0]?.key ?? "intervencoes";
  const defaultY = firstPreset?.y ?? axisMetrics[1]?.key ?? axisMetrics[0]?.key ?? "confrontos_of";

  const [idA, setIdA] = useState("");
  const [idB, setIdB] = useState("");
  const [idC, setIdC] = useState("");

  useEffect(() => {
    if (!poolPlayers.length) return;
    const reference = initialPlayers;
    const a =
      initialA === ""
        ? ""
        : (resolveSeasonPlayerId(poolPlayers, initialA, {
            name: initialAName,
            birthYear: initialANasc,
            reference,
          }) ??
          poolPlayers[0]?.player_id ??
          "");
    let b = "";
    if (initialB !== "") {
      b =
        resolveSeasonPlayerId(poolPlayers, initialB, {
          name: initialBName,
          birthYear: initialBNasc,
          reference,
        }) ??
        poolPlayers[1]?.player_id ??
        "";
      if (b === a) b = poolPlayers.find((player) => player.player_id !== a)?.player_id ?? "";
    }
    const c = initialC
      ? resolveSeasonPlayerId(poolPlayers, initialC, {
          name: initialCName,
          birthYear: initialCNasc,
          reference,
        }) ?? ""
      : "";
    setIdA(a);
    setIdB(b);
    setIdC(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolPlayers]);
  const axisKeyValid = (key: string | undefined, other?: string) =>
    Boolean(key) &&
    key !== other &&
    key!
      .split("||")
      .every((part) => {
        const { base, reading } = axisReadingOf(part);
        // leitura tentados/% só vale em métrica com taxa de acerto (sem depender do pool já carregado)
        return axisMetrics.some((metric) => metric.key === base) && (reading === "won" || !part.includes("||"));
      });
  const [xKey, setXKey] = useState(() => (axisKeyValid(initialX, initialY) ? initialX! : defaultX));
  const [yKey, setYKey] = useState(() =>
    axisKeyValid(initialY, initialX) ? initialY! : (axisMetrics.find((metric) => metric.key !== defaultX)?.key ?? defaultY),
  );
  // Sorteio só no cliente (depois da montagem) para não divergir da renderização do servidor.
  const randomAxesDone = useRef(false);
  useEffect(() => {
    if (!randomAxes || randomAxesDone.current || initialX || initialY || axisMetrics.length < 2) return;
    randomAxesDone.current = true;
    const pool = [...axisMetrics];
    const first = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!;
    const second = pool[Math.floor(Math.random() * pool.length)]!;
    setXKey(first.key);
    setYKey(second.key);
  }, [randomAxes, initialX, initialY, axisMetrics]);
  const [savedCharts, setSavedCharts] = useState<SavedScatterChart[]>([]);
  const [minMinutes, setMinMinutes] = useState(0); // minutos absolutos (ex.: 450 min)
  const [minMinutesTouched, setMinMinutesTouched] = useState(false);
  const [useProjection, setUseProjection] = useState(false);

  useEffect(() => {
    setSavedCharts(readSavedScatterCharts(leagueId, family));
  }, [leagueId, family]);

  const slotIds = [idA, idB, idC];
  const athleteIds = useMemo(() => [idA, idB, idC] as [string, string, string], [idA, idB, idC]);
  const selected = useMemo(() => {
    const seen = new Set<string>();
    const rows: { id: string; tone: Tone; player: MergedPlayer }[] = [];
    [idA, idB, idC].forEach((id, index) => {
      if (!id || seen.has(id)) return;
      const player = poolPlayers.find((item) => item.player_id === id);
      if (!player) return;
      seen.add(id);
      rows.push({ id, tone: TONES[index], player });
    });
    return rows;
  }, [idA, idB, idC, poolPlayers]);

  const maxMinutes = useMemo(
    () => Math.max(90, ...poolPlayers.map((player) => player.minutes)),
    [poolPlayers],
  );

  // Padrão = 25% da maior minutagem: amostras pequenas distorcem a nuvem e a
  // média. O usuário continua podendo zerar; muda de pool/temporada → reseta.
  useEffect(() => {
    if (minMinutesTouched) return;
    setMinMinutes(Math.min(maxMinutes, Math.round((maxMinutes * 0.25) / 90) * 90));
  }, [maxMinutes, minMinutesTouched]);

  const [profileFilter, setProfileFilter] = useState<string | null>(null);
  const [view, setView] = useState<"scatter" | "ranking" | "quads" | "swarm">("scatter");
  const [focusId, setFocusId] = useState<string | null>(null);

  const profileOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const player of poolPlayers) {
      if (!player.profile) continue;
      counts.set(player.profile, (counts.get(player.profile) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [poolPlayers]);

  const visiblePlayers = useMemo(
    () =>
      poolPlayers.filter(
        (player) => player.minutes >= minMinutes && (!profileFilter || player.profile === profileFilter),
      ),
    [poolPlayers, minMinutes, profileFilter],
  );

  const projectedCount = useMemo(
    () =>
      multiSeason || !useProjection
        ? 0
        : poolPlayers.filter((player) => isProjectionEligible(player) && realisticProjection(player, poolPlayers)).length,
    [poolPlayers, multiSeason, useProjection],
  );
  const unprojectedCount = useMemo(
    () => (multiSeason || !useProjection ? 0 : poolPlayers.filter(isProjectionEligible).length - projectedCount),
    [poolPlayers, multiSeason, useProjection, projectedCount],
  );

  const projectionById = useMemo(() => {
    const map = new Map<string, PlayerProfile>();
    if (!useProjection || multiSeason) return map;
    for (const player of poolPlayers) {
      map.set(player.player_id, realisticProjection(player, poolPlayers)?.profile ?? player);
    }
    return map;
  }, [poolPlayers, useProjection, multiSeason]);

  const points = useMemo(
    () =>
      visiblePlayers.map((player) => {
        const source = projectionById.get(player.player_id);
        return {
          player_id: player.player_id,
          label: player.name,
          name: player.name,
          club: player.club,
          href: dossierHrefFor(player),
          x: source ? scatterAxis(source, xKey).value : axisValueOf(player, xKey),
          y: source ? scatterAxis(source, yKey).value : axisValueOf(player, yKey),
          minutes: player.minutes,
        };
      }),
    [visiblePlayers, projectionById, xKey, yKey, dossierHrefFor, axisValueOf],
  );

  const avgX = useMemo(
    () => points.reduce((sum, point) => sum + point.x, 0) / (points.length || 1),
    [points],
  );
  const avgY = useMemo(
    () => points.reduce((sum, point) => sum + point.y, 0) / (points.length || 1),
    [points],
  );

  const xLabel = scatterAxisLabel(poolPlayers, xKey);
  const yLabel = scatterAxisLabel(poolPlayers, yKey);
  const highlights = selected.map((slot) => ({ id: slot.id, tone: slot.tone }));

  /** Enxame: os dois eixos escolhidos + os blocos do radar "Perfil estatístico". */
  const swarmRows = useMemo<SwarmRow[]>(() => {
    if (view !== "swarm") return [];
    const rows: SwarmRow[] = [
      { key: "x", title: xLabel.split("/")[0]!.trim(), hint: "eixo X · por 90", kind: "raw", values: new Map(points.map((p) => [p.player_id, p.x])) },
      { key: "y", title: yLabel.split("/")[0]!.trim(), hint: "eixo Y · por 90", kind: "raw", values: new Map(points.map((p) => [p.player_id, p.y])) },
    ];
    const blocks = new Map<string, Map<string, number>>();
    for (const player of visiblePlayers) {
      for (const score of statProfileScores(player)) {
        const map = blocks.get(score.title) ?? new Map<string, number>();
        map.set(player.player_id, score.score);
        blocks.set(score.title, map);
      }
    }
    for (const [title, values] of blocks) {
      rows.push({ key: `b:${title}`, title, hint: "bloco do radar", kind: "pct", values });
    }
    return rows;
  }, [view, points, visiblePlayers, xLabel, yLabel]);


  const presets = useMemo(() => {
    const valid = new Set(axisMetrics.map((metric) => metric.key));
    return sortPresetsForProfile(availablePresets(family, valid), profileFilter);
  }, [axisMetrics, family, profileFilter]);
  const activePreset = presets.find((preset) => preset.x === xKey && preset.y === yKey) ?? null;

  const applyPreset = (preset: ScatterPreset) => {
    setXKey(preset.x);
    setYKey(preset.y);
  };

  /** Melhores na média do percentil dos dois eixos: os 5 primeiros ganham rótulo no gráfico. */
  const leaders = useMemo(() => {
    if (points.length < 4) return [];
    const rankOf = (values: number[]) => {
      const sortedValues = [...values].sort((a, b) => a - b);
      return (value: number) => {
        let n = 0;
        while (n < sortedValues.length && sortedValues[n]! <= value) n += 1;
        return (n / sortedValues.length) * 100;
      };
    };
    const rx = rankOf(points.map((point) => point.x));
    const ry = rankOf(points.map((point) => point.y));
    return points
      .map((point) => ({ point, score: (rx(point.x) + ry(point.y)) / 2 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
  }, [points]);

  const pctOf = useMemo(() => {
    const make = (values: number[]) => {
      const sortedValues = [...values].sort((a, b) => a - b);
      return (value: number) => {
        let n = 0;
        while (n < sortedValues.length && sortedValues[n]! <= value) n += 1;
        return Math.round((n / (sortedValues.length || 1)) * 100);
      };
    };
    return { x: make(points.map((point) => point.x)), y: make(points.map((point) => point.y)) };
  }, [points]);

  const highlightLeader = (id: string) => {
    if (slotIds.includes(id)) return;
    if (!idA) setIdA(id);
    else if (!idB) setIdB(id);
    else setIdC(id);
  };

  // O seletor de métrica mostra a métrica base; trocar de métrica mantém a leitura quando dá.
  const pickerValue = (key: string) => (key.includes("||") ? key : axisReadingOf(key).base);
  const keepReading = (current: string, next: string) => {
    if (next.includes("||") || current.includes("||")) return next;
    const { reading } = axisReadingOf(current);
    return reading !== "won" && readableMetrics.has(next) ? axisKeyFor(next, reading) : next;
  };

  const swapAxes = () => {
    setXKey(yKey);
    setYKey(xKey);
  };

  const persistSaved = (next: SavedScatterChart[]) => {
    setSavedCharts(writeSavedScatterCharts(leagueId, family, next));
  };

  const saveCurrentChart = () => {
    const entry: SavedScatterChart = {
      id: newSavedChartId(),
      xKey,
      yKey,
      xLabel,
      yLabel,
      athleteIds,
      savedAt: Date.now(),
      // Snapshot: o PDF sai com o pool pós-filtro de minutos/projeção/temporadas.
      points,
      avgX,
      avgY,
    };
    persistSaved([...savedCharts, entry]);
  };

  const removeSavedChart = (id: string) => {
    persistSaved(savedCharts.filter((chart) => chart.id !== id));
  };

  const optionsFor = (current: string) => {
    const taken = new Set(slotIds.filter((id) => id && id !== current));
    return poolPlayers.filter((player) => !taken.has(player.player_id));
  };

  const pickedSeasonsLabel = useMemo(
    () => [...pickedSeasons].sort((a, b) => Number(b) - Number(a)).join(" + "),
    [pickedSeasons],
  );

  // Projeção EB é um modelo de temporada única — não se aplica ao pool somado.
  useEffect(() => {
    if (multiSeason) setUseProjection(false);
  }, [multiSeason]);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set("a", idA);
    params.set("b", idB);
    params.set("c", idC);
    params.set("x", xKey);
    params.set("y", yKey);
    if (multiSeason) params.set("temporadas", [...pickedSeasons].sort((a, b) => Number(b) - Number(a)).join(","));
    const next = href(`/scatter/${family}?${params.toString()}`);
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== next) window.history.replaceState(window.history.state, "", next);
  }, [family, idA, idB, idC, xKey, yKey, href, multiSeason, pickedSeasons]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const fit = () => {
      // Altura real até o topo do workspace (topbar + contexto + barra de
      // salvos): o gráfico termina exatamente na base da viewport.
      const workspace = root.querySelector(".scatter-workspace");
      const top = workspace
        ? workspace.getBoundingClientRect().top + window.scrollY
        : (root.querySelector(".scout-topbar-wrap")?.getBoundingClientRect().height ?? 0);
      root.style.setProperty("--scatter-chrome", `${Math.ceil(top)}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    const topbar = root.querySelector(".scout-topbar-wrap");
    if (topbar) observer.observe(topbar);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  const positionTabs = (
    <PositionFamilyTabs active={family} hrefFor={(slug) => href(`/scatter/${slug}`)} />
  );

  if (seasonLoading) {
    return (
      <div className="scout-root scatter-root" ref={rootRef}>
        <ScoutTopbar active="scatter" subnav={positionTabs} />
        <div className="scout-empty">
          Carregando atletas{!isCurrentSeason ? ` da temporada ${season}` : ""}…
        </div>
      </div>
    );
  }

  if (archiveFailed) {
    return (
      <div className="scout-root scatter-root" ref={rootRef}>
        <ScoutTopbar active="scatter" subnav={positionTabs} />
        <div className="scout-empty">
          Não foi possível carregar os atletas de {season}.{" "}
          <button type="button" className="zag-v2-retry" onClick={retry}>
            Tentar de novo
          </button>
        </div>
      </div>
    );
  }

  if (!poolPlayers.length) {
    return (
      <div className="scout-root scatter-root" ref={rootRef}>
        <ScoutTopbar active="scatter" subnav={positionTabs} />
        <div className="scout-empty">Nenhum atleta disponível para {familyMeta.label.toLowerCase()}.</div>
      </div>
    );
  }

  const compareQuery = new URLSearchParams();
  if (selected[0]) compareQuery.set("a", selected[0].id);
  if (selected[1]) compareQuery.set("b", selected[1].id);

  return (
    <div className="scout-root scatter-root" ref={rootRef}>
      <ScoutTopbar active="scatter" subnav={positionTabs} />

      <main className="scatter-canvas">
        <section className="sc-toolbar" aria-label="Controles do gráfico">
          <div className="sc-toolbar-top">
            <div className="sc-toolbar-title">
              <h1>
                {familyMeta.label} <i aria-hidden>·</i> {leagueName} {season}
              </h1>
              <p className="sc-toolbar-meta">
                <span>
                  <b>{visiblePlayers.length}</b> de {poolPlayers.length} atletas
                </span>
                {minMinutes > 0 ? <span>mín. {minMinutes} min</span> : null}
                {multiSeason ? <span>temporadas {pickedSeasonsLabel}</span> : null}
              </p>
            </div>
            <ScatterSavedChartsBar
              family={family}
              players={poolPlayers}
              savedCharts={savedCharts}
              xKey={xKey}
              yKey={yKey}
              athleteIds={athleteIds}
              pickedSeasons={[...pickedSeasons]}
              onSave={saveCurrentChart}
              onRemove={removeSavedChart}
            />
          </div>

          <div className="sc-toolbar-controls">
            <div className="sc-toolbar-group">
              <div className="sc-seg sc-view-seg" role="tablist" aria-label="Tipo de visualização">
                {(
                  [
                    ["scatter", "fa-braille", "Dispersão"],
                    ["swarm", "fa-grip-lines", "Enxame na liga"],
                  ] as const
                ).map(([key, icon, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={view === key}
                    className={view === key ? "is-on" : ""}
                    onClick={() => setView(key)}
                  >
                    <i className={`fa-solid ${icon}`} aria-hidden /> {label}
                  </button>
                ))}
              </div>
            </div>

            <span className="sc-toolbar-divider" aria-hidden />

            <div className="sc-toolbar-group">
              <ScatterPresetGallery
                presets={presets}
                activeId={activePreset?.id ?? null}
                profile={profileFilter}
                onPick={applyPreset}
              />
            </div>

            <span className="sc-toolbar-divider" aria-hidden />

            <div className="sc-toolbar-group sc-toolbar-axes">
              <span className="scatter-axisbar-tag">X</span>
              <MetricAxisPicker
                bare
                axis="x"
                metrics={axisMetrics}
                groups={statSectionsForFamily(family)}
                value={pickerValue(xKey)}
                otherValue={pickerValue(yKey)}
                onChange={(next) => setXKey(keepReading(xKey, next))}
                onSwap={swapAxes}
              />
              <AxisReadingSwitch axisKey={xKey} readable={readableMetrics} onChange={setXKey} />
              <button
                type="button"
                className="axis-swap"
                onClick={swapAxes}
                title="Trocar eixos X e Y"
                aria-label="Trocar eixos X e Y"
              >
                ⇄
              </button>
              <span className="scatter-axisbar-tag">Y</span>
              <MetricAxisPicker
                bare
                axis="y"
                metrics={axisMetrics}
                groups={statSectionsForFamily(family)}
                value={pickerValue(yKey)}
                otherValue={pickerValue(xKey)}
                onChange={(next) => setYKey(keepReading(yKey, next))}
                onSwap={swapAxes}
              />
              <AxisReadingSwitch axisKey={yKey} readable={readableMetrics} onChange={setYKey} />
            </div>

            {profileOptions.length > 1 ? (
              <label className="sc-toolbar-profile">
                <span>Perfil</span>
                <select value={profileFilter ?? ""} onChange={(event) => setProfileFilter(event.target.value || null)}>
                  <option value="">Todos</option>
                  {profileOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {activePreset ? (
            <p className="sc-toolbar-hint">
              <i className={`fa-solid ${activePreset.icon}`} aria-hidden /> <b>{activePreset.title}:</b>{" "}
              {activePreset.question}
            </p>
          ) : null}
        </section>

        <div className="scatter-workspace">
          <aside className="scatter-rail" aria-label="Atletas em destaque">
            <section className="sc-panel scatter-panel scatter-athletes-panel">
              <header className="sc-panel-head">
                <div>
                  <p className="sc-eyebrow">Atletas</p>
                  <h2>{selected.length} de 3 em destaque</h2>
                </div>
              </header>
              <div className="sc-card-list">
                {([idA, idB, idC] as const).map((id, index) => {
                  const tone = TONES[index]!;
                  const player = poolPlayers.find((item) => item.player_id === id) ?? null;
                  const point = id ? points.find((item) => item.player_id === id) : undefined;
                  const setId = index === 0 ? setIdA : index === 1 ? setIdB : setIdC;
                  return (
                    <ScatterSlotCard
                      key={tone}
                      tone={tone}
                      ordinal={`${index + 1}º`}
                      player={player}
                      dossierHref={player ? dossierHrefFor(player) : undefined}
                      xShort={shortLabel(xLabel)}
                      yShort={shortLabel(yLabel)}
                      xVal={point?.x}
                      yVal={point?.y}
                      outOfFilter={Boolean(player && !point)}
                      avgX={avgX}
                      avgY={avgY}
                      xPct={point ? pctOf.x(point.x) : undefined}
                      yPct={point ? pctOf.y(point.y) : undefined}
                      options={optionsFor(id)}
                      onPick={setId}
                      onClear={() => setId("")}
                    />
                  );
                })}
              </div>
            </section>

            <details className="sc-panel scatter-panel scatter-axis-panel" open>
              <summary className="sc-panel-head">
                <div>
                  <p className="sc-eyebrow">Filtros</p>
                  <h2>Pool do gráfico</h2>
                </div>
                <span className="sc-note">
                  {visiblePlayers.length} de {poolPlayers.length}
                  <i className="fa-solid fa-chevron-down sc-summary-caret" aria-hidden />
                </span>
              </summary>

              <div className="scatter-controls scatter-controls-top">
                <label className="scatter-minutes">
                  <span>
                    Minutos mínimos <b>{minMinutes} min</b>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={maxMinutes}
                    step={90}
                    value={minMinutes}
                    onChange={(event) => {
                      setMinMinutesTouched(true);
                      setMinMinutes(Number(event.target.value));
                    }}
                    aria-label="Filtro de minutos mínimos"
                  />
                </label>
                {seasonOptions.length > 1 ? (
                  <div className="scatter-seasons">
                    <span className="scatter-seasons-label">Somar temporadas</span>
                    <div className="scatter-season-chips" role="group" aria-label="Temporadas somadas">
                      {seasonOptions.map((year) => {
                        const on = pickedSeasons.has(year);
                        const loading = rosterStatus[year] === "loading";
                        const failed = rosterStatus[year] === "error";
                        const lastOn = on && pickedSeasons.size === 1;
                        return (
                          <button
                            key={year}
                            type="button"
                            className={`scatter-season-chip${on ? " is-on" : ""}${failed ? " is-error" : ""}`}
                            aria-pressed={on}
                            disabled={lastOn || loading}
                            title={
                              failed
                                ? "Falha ao carregar — clique para tentar de novo"
                                : lastOn
                                  ? "Ao menos uma temporada fica marcada"
                                  : undefined
                            }
                            onClick={() => (failed ? retrySeason(year) : toggleSeason(year))}
                          >
                            {year}
                            {loading ? "…" : ""}
                          </button>
                        );
                      })}
                    </div>
                    {multiSeason ? (
                      <p className="scatter-seasons-note">
                        Quem jogou em mais de uma temporada entra com a média ponderada pelos
                        minutos de cada ano.
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {!multiSeason ? (
                  <>
                    <button
                      type="button"
                      className={`scatter-proj-toggle${useProjection ? " on" : ""}`}
                      onClick={() => setUseProjection((value) => !value)}
                      aria-pressed={useProjection}
                    >
                      <i className="fa-solid fa-chart-line" aria-hidden />{" "}
                      {useProjection ? "Projeção EB ativa" : "Projetar reservas (EB)"}
                    </button>
                    {useProjection ? (
                      <p className="scatter-proj-note">
                        {projectedCount} reserva(s) projetados por EB + histórico; titulares mantêm
                        o valor atual.
                        {unprojectedCount > 0
                          ? ` ${unprojectedCount} sem base para projetar (poucos minutos, sem histórico) ficam com o número real.`
                          : null}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>
            </details>
          </aside>

          <section className="scatter-map" aria-label="Mapa de dispersão">
            {view === "scatter" ? (
              <ScatterPlot
                quadrantLabels={activePreset?.quads}
                focusId={focusId}
                labelIds={leaders.slice(0, 5).map((row) => row.point.player_id)}
                points={points}
                avgX={avgX}
                avgY={avgY}
                highlights={highlights}
                xLabel={xLabel}
                yLabel={yLabel}
              />
            ) : view === "swarm" ? (
              <ScatterSwarm points={points} rows={swarmRows} highlights={highlights} onHighlight={highlightLeader} />
            ) : view === "ranking" ? (
              <ScatterRanking
                points={points}
                avgX={avgX}
                avgY={avgY}
                highlights={highlights}
                xLabel={xLabel}
                yLabel={yLabel}
                quads={activePreset?.quads}
                onHighlight={highlightLeader}
              />
            ) : (
              <ScatterQuadrants
                points={points}
                avgX={avgX}
                avgY={avgY}
                highlights={highlights}
                xLabel={xLabel}
                yLabel={yLabel}
                quads={activePreset?.quads}
                onHighlight={highlightLeader}
              />
            )}
          </section>
        </div>

        <details className="scatter-guide">
          <summary>
            <i className="fa-solid fa-circle-question" aria-hidden /> Primeira vez aqui? Como ler este gráfico
          </summary>
          <p>
            Cada ponto é um atleta da posição. Os eixos usam o número por 90 minutos. Se a métrica tem
            aproveitamento, entra o que deu certo: duelos e disputas vencidos, dribles com sucesso, passes,
            cruzamentos e finalizações certas. Sem eficiência, o eixo mostra o próprio dado, como condução
            progressiva e pré-assistências.
          </p>
          <p>
            Passe o mouse em um ponto para ver jogador, clube, valores e percentil. Clique para abrir o
            dossiê. Até três atletas podem ser destacados; cada cartão usa a mesma cor e forma (losango,
            círculo ou quadrado) do marcador no gráfico. As linhas tracejadas marcam a média do grupo.
            {multiSeason
              ? " Com temporadas somadas, o ponto reúne os anos marcados: atleta em mais de uma temporada entra com a média ponderada pelos minutos de cada ano."
              : ""}
          </p>
          <div className="scatter-links">
            <Link href={href(`/comparar/${family}?${compareQuery.toString()}`)}>Comparar atletas</Link>
            {selected.map((slot) => (
              <Link key={slot.id} href={href(`/posicao/${family}?atleta=${slot.id}`)}>
                Dossiê de {slot.player.name}
              </Link>
            ))}
          </div>
        </details>
      </main>
    </div>
  );
}

export function ScatterWithQuery(
  props: Omit<
    Props,
    | "initialA"
    | "initialB"
    | "initialC"
    | "initialSeasons"
    | "initialAName"
    | "initialANasc"
    | "initialBName"
    | "initialBNasc"
    | "initialCName"
    | "initialCNasc"
    | "initialX"
    | "initialY"
    | "randomAxes"
  >,
) {
  const search = useSearchParams();
  const nasc = (key: string) => {
    const value = Number(search.get(`${key}_nasc`));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  return (
    <ScatterClient
      {...props}
      initialSeasons={
        search
          .get("temporadas")
          ?.split(",")
          .map((value) => value.trim())
          .filter((value) => (BRASILEIRAO_SEASONS as readonly string[]).includes(value))
      }
      initialA={search.get("a") ?? undefined}
      initialB={search.get("b") ?? undefined}
      initialC={search.get("c") ?? undefined}
      initialAName={search.get("a_nome") ?? undefined}
      initialANasc={nasc("a")}
      initialBName={search.get("b_nome") ?? undefined}
      initialBNasc={nasc("b")}
      initialCName={search.get("c_nome") ?? undefined}
      initialCNasc={nasc("c")}
      initialX={search.get("x") ?? undefined}
      initialY={search.get("y") ?? undefined}
      randomAxes={search.get("eixos") === "aleatorio"}
    />
  );
}
