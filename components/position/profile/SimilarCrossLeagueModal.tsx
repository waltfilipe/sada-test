"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  PASS_DISTANCE_LABEL,
  POSITION_LABEL,
  GPS_LABEL,
  type SimilarDriver,
  type SimilarityFeatureOption,
  type SimilarityMode,
  type SimilarPlayerHit,
} from "@/lib/crossLeagueSimilarity";
import { BRASILEIRAO_LEAGUES, LEAGUES, leaguePath, type LeagueId } from "@/lib/leagues";
import { ESTADUAIS_LEAGUE_IDS } from "@/lib/estaduaisHub";
import { BRASILEIRAO_SEASONS, CURRENT_SEASON, withSeasonQuery } from "@/lib/seasons";
import { POSITION_FAMILIES } from "@/lib/positions";
import { playerInitials } from "@/lib/scoutTheme";
import type { PlayerProfile, PositionFamily } from "@/lib/types";
import type { AthleteSeasonRow } from "@/lib/athleteRows.server";
import { isPeerToken, PEER_PREFIX, type PeerLeague } from "@/lib/peerSite";
import { ClubLogo } from "@/components/ClubLogo";
import { PlayerPhoto } from "@/components/PlayerPhoto";

type Props = {
  player: PlayerProfile;
  family: PositionFamily;
  currentLeagueId: LeagueId;
  sourceLeague: LeagueId;
  sourceSeason: string;
  /** Mantido por compatibilidade — o cálculo agora roda sempre na API. */
  players?: PlayerProfile[];
  onClose: () => void;
};

type Reference = {
  league: LeagueId;
  season: string;
  player_id: string;
  family: PositionFamily;
  club: string;
  minutes: number;
  competition?: string | null;
};

const ESTADUAIS_TOKEN = "estaduais";
const MINUTE_OPTIONS = [300, 600, 900, 1500];
const RESULT_LIMIT = 12;
const CAREER_KEY = "career";

function hitKey(hit: SimilarPlayerHit): string {
  return hit.unit_key ?? `${hit.league}|${hit.season}|${hit.player_id}`;
}

/** "2023–2026 · 3 temp. · Série A, Série B" para candidatos agregados. */
function careerSpan(hit: SimilarPlayerHit): string | null {
  if (!hit.career) return null;
  const seasons = hit.career.seasons;
  const span = seasons.length > 1 ? `${seasons[0]}–${seasons[seasons.length - 1]}` : seasons[0] ?? "";
  const leagues = hit.career.leagues.map((l) => leagueName(l)).join(", ");
  return `${span} · ${hit.career.rows} temp. · ${leagues}`;
}

/** Nomes das ligas do outro site SADA (carregados pelo modal). */
const peerLeagueNames = new Map<string, string>();

function leagueName(id: string | undefined): string {
  if (!id) return "";
  if (isPeerToken(id)) return peerLeagueNames.get(id) ?? id.slice(PEER_PREFIX.length);
  return LEAGUES.find((l) => l.id === id)?.name ?? id;
}

function familyLabel(family: PositionFamily): string {
  return POSITION_FAMILIES.find((f) => f.key === family)?.label ?? family;
}

function scoreTone(value: number): string {
  if (value >= 75) return "is-high";
  if (value >= 55) return "is-mid";
  return "is-low";
}

function ChipToggle({
  on,
  onClick,
  children,
  title,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`sim2-chip${on ? " is-on" : ""}`}
      aria-pressed={on}
      onClick={onClick}
      title={title}
    >
      {children}
    </button>
  );
}

/** Caixinha do stat: percentil da referência e do candidato lado a lado. */
function DriverBox({
  driver,
  kind,
  refName,
  candName,
}: {
  driver: SimilarDriver;
  kind: "similar" | "different";
  refName: string;
  candName: string;
}) {
  const delta = driver.candidate - driver.source;
  const name = driver.detail ?? driver.label;
  const context = driver.detail ? `${driver.label} · ${driver.unit}` : driver.unit;
  const diffText =
    kind === "different" ? `${delta > 0 ? "+" : "−"}${Math.abs(delta)}` : Math.abs(delta) === 0 ? "=" : `±${Math.abs(delta)}`;
  return (
    <li className={`sim2-box is-${kind}${kind === "different" ? (delta > 0 ? " is-up" : " is-down") : ""}`} tabIndex={0}>
      <span className="sim2-box-label">
        {name}
        <small>{context}</small>
      </span>
      <span className="sim2-box-diff tabular">{diffText}</span>
      <div className="sim2-box-tip" role="tooltip">
        <strong>{name}</strong>
        <small>Percentil na própria liga · {context}</small>
        <div className="sim2-box-vals tabular">
          <span className="is-ref">
            <em>{refName}</em>
            <i style={{ width: `${Math.max(3, driver.source)}%` }} />
            <b>{driver.source}</b>
          </span>
          <span className="is-cand">
            <em>{candName}</em>
            <i style={{ width: `${Math.max(3, driver.candidate)}%` }} />
            <b>{driver.candidate}</b>
          </span>
        </div>
      </div>
    </li>
  );
}

