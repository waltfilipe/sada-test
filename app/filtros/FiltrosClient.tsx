"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSeasonRoster } from "@/hooks/useSeasonRoster";
import { BadgeFilterBox } from "@/components/filters/BadgeFilterBox";
import { PlayerResultRow } from "@/components/filters/PlayerResultRow";
import { RangeSlider } from "@/components/filters/RangeSlider";
import { StatFilterBox, type StatFilterSpec } from "@/components/filters/StatFilterBox";
import { useLeague } from "@/components/LeagueProvider";
import { ScoutTopbar } from "@/components/ScoutTopbar";
import { formatFoot } from "@/lib/feet";
import {
  isContractFilter,
  isMarketFilter,
  saveFilters,
  takeFiltersReturn,
  type ContractFilter,
  type MarketFilter,
} from "@/lib/filterSession";
import { archetypesForFamily } from "@/lib/clusterMeta";
import { POSITION_FAMILIES } from "@/lib/positions";
import { badgeCatalogForFamily } from "@/lib/statBadges";
import { positionRating, profileTone } from "@/lib/scoutUi";
import { SHOW_RATINGS } from "@/lib/ratingDisplay";
import type { PlayerSearchRow, PositionFamily, SiteMeta } from "@/lib/types";

const CURRENT_YEAR = new Date().getFullYear();
const FEET = ["all", "Destro", "Canhoto", "Ambidestro"] as const;

const SORTS = [
  { key: "destaque", label: "Destaque" },
  { key: "minutes", label: "Mais minutos" },
  { key: "age", label: "Mais jovem" },
  { key: "name", label: "Nome (A–Z)" },
] as const;

const BASE_STATS = [
  ...(SHOW_RATINGS ? ([{ key: "rating", label: "Nota" }] as const) : []),
  { key: "goals", label: "Gols" },
  { key: "assists", label: "Assistências" },
] as const;

/** Scatter axes already stored on each athlete, so the filter list can rank by a stat. */
const FAMILY_STATS: Record<PositionFamily, { key: string; label: string }[]> = {
  zagueiros: [
    { key: "duelos_def", label: "Duelos defensivos" },
    { key: "intervencoes", label: "Intervenções" },
    { key: "duelo_ar", label: "Duelo aéreo" },
    { key: "passes_prog", label: "Passes progressivos" },
    { key: "contencao", label: "Contenção" },
    { key: "construcao", label: "Construção" },
    { key: "ofensividade", label: "Ofensividade" },
    { key: "confrontos_of", label: "Confrontos ofensivos" },
  ],
  laterais: [
    { key: "cruzamentos", label: "Cruzamentos" },
    { key: "progressao", label: "Progressão" },
    { key: "xa", label: "xA" },
    { key: "duelos_def", label: "Duelos defensivos" },
    { key: "construcao", label: "Construção" },
  ],
  "meio-campistas": [
    { key: "finalizacao", label: "Finalizações" },
    { key: "progressao", label: "Progressão" },
    { key: "xa", label: "xA" },
    { key: "duelos_def", label: "Duelos defensivos" },
    { key: "construcao", label: "Construção" },
  ],
  extremos: [
    { key: "dribles", label: "Dribles" },
    { key: "xa", label: "xA" },
    { key: "progressao", label: "Progressão" },
    { key: "cruzamentos", label: "Cruzamentos" },
    { key: "toques_area", label: "Toques na área" },
  ],
  atacantes: [
    { key: "finalizacao", label: "Finalizações" },
    { key: "toques_area", label: "Toques na área" },
    { key: "progressao", label: "Progressão" },
  ],
};

const CONTRACT_BANDS: { key: Exclude<ContractFilter, "all">; label: string }[] = [
  { key: "lt6", label: "Menos de 6 meses" },
  { key: "lt12", label: "Menos de 1 ano" },
  { key: "gte12", label: "1 ano ou mais" },
  { key: "none", label: "Sem data" },
];