const BOX_MIN = 150;
const BOX_GAP = 9.6;

function DriverBoxes({
  drivers,
  kind,
  refName,
  candName,
}: {
  drivers: SimilarDriver[];
  kind: "similar" | "different";
  refName: string;
  candName: string;
}) {
  // Colunas equilibradas pela largura real: 6 caixinhas que não cabem numa linha viram 3+3, não 5+1.
  const ref = useRef<HTMLUListElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const n = Math.max(drivers.length, 1);
  const perRow = width ? Math.max(1, Math.floor((width + BOX_GAP) / (BOX_MIN + BOX_GAP))) : n;
  const cols = Math.ceil(n / Math.ceil(n / perRow));
  return (
    <ul ref={ref} className="sim2-boxes" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {drivers.map((d) => (
        <DriverBox key={d.key} driver={d} kind={kind} refName={refName} candName={candName} />
      ))}
    </ul>
  );
}

function HitDetail({
  hit,
  reference,
  onClose,
}: {
  hit: SimilarPlayerHit;
  reference: { name: string; label: string };
  onClose: () => void;
}) {
  const family = hit.family ?? "zagueiros";
  const href = hit.league && !hit.site
    ? leaguePath(
        hit.league,
        withSeasonQuery(`/posicao/${family}?atleta=${encodeURIComponent(hit.player_id)}`, hit.season ?? CURRENT_SEASON),
      )
    : null;
  return (
    <div className="sim2-detail">
      <div className="sim2-detail-head">
        <span className="sim2-detail-photo">
          <PlayerPhoto
            src={hit.photo}
            alt=""
            fallback={<span className="sim2-photo-fallback">{playerInitials(hit.name)}</span>}
          />
        </span>
        <div className="sim2-detail-id">
          <strong>
            {hit.name}
            {hit.site ? <em className="sim2-site">{hit.site}</em> : null}
          </strong>
          <span>
            <ClubLogo club={hit.club} size={14} /> {hit.club} · {hit.competition ?? leagueName(hit.league)} {hit.season}
          </span>
          {careerSpan(hit) ? <span>Carreira no filtro: {careerSpan(hit)}</span> : null}
          <span>
            {hit.profile}
            {hit.birth_year ? ` · ${Number(hit.season ?? CURRENT_SEASON) - hit.birth_year} anos` : ""}
            {hit.minutes ? ` · ${hit.minutes} min` : ""}
          </span>
        </div>
        <div className="sim2-detail-side">
          <span className={`sim2-score ${scoreTone(hit.similarity)}`}>
            {hit.similarity}%<small>similar</small>
          </span>
          {hit.site ? (
            hit.external_url ? (
              <a href={hit.external_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm sim2-open">
                Abrir no {hit.site} <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden />
              </a>
            ) : null
          ) : href ? (
            <Link href={href} className="btn btn-ghost btn-sm sim2-open" onClick={onClose}>
              Abrir ficha <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden />
            </Link>
          ) : null}
        </div>
      </div>

      <div className="sim2-blocks">
        {hit.blocks.map((block) => (
          <div key={block.title} className={`sim2-block tone-${block.tone}`}>
            <div className="sim2-block-top">
              <span>{block.title}</span>
              <span className={`sim2-block-sim ${scoreTone(block.similarity)}`}>{block.similarity}%</span>
            </div>
          </div>
        ))}
      </div>

      {hit.drivers ? (
        <div className="sim2-drivers">
          <section className="sim2-drv-group is-similar">
            <div className="sim2-drv-head">
              <h5>
                <i className="fa-solid fa-equals" aria-hidden /> Onde mais se parecem
                <span className="sim2-drv-count">{hit.drivers.similar.length}</span>
              </h5>
              <span className="sim2-legend">diferença em percentis · passe o mouse para ver as barras</span>
            </div>
            <DriverBoxes drivers={hit.drivers.similar} kind="similar" refName={reference.name} candName={hit.name} />
          </section>
          <section className="sim2-drv-group is-different">
            <div className="sim2-drv-head">
              <h5>
                <i className="fa-solid fa-not-equal" aria-hidden /> Onde mais se diferenciam
                <span className="sim2-drv-count">{hit.drivers.different.length}</span>
              </h5>
              <span className="sim2-legend">+ = {hit.name} acima de {reference.name}</span>
            </div>
            {hit.drivers.different.length ? (
              <DriverBoxes drivers={hit.drivers.different} kind="different" refName={reference.name} candName={hit.name} />
            ) : (
              <p className="sim2-drv-empty">Nenhuma diferença acima de 15 percentis.</p>
            )}
          </section>
        </div>
      ) : null}

      {hit.coverage != null && hit.coverage < 100 ? (
        <p className="sim2-muted">
          Cobertura {hit.coverage}% — parte dos stats não existe para este atleta; a nota foi descontada.
        </p>
      ) : null}
    </div>
  );
}

export function SimilarCrossLeagueModal({
  player,
  family,
  currentLeagueId,
  sourceLeague,
  sourceSeason,
  onClose,
}: Props) {
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // ---- Referência (linha do atleta: liga + temporada) -----------------------
  const initialRef: Reference = useMemo(
    () => ({
      league: sourceLeague,
      season: sourceSeason,
      player_id: player.player_id,
      family,
      club: player.club,
      minutes: player.minutes,
      competition: player.competition ?? null,
    }),
    [sourceLeague, sourceSeason, player, family],
  );
  const [refRows, setRefRows] = useState<Reference[]>([initialRef]);
  const [refKey, setRefKey] = useState(`${initialRef.league}|${initialRef.season}|${initialRef.player_id}`);
  const isCareer = refKey === CAREER_KEY;
  const reference = isCareer
    ? initialRef
    : refRows.find((r) => `${r.league}|${r.season}|${r.player_id}` === refKey) ?? initialRef;
  /** Candidatos: uma linha por temporada, ou carreira somada no filtro. */
  const [groupMode, setGroupMode] = useState<"row" | "athlete">("row");

  useEffect(() => {
    const qs = new URLSearchParams();
    if (player.athlete_id) qs.set("athlete_id", player.athlete_id);
    else if (player.person_key) qs.set("person_key", player.person_key);
    else {
      qs.set("league", sourceLeague);
      qs.set("season", sourceSeason);
      qs.set("player_id", player.player_id);
    }
    let cancelled = false;
    fetch(`/api/athlete-rows?${qs}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { rows?: AthleteSeasonRow[] } | null) => {
        if (cancelled || !data?.rows?.length) return;
        const seen = new Set<string>();
        const rows: Reference[] = [initialRef];
        seen.add(`${initialRef.league}|${initialRef.season}|${initialRef.player_id}`);
        for (const row of data.rows) {
          const key = `${row.league}|${row.season}|${row.player_id}`;
          if (seen.has(key) || !row.family || row.minutes <= 0) continue;
          seen.add(key);
          rows.push({
            league: row.league as LeagueId,
            season: row.season,
            player_id: row.player_id,
            family: row.family,
            club: row.club,
            minutes: row.minutes,
            competition: row.competition,
          });
        }
        rows.sort((a, b) => b.season.localeCompare(a.season) || b.minutes - a.minutes);
        setRefRows(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [player.athlete_id, player.person_key, player.player_id, sourceLeague, sourceSeason, initialRef]);

  // ---- Configuração -----------------------------------------------------------
  const [targetFamily, setTargetFamily] = useState<PositionFamily>(family);
  const [mode, setMode] = useState<SimilarityMode>("nivel");
  const isEstadualSource = (ESTADUAIS_LEAGUE_IDS as readonly string[]).includes(currentLeagueId);
  const [targets, setTargets] = useState<ReadonlySet<string>>(
    () => new Set([isEstadualSource ? ESTADUAIS_TOKEN : currentLeagueId]),
  );
  const [seasons, setSeasons] = useState<ReadonlySet<string>>(() => new Set([CURRENT_SEASON]));
  // Ligas do outro site SADA (similares entre os sites).
  const [peer, setPeer] = useState<{ site: string; leagues: PeerLeague[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/similar-peer-leagues")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { site?: string; leagues?: PeerLeague[] } | null) => {
        if (cancelled || !data?.leagues?.length) return;
        for (const league of data.leagues) peerLeagueNames.set(`${PEER_PREFIX}${league.id}`, league.name);
        setPeer({ site: data.site ?? "", leagues: data.leagues });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const pickedPeer = peer ? peer.leagues.filter((l) => targets.has(`${PEER_PREFIX}${l.id}`)).length : 0;
  const [minMinutes, setMinMinutes] = useState(600);
  const [ageMin, setAgeMin] = useState("");
  const [ageMax, setAgeMax] = useState("");
  const [usePassDistance, setUsePassDistance] = useState(false);
  const [usePosition, setUsePosition] = useState(false);
  const [useGps, setUseGps] = useState(false);

  // Stats selecionáveis: todas as sub-métricas da posição alvo (Interceptações,
  // Rebatidas…), cada uma com a unidade (por 90 / %).
  const [features, setFeatures] = useState<SimilarityFeatureOption[]>([]);
  const [pickedFeatures, setPickedFeatures] = useState<ReadonlySet<string>>(new Set());
  /** Só volumes por 90 — tira eficiências, % e taxas do cálculo. */
  const [onlyPer90, setOnlyPer90] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({ family: targetFamily, league: reference.league, season: reference.season });
    fetch(`/api/similar-features?${qs}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { features?: SimilarityFeatureOption[] } | null) => {
        if (cancelled || !data?.features) return;
        setFeatures(data.features);
        setPickedFeatures(new Set(data.features.map((f) => f.id)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [targetFamily, reference.league, reference.season]);
  const effectiveFeatures = useMemo(
    () => features.filter((f) => pickedFeatures.has(f.id) && (!onlyPer90 || f.per90)),
    [features, pickedFeatures, onlyPer90],
  );
  const allPicked = features.length > 0 && effectiveFeatures.length === features.length;
  const featureSections = useMemo(() => {
    const sections: { title: string; tone: string; labels: { label: string; items: SimilarityFeatureOption[] }[] }[] = [];
    for (const f of features) {
      let section = sections.find((s) => s.title === f.section);
      if (!section) {
        section = { title: f.section, tone: f.tone, labels: [] };
        sections.push(section);
      }
      let group = section.labels.find((g) => g.label === f.label);
      if (!group) {
        group = { label: f.label, items: [] };
        section.labels.push(group);
      }
      group.items.push(f);
    }
    return sections;
  }, [features]);

  const toggleIn = (set: ReadonlySet<string>, value: string): Set<string> => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  // ---- Busca ----------------------------------------------------------------
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [matches, setMatches] = useState<SimilarPlayerHit[]>([]);
  const [poolSize, setPoolSize] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<string>("");

  const runSearch = useCallback(async () => {
    if (!targets.size || !seasons.size || (features.length > 0 && !effectiveFeatures.length)) return;
    setStatus("loading");
    const extras = [
      ...(usePassDistance ? [PASS_DISTANCE_LABEL] : []),
      ...(usePosition ? [POSITION_LABEL] : []),
      ...(useGps ? [GPS_LABEL] : []),
    ];
    const featureFilter = features.length && !allPicked ? effectiveFeatures.map((f) => f.id) : undefined;
    const metricLabels = extras.length ? extras : undefined;
    const params = new URLSearchParams({
      from: reference.league,
      to: [...targets].join(","),
      playerId: reference.player_id,
      family: targetFamily,
      limit: String(RESULT_LIMIT),
      mode,
      targetSeason: [...seasons].join(","),
      minMinutes: String(minMinutes),
    });
    if (reference.season !== CURRENT_SEASON) params.set("season", reference.season);
    if (isCareer) params.set("career", "1");
    params.set("group", groupMode);
    if (ageMin) params.set("ageMin", ageMin);
    if (ageMax) params.set("ageMax", ageMax);
    if (featureFilter?.length) params.set("features", featureFilter.join("|"));
    if (metricLabels?.length) {
      // Extras sem filtro de stats: manda todos os ids para manter os blocos do dossiê.
      if (!featureFilter && features.length) params.set("features", features.map((f) => f.id).join("|"));
      params.set("metrics", metricLabels.join("|"));
    }
    try {
      const res = await fetch(`/api/similar?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "request_failed");
      const hits: SimilarPlayerHit[] = data.matches ?? [];
      setMatches(hits);
      setPoolSize(data.pool_size ?? 0);
      setSelected(hits[0] ? hitKey(hits[0]) : null);
      const where = [...targets]
        .map((t) => (t === ESTADUAIS_TOKEN ? "Estaduais" : leagueName(t)))
        .join(", ");
      setLastQuery(
        `${isCareer ? "Carreira" : `${reference.season}`} vs ${
          groupMode === "athlete" ? "carreiras" : "temporadas"
        } · ${familyLabel(targetFamily)} · ${where} · ${[...seasons].sort().join(", ")} · ${
          mode === "estilo" ? "estilo" : "estilo + nível"
        }`,
      );
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }, [
    targets,
    seasons,
    features,
    effectiveFeatures,
    allPicked,
    usePassDistance,
    usePosition,
    useGps,
    reference,
    isCareer,
    groupMode,
    targetFamily,
    mode,
    minMinutes,
    ageMin,
    ageMax,
  ]);

  // Popovers do cabeçalho (estaduais, stats) fecham ao clicar fora.
  const configRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const root = configRef.current;
      if (!root) return;
      for (const pop of root.querySelectorAll<HTMLDetailsElement>("details.sim2-pop[open]")) {
        if (!pop.contains(event.target as Node)) pop.open = false;
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // Primeira busca automática com os padrões.
  const autoRan = useRef(false);
  useEffect(() => {
    if (!mounted || autoRan.current) return;
    autoRan.current = true;
    void runSearch();
  }, [mounted, runSearch]);

  useEffect(() => {
    setMounted(true);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!mounted) return null;

  const selectedHit = matches.find((m) => hitKey(m) === selected) ?? null;
  const crossFamily = targetFamily !== reference.family;
  // Carreira usa as temporadas na posição alvo; sem nenhuma, todas (comparação cruzada).
  const inFamily = refRows.filter((r) => r.family === targetFamily && r.minutes >= 90);
  const careerRows = inFamily.length ? inFamily : refRows;
  const careerFamilyLabel = inFamily.length ? targetFamily : initialRef.family;
  const careerSeasons = [...new Set(careerRows.map((r) => r.season))].sort();
  const groupHint =
    (groupMode === "athlete"
      ? "Carreiras: cada candidato vira a média das temporadas dele nas competições e anos marcados (percentil de cada temporada na própria liga, ponderado por minutos)."
      : "Temporadas: cada temporada de cada candidato entra separada — o mesmo atleta pode aparecer em anos diferentes.") +
    (isCareer ? " A referência é a carreira toda dele, do mesmo jeito." : "");
  const modeHint =
    mode === "nivel"
      ? "Estilo + nível: mesmos percentis — joga do mesmo jeito e no mesmo patamar dentro da própria liga."
      : "Só estilo: mesmo desenho de jogo, ignorando o patamar — acha versões mais fracas ou mais fortes do mesmo perfil.";
  const crossFamilyHint = crossFamily
    ? `Comparação cruzada: entram só os stats de ${familyLabel(targetFamily)} que o atleta também tem, com percentis contra ${familyLabel(targetFamily).toLowerCase()} da liga dele.`
    : undefined;
  const pickedEstaduais = targets.has(ESTADUAIS_TOKEN)
    ? 0
    : ESTADUAIS_LEAGUE_IDS.filter((id) => targets.has(id)).length;
  const refLabel = isCareer
    ? `carreira ${careerSeasons[0]}–${careerSeasons[careerSeasons.length - 1]}`
    : `${leagueName(reference.league)} ${reference.season}`;

  return createPortal(
    <div className="stat-window-backdrop" onClick={onClose}>
      <div
        className="stat-window sim2-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Atletas similares a ${player.name}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="stat-window-head">
          <h3>Atletas similares</h3>
          <button type="button" className="stat-window-close" onClick={onClose} aria-label="Fechar">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </header>

        <div className="sim2-layout">
          {/* ---------------- Configuração ---------------- */}
          <aside className="sim2-config" ref={configRef}>
            <div className="sim2-toolbar">
              <section className="sim2-ref">
                <span className="sim2-ref-photo">
                  <PlayerPhoto
                    src={player.transfermarkt?.photo}
                    alt=""
                    fallback={<span className="sim2-photo-fallback">{playerInitials(player.name)}</span>}
                  />
                </span>
                <div className="sim2-ref-body">
                  <strong>
                    {player.name}
                    <small>
                      {reference.club} · {familyLabel(reference.family)}
                    </small>
                  </strong>
                  <select
                    className="sim2-ref-select"
                    aria-label="Temporada de referência"
                    value={refKey}
                    onChange={(e) => {
                      const value = e.target.value;
                      setRefKey(value);
                      if (value === CAREER_KEY) {
                        setTargetFamily(initialRef.family);
                        setGroupMode("athlete");
                        return;
                      }
                      setGroupMode("row");
                      const row = refRows.find((r) => `${r.league}|${r.season}|${r.player_id}` === value);
                      if (row) setTargetFamily(row.family);
                    }}
                  >
                    {refRows.length > 1 ? (
                      <option value={CAREER_KEY}>
                        Carreira toda ({careerRows.length} temp. como {familyLabel(careerFamilyLabel)} ·{" "}
                        {careerRows.reduce((s, r) => s + r.minutes, 0)} min)
                      </option>
                    ) : null}
                    {refRows.map((row) => (
                      <option key={`${row.league}|${row.season}|${row.player_id}`} value={`${row.league}|${row.season}|${row.player_id}`}>
                        {row.season} · {row.competition ?? leagueName(row.league)} · {row.club} ({row.minutes} min)
                      </option>
                    ))}
                  </select>
                </div>
              </section>

              <label className="sim2-ctl sim2-ctl-family" title={crossFamilyHint}>
                <span className="sim2-label">Comparar como</span>
                <select value={targetFamily} onChange={(e) => setTargetFamily(e.target.value as typeof targetFamily)}>
                  {POSITION_FAMILIES.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                      {f.key === reference.family ? " (posição dele)" : ""}
                    </option>
                  ))}
                </select>
              </label>

              <div className="sim2-ctl" title={groupHint}>
                <span className="sim2-label">
                  Comparar com <i className="fa-regular fa-circle-question" aria-hidden />
                </span>
                <div className="sim2-segment">
                  <button type="button" className={groupMode === "row" ? "is-on" : ""} onClick={() => setGroupMode("row")}>
                    Temporadas
                  </button>
                  <button
                    type="button"
                    className={groupMode === "athlete" ? "is-on" : ""}
                    onClick={() => setGroupMode("athlete")}
                  >
                    Carreiras
                  </button>
                </div>
              </div>

              <div className="sim2-ctl" title={modeHint}>
                <span className="sim2-label">
                  Parecido em <i className="fa-regular fa-circle-question" aria-hidden />
                </span>
                <div className="sim2-segment">
                  <button type="button" className={mode === "nivel" ? "is-on" : ""} onClick={() => setMode("nivel")}>
                    Estilo + nível
                  </button>
                  <button type="button" className={mode === "estilo" ? "is-on" : ""} onClick={() => setMode("estilo")}>
                    Só estilo
                  </button>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary sim2-run"
                disabled={
                  !targets.size || !seasons.size || (features.length > 0 && !effectiveFeatures.length) || status === "loading"
                }
                onClick={() => void runSearch()}
              >
                {status === "loading" ? "Calculando…" : "Buscar similares"}
                <i className="fa-solid fa-magnifying-glass" aria-hidden />
              </button>
            </div>

            <div className="sim2-toolbar">
              <div className="sim2-ctl">
                <span className="sim2-label">Onde buscar</span>
                <div className="sim2-chips">
                  {BRASILEIRAO_LEAGUES.map((league) => (
                    <ChipToggle
                      key={league.id}
                      on={targets.has(league.id)}
                      onClick={() => setTargets((prev) => toggleIn(prev, league.id))}
                    >
                      {league.name}
                    </ChipToggle>
                  ))}
                  <details className="sim2-pop">
                    <summary
                      className={`sim2-chip sim2-pop-btn${
                        targets.has(ESTADUAIS_TOKEN) || pickedEstaduais ? " is-on" : ""
                      }`}
                    >
                      {targets.has(ESTADUAIS_TOKEN)
                        ? "Estaduais (todos)"
                        : pickedEstaduais
                          ? `Estaduais (${pickedEstaduais})`
                          : "Estaduais"}{" "}
                      <i className="fa-solid fa-chevron-down" aria-hidden />
                    </summary>
                    <div className="sim2-pop-panel">
                      <div className="sim2-pop-top">
                        <span className="sim2-label">Estaduais</span>
                        <ChipToggle
                          on={targets.has(ESTADUAIS_TOKEN)}
                          onClick={() =>
                            setTargets((prev) => {
                              const next = new Set(prev);
                              for (const id of ESTADUAIS_LEAGUE_IDS) next.delete(id);
                              if (prev.has(ESTADUAIS_TOKEN)) next.delete(ESTADUAIS_TOKEN);
                              else next.add(ESTADUAIS_TOKEN);
                              return next;
                            })
                          }
                        >
                          Todos os estaduais
                        </ChipToggle>
                      </div>
                      <div className="sim2-chips">
                        {ESTADUAIS_LEAGUE_IDS.map((id) => (
                          <ChipToggle
                            key={id}
                            on={targets.has(id) || targets.has(ESTADUAIS_TOKEN)}
                            onClick={() =>
                              setTargets((prev) => {
                                const next = new Set(prev);
                                if (next.has(ESTADUAIS_TOKEN)) {
                                  next.delete(ESTADUAIS_TOKEN);
                                  for (const other of ESTADUAIS_LEAGUE_IDS) if (other !== id) next.add(other);
                                  return next;
                                }
                                return toggleIn(prev, id);
                              })
                            }
                          >
                            {leagueName(id)}
                          </ChipToggle>
                        ))}
                      </div>
                    </div>
                  </details>
                  {peer ? (
                    <details className="sim2-pop">
                      <summary className={`sim2-chip sim2-pop-btn${pickedPeer ? " is-on" : ""}`}>
                        {pickedPeer ? `${peer.site} (${pickedPeer})` : peer.site}{" "}
                        <i className="fa-solid fa-chevron-down" aria-hidden />
                      </summary>
                      <div className="sim2-pop-panel">
                        {[...new Set(peer.leagues.map((l) => l.group))].map((group) => (
                          <div key={group} className="sim2-pop-group">
                            <span className="sim2-label">{group}</span>
                            <div className="sim2-chips">
                              {peer.leagues
                                .filter((l) => l.group === group)
                                .map((l) => (
                                  <ChipToggle
                                    key={l.id}
                                    on={targets.has(`${PEER_PREFIX}${l.id}`)}
                                    onClick={() => setTargets((prev) => toggleIn(prev, `${PEER_PREFIX}${l.id}`))}
                                  >
                                    {l.name.startsWith(`${group} · `) ? l.name.slice(group.length + 3) : l.name}
                                  </ChipToggle>
                                ))}
                            </div>
                          </div>
                        ))}
                        <p className="sim2-muted sim2-pop-note">
                          Atletas do {peer.site}: percentis na própria liga, mesma régua. A ficha abre no outro site.
                        </p>
                      </div>
                    </details>
                  ) : null}
                </div>
              </div>

              <div className="sim2-ctl">
                <span className="sim2-label">Temporadas</span>
                <div className="sim2-chips">
                  {[...BRASILEIRAO_SEASONS].reverse().map((year) => (
                    <ChipToggle key={year} on={seasons.has(year)} onClick={() => setSeasons((prev) => toggleIn(prev, year))}>
                      {year}
                    </ChipToggle>
                  ))}
                </div>
              </div>

              <label className="sim2-ctl sim2-ctl-min">
                <span className="sim2-label">Minutos mín.</span>
                <select value={minMinutes} onChange={(e) => setMinMinutes(Number(e.target.value))}>
                  {MINUTE_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <div className="sim2-ctl sim2-ctl-age">
                <span className="sim2-label">Idade</span>
                <div className="sim2-range">
                  <input
                    type="number"
                    min={15}
                    max={45}
                    value={ageMin}
                    placeholder="de"
                    aria-label="Idade mínima"
                    onChange={(e) => setAgeMin(e.target.value)}
                  />
                  <span>–</span>
                  <input
                    type="number"
                    min={15}
                    max={45}
                    value={ageMax}
                    placeholder="até"
                    aria-label="Idade máxima"
                    onChange={(e) => setAgeMax(e.target.value)}
                  />
                </div>
              </div>

              <div className="sim2-ctl">
                <span className="sim2-label">Stats no cálculo</span>
                <div className="sim2-stats-ctl">
                <button
                  type="button"
                  className={`sim2-chip sim2-per90${onlyPer90 ? " is-on" : ""}`}
                  aria-pressed={onlyPer90}
                  title="Só volumes por 90: eficiências, percentuais e taxas ficam fora do cálculo."
                  onClick={() => setOnlyPer90((v) => !v)}
                >
                  <i className={`fa-solid ${onlyPer90 ? "fa-square-check" : "fa-square"}`} aria-hidden /> Só por 90
                </button>
                <details className="sim2-pop sim2-pop-right">
                  <summary className="sim2-pop-btn sim2-pop-field">
                    {allPicked || !features.length ? "Todos" : `${effectiveFeatures.length} de ${features.length}`}
                    {usePassDistance || usePosition || useGps
                      ? ` + ${Number(usePassDistance) + Number(usePosition) + Number(useGps)} extra`
                      : ""}
                    <i className="fa-solid fa-chevron-down" aria-hidden />
                  </summary>
                  <div className="sim2-pop-panel sim2-stats-panel">
                    <div className="sim2-pop-top">
                      <span className="sim2-label">Stats no cálculo</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          setPickedFeatures(
                            pickedFeatures.size === features.length ? new Set() : new Set(features.map((f) => f.id)),
                          )
                        }
                      >
                        {pickedFeatures.size === features.length ? "Limpar seleção" : "Todos os stats"}
                      </button>
                    </div>
                    <div className="sim2-stats-grid">
                      {featureSections.map((section) => (
                        <div key={section.title} className={`sim2-metric-group tone-${section.tone}`}>
                          <span>{section.title}</span>
                          {section.labels.map((group) => {
                            const grouped = group.items.length > 1 || group.items.some((f) => f.detail);
                            return (
                              <div key={group.label} className="sim2-feature-group">
                                {grouped ? <small className="sim2-feature-label">{group.label}</small> : null}
                                <div className="sim2-chips">
                                  {group.items.map((f) => {
                                    const disabled = onlyPer90 && !f.per90;
                                    return (
                                      <button
                                        key={f.id}
                                        type="button"
                                        className={`sim2-chip${pickedFeatures.has(f.id) && !disabled ? " is-on" : ""}${
                                          disabled ? " is-disabled" : ""
                                        }`}
                                        aria-pressed={pickedFeatures.has(f.id) && !disabled}
                                        disabled={disabled}
                                        title={disabled ? "Fora do cálculo em 'Só por 90'" : f.unit}
                                        onClick={() => setPickedFeatures((prev) => toggleIn(prev, f.id))}
                                      >
                                        {grouped ? f.detail ?? (f.per90 ? "volume" : "eficiência") : f.label}
                                        <small className="sim2-chip-unit">{f.unit}</small>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                      <div className="sim2-metric-group">
                        <span>Extras</span>
                        <div className="sim2-chips">
                          <ChipToggle on={usePassDistance} onClick={() => setUsePassDistance((v) => !v)}>
                            Distância de passe
                          </ChipToggle>
                          <ChipToggle
                            on={usePosition}
                            onClick={() => setUsePosition((v) => !v)}
                            title="Avanço médio, % no terço final, % por dentro e abertura (heatmap SofaScore). Só atletas com heatmap."
                          >
                            Posicionamento (heatmap)
                          </ChipToggle>
                          <ChipToggle
                            on={useGps}
                            onClick={() => setUseGps((v) => !v)}
                            title="Distância, corrida, alta intensidade e sprints por 90, velocidade máxima e máxima média (GPS SofaScore, 270+ min). Só atletas com GPS; sem GPS na referência, o extra fica sem efeito."
                          >
                            Físico (GPS)
                          </ChipToggle>
                        </div>
                      </div>
                    </div>
                  </div>
                </details>
                </div>
              </div>
            </div>
            {crossFamily ? <p className="sim2-hint sim2-cross-hint">{crossFamilyHint}</p> : null}
          </aside>

          {/* ---------------- Resultados ---------------- */}
          <section className="sim2-results">
            <div className="sim2-results-head">
              <span>{lastQuery || "Resultados"}</span>
              {status === "done" ? <small>{poolSize} atletas no pool</small> : null}
            </div>

            {status === "loading" ? <p className="sim2-muted">Calculando…</p> : null}
            {status === "error" ? (
              <p className="sim2-muted">Não foi possível calcular similares. Tente de novo.</p>
            ) : null}
            {status === "done" && !matches.length ? (
              <p className="sim2-muted">
                Nenhum atleta encontrado — confira se as competições têm as temporadas escolhidas e o filtro de minutos.
              </p>
            ) : null}

            {matches.length && status !== "loading" ? (
              <div className="sim2-split">
                <ol className="sim2-list">
                  {matches.map((hit, index) => {
                    const key = hitKey(hit);
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          className={`sim2-row${selected === key ? " is-selected" : ""}`}
                          onClick={() => setSelected(key)}
                        >
                          <span className="sim2-rank">{index + 1}</span>
                          <span className="sim2-row-photo">
                            <PlayerPhoto
                              src={hit.photo}
                              alt=""
                              fallback={<span className="sim2-photo-fallback">{playerInitials(hit.name)}</span>}
                            />
                          </span>
                          <span className="sim2-row-id">
                            <strong>
                              {hit.name}
                              {hit.site ? <em className="sim2-site">{hit.site}</em> : null}
                            </strong>
                            <span>
                              {careerSpan(hit) ?? `${hit.club} · ${hit.competition ?? leagueName(hit.league)} ${hit.season}`}
                            </span>
                            <span>
                              {hit.profile}
                              {hit.birth_year ? ` · ${Number(hit.season ?? CURRENT_SEASON) - hit.birth_year}a` : ""}
                              {hit.minutes ? ` · ${hit.minutes}'` : ""}
                            </span>
                          </span>
                          <span className={`sim2-row-score ${scoreTone(hit.similarity)}`}>{hit.similarity}%</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
                {selectedHit ? (
                  <HitDetail hit={selectedHit} reference={{ name: player.name, label: refLabel }} onClose={onClose} />
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