const MARKET_BANDS: { key: Exclude<MarketFilter, "all">; label: string }[] = [
  { key: "lt500k", label: "Até €500 mil" },
  { key: "500k-2m", label: "€500 mil – €2 mi" },
  { key: "2m-6m", label: "€2 mi – €6 mi" },
  { key: "gte6m", label: "€6 mi ou mais" },
  { key: "none", label: "Sem valor" },
];

function monthsRemaining(iso?: string | null): number | null {
  if (!iso) return null;
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month) return null;
  const end = new Date(year, month - 1, day || 1);
  const now = new Date();
  let months = (end.getFullYear() - now.getFullYear()) * 12 + (end.getMonth() - now.getMonth());
  if (end.getDate() < now.getDate()) months -= 1;
  return Math.max(0, months);
}

function matchesContract(iso: string | null | undefined, band: ContractFilter) {
  if (band === "all") return true;
  const months = monthsRemaining(iso);
  if (band === "none") return months == null;
  if (months == null) return false;
  if (band === "lt6") return months < 6;
  if (band === "lt12") return months < 12;
  return months >= 12;
}

function matchesMarket(eur: number | null | undefined, band: MarketFilter) {
  if (band === "all") return true;
  if (band === "none") return eur == null;
  if (eur == null) return false;
  if (band === "lt500k") return eur <= 500_000;
  if (band === "500k-2m") return eur > 500_000 && eur <= 2_000_000;
  if (band === "2m-6m") return eur > 2_000_000 && eur <= 6_000_000;
  return eur > 6_000_000;
}

type SortKey = string;

function statSortValue(player: PlayerSearchRow, key: string): number {
  if (key === "rating") return player.rating;
  if (key === "goals") return player.goals;
  if (key === "assists") return player.assists;
  return player.scatter?.[key] ?? Number.NEGATIVE_INFINITY;
}
type Range = [number, number];
type Origin = "all" | "br" | "out";

function sameRange(a: Range, b: Range) {
  return a[0] === b[0] && a[1] === b[1];
}

type Props = {
  meta: SiteMeta;
  players: PlayerSearchRow[];
};

export function FiltrosClient({ meta, players: initialPlayers }: Props) {
  const { leagueId } = useLeague();
  // Static props always carry the current season; in ?temporada=YYYY the rows
  // are fetched client-side, so the filter bounds wait for the archive roster.
  const { players, season, isCurrentSeason, seasonLoading, archiveFailed, retry } =
    useSeasonRoster<PlayerSearchRow>({
      initial: initialPlayers,
      scope: "all",
      resource: "search-rows",
    });
  const bounds = useMemo(() => {
    if (!players.length) {
      return { height: [0, 0] as Range, age: [0, 0] as Range, minutes: [0, 0] as Range };
    }
    const heights = players.map((p) => p.height).filter((value): value is number => !!value);
    const years = players.map((p) => p.birth_year).filter((value): value is number => !!value);
    const minutes = players.map((p) => p.minutes);

    return {
      height: [Math.min(...heights), Math.max(...heights)] as Range,
      age: [CURRENT_YEAR - Math.max(...years), CURRENT_YEAR - Math.min(...years)] as Range,
      minutes: [0, Math.max(...minutes)] as Range,
    };
  }, [players]);

  const ageBounds = bounds.age;

  const [family, setFamily] = useState<PositionFamily>("zagueiros");
  const [query, setQuery] = useState("");
  const [club, setClub] = useState("all");
  const [origin, setOrigin] = useState<Origin>("all");
  const [foot, setFoot] = useState<string>("all");
  const [profiles, setProfiles] = useState<string[]>([]);
  const [badges, setBadges] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("destaque");
  const [age, setAge] = useState<Range>(ageBounds);
  const [height, setHeight] = useState<Range>(bounds.height);
  const [minutes, setMinutes] = useState<Range>(bounds.minutes);
  const [contract, setContract] = useState<ContractFilter>("all");
  const [market, setMarket] = useState<MarketFilter>("all");
  const [statRanges, setStatRanges] = useState<Record<string, Range>>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = takeFiltersReturn(leagueId);
    if (saved && POSITION_FAMILIES.some((item) => item.key === saved.family)) {
      setFamily(saved.family as PositionFamily);
      setQuery(saved.query ?? "");
      setClub(saved.club ?? "all");
      setOrigin(saved.origin ?? "all");
      setFoot(saved.foot ?? "all");
      setProfiles(saved.profiles ?? []);
      setBadges(saved.badges ?? []);
      setSort(saved.sort ?? "destaque");
      if (saved.age) setAge(saved.age);
      if (saved.height) setHeight(saved.height);
      if (saved.minutes) setMinutes(saved.minutes);
      if (isContractFilter(saved.contract)) setContract(saved.contract);
      if (isMarketFilter(saved.market)) setMarket(saved.market);
      if (saved.stats) setStatRanges(saved.stats);
    }
    setReady(true);
  }, [leagueId]);

  // Sliders start as [0,0] while the roster is empty (SSR / archive fetch). On
  // the first non-empty roster, expand that sentinel and clamp restored values;
  // when the roster swaps (?temporada) reset to the new bounds entirely.
  const loadedRoster = useRef<typeof players | null>(null);
  useEffect(() => {
    if (!players.length || loadedRoster.current === players) return;
    const swapped = loadedRoster.current !== null;
    loadedRoster.current = players;
    if (swapped) {
      setAge(bounds.age);
      setHeight(bounds.height);
      setMinutes(bounds.minutes);
      setStatRanges({});
      return;
    }
    const fix = (current: Range, range: Range): Range => {
      if (sameRange(current, [0, 0] as Range) && !sameRange(range, [0, 0] as Range)) return range;
      const next: Range = [Math.max(current[0], range[0]), Math.min(current[1], range[1])];
      if (next[0] > next[1]) return range;
      return sameRange(current, next) ? current : next;
    };
    setAge((current) => fix(current, bounds.age));
    setHeight((current) => fix(current, bounds.height));
    setMinutes((current) => fix(current, bounds.minutes));
  }, [players, bounds]);

  useEffect(() => {
    if (!sort.startsWith("stat:")) return;
    const key = sort.slice(5);
    const allowed = new Set<string>([
      ...BASE_STATS.map((item) => item.key),
      ...FAMILY_STATS[family].map((item) => item.key),
    ]);
    if (!allowed.has(key)) setSort("destaque");
  }, [family, sort]);

  useEffect(() => {
    if (!ready) return;
    saveFilters(leagueId, {
      family,
      query,
      club,
      origin,
      foot,
      profiles,
      badges,
      sort,
      age,
      height,
      minutes,
      contract,
      market,
      stats: statRanges,
    });
  }, [ready, leagueId, family, query, club, origin, foot, profiles, badges, sort, age, height, minutes, contract, market, statRanges]);

  const familyMeta = meta.families.find((item) => item.key === family)!;
  const profileOptions = useMemo(() => archetypesForFamily(family), [family]);
  const badgeOptions = useMemo(() => badgeCatalogForFamily(family), [family]);

  // Stat catalog for the family pool (bounds ignore other filters so sliders
  // stay stable while results narrow). Keys keep dossier (aspect) order.
  const statCatalog = useMemo<StatFilterSpec[]>(() => {
    const order: string[] = [];
    const boundsMap = new Map<string, Range>();
    for (const player of players) {
      if (player.position_family !== family || !player.stats) continue;
      for (const [key, value] of Object.entries(player.stats)) {
        const current = boundsMap.get(key);
        if (!current) {
          boundsMap.set(key, [value, value]);
          order.push(key);
        } else {
          current[0] = Math.min(current[0], value);
          current[1] = Math.max(current[1], value);
        }
      }
    }
    return order
      .map((key) => ({ key, min: boundsMap.get(key)![0], max: boundsMap.get(key)![1] }))
      .filter((stat) => stat.max > stat.min);
  }, [players, family]);

  const statBounds = useMemo(
    () => new Map(statCatalog.map((stat) => [stat.key, [stat.min, stat.max] as Range])),
    [statCatalog],
  );

  const setStatRange = (key: string, value: Range | null) => {
    setStatRanges((current) => {
      const next = { ...current };
      if (value == null) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  const clubs = useMemo(() => {
    const set = new Set<string>();
    for (const player of players) {
      if (player.position_family === family) set.add(player.club);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [players, family]);

  const resetAll = () => {
    setQuery("");
    setClub("all");
    setOrigin("all");
    setFoot("all");
    setProfiles([]);
    setBadges([]);
    setAge(ageBounds);
    setHeight(bounds.height);
    setMinutes(bounds.minutes);
    setContract("all");
    setMarket("all");
    setStatRanges({});
  };

  const toggleProfile = (profile: string) => {
    setProfiles((current) =>
      current.includes(profile) ? current.filter((item) => item !== profile) : [...current, profile],
    );
  };

  const toggleBadge = (key: string) => {
    setBadges((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  };

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();

    const rows = players.filter((player) => {
      if (player.position_family !== family) return false;
      if (club !== "all" && player.club !== club) return false;
      if (origin === "br" && player.nationality !== "Brazil") return false;
      if (origin === "out" && player.nationality === "Brazil") return false;
      if (foot !== "all" && formatFoot(player.foot) !== foot) return false;
      const selectedProfiles = profiles.filter((item) => profileOptions.includes(item));
      if (selectedProfiles.length && !selectedProfiles.includes(player.profile)) return false;
      if (badges.length && !badges.every((key) => player.badges.includes(key))) return false;

      if (q && !player.name.toLowerCase().includes(q) && !player.club.toLowerCase().includes(q)) {
        return false;
      }

      if (player.minutes < minutes[0] || player.minutes > minutes[1]) return false;
      if (player.height && (player.height < height[0] || player.height > height[1])) return false;

      if (player.birth_year != null) {
        const playerAge = CURRENT_YEAR - player.birth_year;
        if (playerAge < age[0] || playerAge > age[1]) return false;
      }

      if (!matchesContract(player.transfermarkt?.contract_until, contract)) return false;
      if (!matchesMarket(player.transfermarkt?.market_value_eur, market)) return false;

      for (const [key, range] of Object.entries(statRanges)) {
        if (!statBounds.has(key)) continue;
        const value = player.stats?.[key];
        if (value == null || value < range[0] || value > range[1]) return false;
      }

      return true;
    });

    return rows.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "pt-BR");
      if (sort === "minutes") return b.minutes - a.minutes;
      if (sort === "age") return (b.birth_year ?? 0) - (a.birth_year ?? 0);
      if (sort.startsWith("stat:")) return statSortValue(b, sort.slice(5)) - statSortValue(a, sort.slice(5));
      return positionRating(b) - positionRating(a);
    });
  }, [players, family, club, origin, foot, profiles, profileOptions, badges, query, minutes, height, age, contract, market, statRanges, statBounds, sort]);

  const chips = useMemo(() => {
    const list: { key: string; label: string; clear: () => void }[] = [];

    if (query.trim()) list.push({ key: "q", label: `"${query.trim()}"`, clear: () => setQuery("") });
    if (club !== "all") list.push({ key: "club", label: club, clear: () => setClub("all") });
    if (origin !== "all") {
      list.push({
        key: "origin",
        label: origin === "br" ? "Brasileiros" : "Estrangeiros",
        clear: () => setOrigin("all"),
      });
    }
    if (foot !== "all") list.push({ key: "foot", label: `Pé ${foot.toLowerCase()}`, clear: () => setFoot("all") });

    profiles.forEach((profile) => {
      list.push({ key: `p-${profile}`, label: profile, clear: () => toggleProfile(profile) });
    });
    badges.forEach((key) => {
      const label = badgeOptions.find((item) => item.key === key)?.label ?? key;
      list.push({ key: `b-${key}`, label, clear: () => toggleBadge(key) });
    });

    if (!sameRange(age, ageBounds)) {
      list.push({ key: "age", label: `${age[0]}–${age[1]} anos`, clear: () => setAge(ageBounds) });
    }
    if (!sameRange(height, bounds.height)) {
      list.push({
        key: "height",
        label: `${height[0]}–${height[1]} cm`,
        clear: () => setHeight(bounds.height),
      });
    }
    if (!sameRange(minutes, bounds.minutes)) {
      list.push({
        key: "minutes",
        label: `${minutes[0]}–${minutes[1]} min`,
        clear: () => setMinutes(bounds.minutes),
      });
    }
    for (const [key, range] of Object.entries(statRanges)) {
      if (!statBounds.has(key)) continue;
      const short = key.length > 34 ? `${key.slice(0, 32)}…` : key;
      list.push({
        key: `s-${key}`,
        label: `${short}: ${range[0].toLocaleString("pt-BR", { maximumFractionDigits: 1 })}–${range[1].toLocaleString("pt-BR", { maximumFractionDigits: 1 })}`,
        clear: () => setStatRange(key, null),
      });
    }
    if (contract !== "all") {
      const label = CONTRACT_BANDS.find((item) => item.key === contract)?.label ?? contract;
      list.push({ key: "contract", label, clear: () => setContract("all") });
    }
    if (market !== "all") {
      const label = MARKET_BANDS.find((item) => item.key === market)?.label ?? market;
      list.push({ key: "market", label, clear: () => setMarket("all") });
    }

    return list;
  }, [query, club, origin, foot, profiles, badges, age, height, minutes, contract, market, bounds, ageBounds, badgeOptions, statRanges, statBounds]);

  return (
    <div className="scout-root filters-root">
      <ScoutTopbar active="filtros" />

      <div className="filters-body">
        <aside className="filters-rail">
          <div className="filters-rail-inner">
            <header className="filters-rail-head">
              <div>
                <p className="sc-eyebrow">Busca</p>
                <h1>Filtros</h1>
              </div>
              <button type="button" onClick={resetAll} disabled={chips.length === 0}>
                Limpar
              </button>
            </header>

            <section className="filter-block">
              <h2>Posição</h2>
              <div className="family-grid">
                {POSITION_FAMILIES.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={family === item.key ? "active" : ""}
                    onClick={() => {
                      setFamily(item.key);
                      setProfiles([]);
                      setBadges([]);
                      setClub("all");
                      setStatRanges({});
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="filter-block">
              <h2>Busca</h2>
              <div className="filter-search">
                <svg viewBox="0 0 16 16" aria-hidden>
                  <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <path d="m10.6 10.6 3.2 3.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Nome ou clube"
                  aria-label="Buscar por nome ou clube"
                />
              </div>
            </section>

            <section className="filter-block">
              <h2>Perfil</h2>
              <div className="chip-row">
                {profileOptions.map((profile) => (
                  <button
                    key={profile}
                    type="button"
                    className={`filter-chip profile-${profileTone(profile)} ${
                      profiles.includes(profile) ? "active" : ""
                    }`}
                    onClick={() => toggleProfile(profile)}
                    aria-pressed={profiles.includes(profile)}
                  >
                    {profile}
                  </button>
                ))}
              </div>
            </section>

            <section className="filter-block">
              <BadgeFilterBox options={badgeOptions} selected={badges} onToggle={toggleBadge} />
              <p className="filter-block-note">Mostra quem conquistou todos os badges marcados.</p>
            </section>

            <section className="filter-block">
              <StatFilterBox stats={statCatalog} ranges={statRanges} onChange={setStatRange} />
              <p className="filter-block-note">Restringe cada estatística dentro do intervalo da posição.</p>
            </section>

            <section className="filter-block">
              <h2>Contexto</h2>

              <label className="filter-field">
                <span>Clube</span>
                <select value={club} onChange={(event) => setClub(event.target.value)}>
                  <option value="all">Todos os clubes</option>
                  {clubs.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <div className="filter-field">
                <span>Origem</span>
                <div className="segmented" role="group" aria-label="Origem">
                  {(
                    [
                      ["all", "Todos"],
                      ["br", "Brasil"],
                      ["out", "Fora"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={origin === value ? "active" : ""}
                      onClick={() => setOrigin(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="filter-field">
                <span>Pé dominante</span>
                <div className="segmented" role="group" aria-label="Pé dominante">
                  {FEET.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={foot === item ? "active" : ""}
                      onClick={() => setFoot(item)}
                    >
                      {item === "all" ? "Todos" : item}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="filter-block">
              <h2>Físico e minutagem</h2>
              <RangeSlider label="Idade" min={ageBounds[0]} max={ageBounds[1]} value={age} onChange={setAge} suffix="anos" />
              <RangeSlider
                label="Altura"
                min={bounds.height[0]}
                max={bounds.height[1]}
                value={height}
                onChange={setHeight}
                suffix="cm"
              />
              <RangeSlider
                label="Minutagem"
                min={bounds.minutes[0]}
                max={bounds.minutes[1]}
                step={10}
                value={minutes}
                onChange={setMinutes}
              />
            </section>

            <section className="filter-block">
              <h2>Contrato e valor</h2>

              <div className="filter-field">
                <span>Contrato restante</span>
                <div className="chip-row" role="group" aria-label="Contrato restante">
                  {CONTRACT_BANDS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`filter-chip choice ${contract === item.key ? "active" : ""}`}
                      aria-pressed={contract === item.key}
                      onClick={() => setContract(contract === item.key ? "all" : item.key)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="filter-field">
                <span>Valor de mercado</span>
                <div className="chip-row" role="group" aria-label="Valor de mercado">
                  {MARKET_BANDS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`filter-chip choice ${market === item.key ? "active" : ""}`}
                      aria-pressed={market === item.key}
                      onClick={() => setMarket(market === item.key ? "all" : item.key)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </aside>

        <main className="filters-results">
          <div className="results-toolbar">
            <p className="results-count">
              <strong>{results.length}</strong>
              {results.length === 1 ? " atleta" : " atletas"} · {familyMeta.label.toLowerCase()}
            </p>

            <label className="results-sort">
              <span>Ordenar</span>
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                {SORTS.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
                <optgroup label="Estatística">
                  {BASE_STATS.map((item) => (
                    <option key={item.key} value={`stat:${item.key}`}>
                      {item.label}
                    </option>
                  ))}
                  {FAMILY_STATS[family].map((item) => (
                    <option key={item.key} value={`stat:${item.key}`}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          </div>

          {chips.length > 0 && (
            <div className="active-chips">
              {chips.map((chip) => (
                <button key={chip.key} type="button" onClick={chip.clear}>
                  {chip.label}
                  <i aria-hidden>×</i>
                </button>
              ))}
              <button type="button" className="chip-clear-all" onClick={resetAll}>
                Limpar tudo
              </button>
            </div>
          )}

          {seasonLoading ? (
            <div className="results-empty">
              <strong>
                Carregando filtros{!isCurrentSeason ? ` de ${season}` : ""}…
              </strong>
            </div>
          ) : archiveFailed ? (
            <div className="results-empty">
              <strong>Não foi possível carregar os atletas de {season}</strong>
              <button type="button" onClick={retry}>
                Tentar de novo
              </button>
            </div>
          ) : results.length > 0 ? (
            <div className="results-list">
              {results.map((player) => (
                <PlayerResultRow key={player.player_id} player={player} catalog={badgeOptions} />
              ))}
            </div>
          ) : (
            <div className="results-empty">
              <strong>Nenhum atleta atende a esses critérios</strong>
              <p>Afrouxe um intervalo ou remova um filtro para ampliar a busca.</p>
              <button type="button" onClick={resetAll}>
                Limpar filtros
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
