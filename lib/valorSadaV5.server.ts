import "server-only";

import fs from "fs";
import path from "path";
import { rawPlayers, rawStandings } from "./valorRaw.server";
import { CURRENT_SEASON } from "./seasons";
import { LEAGUES, getLeague, type LeagueId } from "./leagues";
import { clubRegion, normClub } from "./clubGeo.server";
import { compileAthleteRows, compiledIndex, type CompiledRow } from "./athleteCompile";
import {
  VALOR_GROUPS,
  type ValorFactors,
  type ValorGroup,
  type ValorModel,
  type ValorPlayer,
  type ValorSide,
} from "./valores";
import type { PlayerSearchRow, PlayerSummary } from "./types";

const DATA_DIR = path.join(process.cwd(), "data", "cross-season");

/** Data-base para contrato restante (meio da temporada 2026). */
const REF_DATE = new Date("2026-07-01T00:00:00Z").getTime();
const REF_YEAR = 2026;
const YEAR_MS = 365.25 * 24 * 3600 * 1000;
const HISTORY_SEASONS = ["2022", "2023", "2024", "2025"];
const RECENT_SEASONS = new Set(["2024", "2025"]);
const NATIONAL: LeagueId[] = ["serie-a", "serie-b", "serie-c", "serie-d"];
const DIVISION_LEVEL: Record<string, number> = { "serie-a": 1, "serie-b": 2, "serie-c": 3, "serie-d": 4 };

/**
 * G12 (normClub). "Atlético Mineiro" vira "mineiro" e "Vasco da Gama" vira
 * "vascodagama" na normalização — o v4 não reconhecia os dois nem o
 * Botafogo. Grafias do TM que colidem com homônimos menores ficam de fora.
 */
const G12_CLUBS: ReadonlySet<string> = new Set([
  "flamengo",
  "palmeiras",
  "corinthians",
  "saopaulo",
  "santos",
  "gremio",
  "internacional",
  "mineiro",
  "fluminense",
  "botafogo",
  "vascodagama",
  "cruzeiro",
]);
/** Botafogo FC = Botafogo-SP no TM; EC Flamengo = Flamengo-PI; Fluminense EC = Fluminense-PI. */
const G12_EXCLUDED_RAW = new Set(["botafogo fc", "ec flamengo", "fluminense ec"]);

function isG12(club: string | null | undefined): boolean {
  if (!club) return false;
  const raw = club
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+u\d+$/, "")
    .trim();
  if (G12_EXCLUDED_RAW.has(raw)) return false;
  return G12_CLUBS.has(normClub(club));
}

type TmProfile = {
  caps?: number | null;
  caps_team?: string | null;
  move?: { from_club?: string | null } | null;
};

type SourceRow = PlayerSearchRow & { sourceLeague: LeagueId };
type Athlete = CompiledRow<SourceRow>;

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf-8")) as T;
  } catch {
    return fallback;
  }
}

let tmProfileCache: Record<string, TmProfile> | null = null;
function tmProfiles(): Record<string, TmProfile> {
  if (!tmProfileCache) tmProfileCache = readJson("tm-profile-cache.json", {});
  return tmProfileCache;
}

let modelCache: ValorModel | null | undefined;
export function valorModel(): ValorModel | null {
  if (modelCache === undefined) modelCache = readJson<ValorModel | null>("valor-model.json", null);
  return modelCache;
}


/** "31/12/2029" ou "2029-12-31" → anos restantes na data-base. */
function contractYears(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.match(/(\d{4})-(\d{2})-(\d{2})/) ?? raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const [y, mo, d] =
    m[0].includes("-") && m[1].length === 4
      ? [Number(m[1]), Number(m[2]), Number(m[3])]
      : [Number(m[3]), Number(m[2]), Number(m[1])];
  const years = (Date.UTC(y, mo - 1, d) - REF_DATE) / YEAR_MS;
  return Number.isFinite(years) ? Math.max(0, years) : null;
}

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));

/* ------------------------------------------------------------------ */
/* Atletas do ano                                                      */
/* ------------------------------------------------------------------ */

let athletesCache: { list: Athlete[]; index: Map<string, Athlete>; sharedTm: Set<string> } | null = null;

/** Todas as competições do ano compiladas por atleta (mesma regra do Elenco). */
function athletes(): { list: Athlete[]; index: Map<string, Athlete>; sharedTm: Set<string> } {
  if (!athletesCache) {
    const rows: SourceRow[] = [];
    for (const league of LEAGUES) {
      try {
        for (const row of rawPlayers(league.id)) rows.push({ ...row, sourceLeague: league.id });
      } catch {
        /* liga sem arquivo */
      }
    }
    const list = compileAthleteRows(rows);
    const tmCount = new Map<string, number>();
    for (const athlete of list) {
      const id = athlete.transfermarkt?.id;
      if (id) tmCount.set(id, (tmCount.get(id) ?? 0) + 1);
    }
    const sharedTm = new Set([...tmCount].filter(([, count]) => count > 1).map(([id]) => id));
    athletesCache = { list, index: compiledIndex(list), sharedTm };
  }
  return athletesCache;
}

/**
 * Bloco TM confiável do atleta. Se o mesmo id TM caiu em dois atletas
 * diferentes (match errado no pipeline), só fica com quem joga no clube que o
 * TM registra — valor, contrato e seleção do outro seriam de outra pessoa.
 */
function trustedTm(athlete: Athlete): PlayerSummary["transfermarkt"] {
  const tm = athlete.transfermarkt ?? null;
  if (!tm?.id || !athletes().sharedTm.has(tm.id)) return tm;
  const clubs = [tm.club, tm.on_loan_from].filter((c): c is string => Boolean(c)).map(normClub);
  const own = normClub(athlete.club);
  return clubs.some((club) => club === own || (club.length >= 6 && (club.startsWith(own) || own.startsWith(club))))
    ? tm
    : null;
}

let clubDivisionCache: Map<string, LeagueId> | null = null;
/** Clube → divisão nacional mais alta em que joga no ano. */
function clubDivision(club: string): LeagueId | null {
  if (!clubDivisionCache) {
    clubDivisionCache = new Map();
    for (const league of [...NATIONAL].reverse()) {
      try {
        for (const player of rawPlayers(league)) clubDivisionCache.set(normClub(player.club), league);
      } catch {
        /* liga sem arquivo */
      }
    }
  }
  return clubDivisionCache.get(normClub(club)) ?? null;
}

type History = { total: number; recent: number };
let historyCache: { byAthlete: Map<string, History>; byTm: Map<string, History> } | null = null;

/** Minutos de Série A nas temporadas anteriores (por athlete_id e por id TM). */
function serieAHistory(athleteId: string | null | undefined, tmId: string | null | undefined): History {
  if (!historyCache) {
    const byAthlete = new Map<string, History>();
    const byTm = new Map<string, History>();
    const add = (map: Map<string, History>, key: string, minutes: number, recent: boolean) => {
      const entry = map.get(key) ?? { total: 0, recent: 0 };
      entry.total += minutes;
      if (recent) entry.recent += minutes;
      map.set(key, entry);
    };
    for (const season of HISTORY_SEASONS) {
      let players: PlayerSummary[] = [];
      try {
        players = rawPlayers("serie-a", season);
      } catch {
        continue;
      }
      for (const player of players) {
        const recent = RECENT_SEASONS.has(season);
        if (player.athlete_id) add(byAthlete, player.athlete_id, player.minutes, recent);
        else if (player.transfermarkt?.id) add(byTm, player.transfermarkt.id, player.minutes, recent);
      }
    }
    historyCache = { byAthlete, byTm };
  }
  return (
    (athleteId ? historyCache.byAthlete.get(athleteId) : undefined) ??
    (tmId ? historyCache.byTm.get(tmId) : undefined) ?? { total: 0, recent: 0 }
  );
}

/** Posição final na tabela da temporada atual (ou da anterior). */
function tablePosition(
  club: string,
  division: LeagueId | null,
): { rank: number; size: number; season: string } | null {
  if (!division) return null;
  const norm = normClub(club);
  for (const season of ["2026", "2025"]) {
    const table = rawStandings(division, season);
    const index = table.findIndex((name) => normClub(name) === norm);
    if (index >= 0) return { rank: index + 1, size: table.length, season };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Variáveis do modelo                                                 */
/* ------------------------------------------------------------------ */

type AthleteContext = {
  division: LeagueId | null;
  /** Clube da competição que define a divisão (tabela e G12 vêm dele). */
  club: string;
  age: number | null;
  contractYears: number | null;
  caps: number | null;
  capsTeam: string | null;
  abroad: { club: string; europe: boolean } | null;
  history: History;
  loanOwner: string | null;
  competitions: { league: LeagueId; minutes: number }[];
};

function athleteContext(athlete: Athlete): AthleteContext {
  const tm = trustedTm(athlete);
  const profile = tm?.id ? tmProfiles()[tm.id] : undefined;
  const competitions = athlete.compiledFrom?.length
    ? athlete.compiledFrom.map((source) => ({ league: source.league, minutes: source.minutes }))
    : [{ league: athlete.sourceLeague, minutes: athlete.minutes }];
  // Divisão: a mais alta em que o atleta jogou de fato (>=300 min ou 20% dos
  // minutos nacionais); poucos minutos numa série acima não mudam a régua.
  const sources = athlete.compiledFrom?.length
    ? athlete.compiledFrom.map((source) => ({ league: source.league, club: source.club, minutes: source.minutes }))
    : [{ league: athlete.sourceLeague, club: athlete.club, minutes: athlete.minutes }];
  const national = sources
    .filter((source) => NATIONAL.includes(source.league))
    .sort((a, b) => DIVISION_LEVEL[a.league] - DIVISION_LEVEL[b.league]);
  const nationalMinutes = national.reduce((sum, source) => sum + source.minutes, 0);
  const main =
    national.find((source) => source.minutes >= Math.min(300, 0.2 * nationalMinutes)) ??
    [...national].sort((a, b) => b.minutes - a.minutes)[0];
  const club = main?.club ?? athlete.club;
  const division = main?.league ?? clubDivision(athlete.club);
  const from = profile?.move?.from_club ?? null;
  const region = from ? clubRegion(from) : null;
  const owner = tm?.on_loan_from ?? null;
  return {
    division,
    club,
    age: athlete.birth_year ? REF_YEAR - athlete.birth_year : null,
    contractYears: contractYears(tm?.contract_until ?? null),
    caps: profile?.caps ?? null,
    capsTeam: profile?.caps_team ?? null,
    abroad: from && region !== "brasil" ? { club: from, europe: region === "europa" } : null,
    history: serieAHistory(athlete.athlete_id, tm?.id),
    loanOwner: owner && isG12(owner) && !isG12(club) ? owner : null,
    competitions,
  };
}

/**
 * Vetor de variáveis do atleta. O prefixo antes de ":" é o grupo do fator.
 * Mudou algo aqui? Recalibre: scripts/calibrate_valor_v5.py.
 */
export function valorFeatures(athlete: Athlete, ctx: AthleteContext = athleteContext(athlete)): Record<string, number> {
  const f: Record<string, number> = {};
  const minutes = Math.max(athlete.minutes, 1);
  const rd = clamp(athlete.rating - 6.7, -0.8, 1.8);
  f["nota:nota"] = rd;
  f["nota:nota2"] = rd * rd;
  f["nota:ga90"] = Math.min(1.5, (((athlete.goals ?? 0) + (athlete.assists ?? 0)) * 90) / minutes);

  const estadual = ctx.competitions
    .filter((c) => !NATIONAL.includes(c.league))
    .reduce((sum, c) => sum + c.minutes, 0);
  f["min:ln_min"] = Math.log(Math.max(athlete.minutes, 120));
  f["min:frac_estadual"] = estadual / minutes;

  if (ctx.division !== "serie-a") f[`liga:${ctx.division ?? "sem"}`] = 1;

  const family = athlete.position_family;
  if (family && family !== "zagueiros") f[`pos:${family}`] = 1;
  if (family && athlete.profile) f[`perfil:${family}:${athlete.profile}`] = 1;

  const age = ctx.age ?? 27;
  const level = ctx.division ? DIVISION_LEVEL[ctx.division] : 5;
  f["idade:idade"] = age - 26;
  f["idade:sub23"] = Math.max(0, 23 - age);
  f["idade:mais29"] = Math.max(0, age - 29);
  f["idade:mais32"] = Math.max(0, age - 32);
  f["idade:jovem_divisao"] = Math.max(0, 26 - age) * (level - 1);

  f["contrato:sem"] = ctx.contractYears == null ? 1 : 0;
  f["contrato:anos_titular"] = Math.min(ctx.contractYears ?? 0, 5) * clamp(athlete.minutes / 900, 0.4, 1);

  f["reput:ln_caps"] = Math.log1p(ctx.caps ?? 0);
  f["reput:veio_europa"] = ctx.abroad?.europe ? 1 : 0;
  f["reput:veio_exterior"] = ctx.abroad && !ctx.abroad.europe ? 1 : 0;
  f["reput:estrangeiro"] = athlete.nationality && athlete.nationality !== "Brazil" ? 1 : 0;

  f["clube:g12"] = isG12(ctx.club) ? 1 : 0;
  f["clube:dono_g12"] = ctx.loanOwner ? 1 : 0;
  const table = tablePosition(ctx.club, ctx.division);
  f["clube:tabela"] = table ? table.rank / table.size : 0.6;

  f["carreira:ln_min_a_recente"] = Math.log1p(ctx.history.recent);
  f["carreira:ln_min_a_total"] = Math.log1p(ctx.history.total);
  return f;
}

/** Linhas para calibrar o modelo (mesmo formato do SADA-Elencos) (scripts/calibrate_valor_v5.py via /api/valores/features). */
export function valorFeatureRows() {
  return athletes().list.map((athlete) => ({
    playerId: athlete.player_id,
    tmId: trustedTm(athlete)?.id ?? null,
    name: athlete.name,
    club: athlete.club,
    minutes: athlete.minutes,
    family: athlete.position_family ?? null,
    marketValueEur: trustedTm(athlete)?.market_value_eur ?? null,
    features: valorFeatures(athlete),
  }));
}

/* ------------------------------------------------------------------ */
/* Valoração                                                           */
/* ------------------------------------------------------------------ */

const numberPt = new Intl.NumberFormat("pt-BR");
const leagueName = (id: LeagueId | null) => (id ? (getLeague(id)?.name ?? id) : "sem divisão nacional");

/** Texto curto do que o atleta tem em cada grupo — acompanha o fator na explicação. */
function valorReasons(
  athlete: Athlete,
  ctx: AthleteContext,
  features: Record<string, number>,
): Record<ValorGroup, string> {
  const join = (parts: (string | null | false | undefined)[], empty: string) =>
    parts.filter(Boolean).join(" · ") || empty;
  const estadualShare = Math.round((features["min:frac_estadual"] ?? 0) * 100);
  const table = tablePosition(ctx.club, ctx.division);
  const years = ctx.contractYears;
  const nationality = athlete.nationality && athlete.nationality !== "Brazil" ? athlete.nationality : null;
  const ownLeague = ctx.competitions.some((c) => NATIONAL.includes(c.league));
  return {
    liga: ctx.division
      ? ownLeague
        ? leagueName(ctx.division)
        : `Clube na ${leagueName(ctx.division)}`
      : "Clube sem divisão nacional",
    nota: `Nota ${athlete.rating.toFixed(1).replace(".", ",")} · ${(features["nota:ga90"] ?? 0)
      .toFixed(2)
      .replace(".", ",")} G+A por 90`,
    idade:
      ctx.age == null
        ? "Idade não registrada"
        : `${ctx.age} anos${ctx.age < 26 && ctx.division !== "serie-a" ? " · jovem fora da Série A" : ""}`,
    min: join(
      [
        `${numberPt.format(athlete.minutes)} min no ano`,
        estadualShare >= 15 && `${estadualShare}% em estaduais`,
      ],
      "",
    ),
    pos: athlete.position,
    perfil: athlete.profile || "Perfil não definido",
    contrato:
      years == null
        ? "Contrato não registrado no TM"
        : join(
            [
              years < 1 ? "Menos de 1 ano restante" : `${years.toFixed(1).replace(".", ",")} anos restantes`,
              athlete.minutes < 900 && "pouco tempo de jogo reduz o peso",
            ],
            "",
          ),
    carreira:
      ctx.history.total > 0
        ? `${numberPt.format(ctx.history.total)} min de Série A em 2022–25`
        : "Sem minutos de Série A em 2022–25",
    reput: join(
      [
        ctx.caps ? `${ctx.caps} jogos por ${ctx.capsTeam ?? "seleção"}` : null,
        ctx.abroad && `veio do ${ctx.abroad.club}`,
        nationality && `estrangeiro (${nationality})`,
      ],
      "Sem seleção nem passagem pelo exterior",
    ),
    clube: join(
      [
        isG12(ctx.club) && `${ctx.club} é G12`,
        ctx.loanOwner && `emprestado pelo ${ctx.loanOwner}`,
        table && `${table.rank}º de ${table.size} na tabela ${table.season}`,
      ],
      "Fora do G12, sem posição na tabela",
    ),
  };
}

function groupOf(feature: string): ValorGroup {
  return feature.slice(0, feature.indexOf(":")) as ValorGroup;
}

function sideFor(sada: number, tm: number | null): { side: ValorSide; ratio: number | null } {
  if (tm == null || tm <= 0) return { side: "sem_tm", ratio: null };
  const ratio = sada / tm;
  if (ratio >= 1.5) return { side: "acima", ratio };
  if (ratio <= 0.67) return { side: "abaixo", ratio };
  return { side: "neutro", ratio };
}

type AthleteValue = Omit<ValorPlayer, "resaleScore" | "playerId" | "club" | "position"> & {
  club: string;
  position: string;
};

const athleteValueCache = new Map<Athlete, AthleteValue>();

function valueAthlete(athlete: Athlete): AthleteValue {
  const cached = athleteValueCache.get(athlete);
  if (cached) return cached;
  const model = valorModel();
  const ctx = athleteContext(athlete);
  const features = valorFeatures(athlete, ctx);

  const factors = Object.fromEntries(VALOR_GROUPS.map((group) => [group, 0])) as ValorFactors;
  let logValue = model?.intercept ?? 0;
  for (const [name, coef] of Object.entries(model?.coef ?? {})) {
    const x = features[name] ?? 0;
    logValue += coef * x;
    const group = groupOf(name);
    if (group in factors) factors[group] += coef * (x - (model?.mean[name] ?? 0));
  }
  const sada = model ? Math.exp(logValue) : 0;
  const tm = trustedTm(athlete);
  const market = tm?.market_value_eur ?? null;
  const { side, ratio } = sideFor(sada, market);

  const value: AthleteValue = {
    athleteId: athlete.athlete_id ?? null,
    name: athlete.name,
    club: athlete.club,
    position: athlete.position,
    positionFamily: athlete.position_family ?? null,
    profile: athlete.profile ?? null,
    age: ctx.age,
    rating: athlete.rating,
    minutes: athlete.minutes,
    competitions: ctx.competitions,
    division: ctx.division,
    photo: tm?.photo ?? null,
    caps: ctx.caps,
    capsTeam: ctx.capsTeam,
    contractUntil: tm?.contract_until ?? null,
    contractYears: ctx.contractYears,
    exAbroad: ctx.abroad?.club ?? null,
    serieAMinutes: ctx.history.total,
    loanOwner: ctx.loanOwner,
    marketValueEur: market,
    sadaValue: sada,
    sadaLow: sada * Math.exp(model?.interval.lo ?? 0),
    sadaHigh: sada * Math.exp(model?.interval.hi ?? 0),
    ratio,
    side,
    factors,
    reasons: valorReasons(athlete, ctx, features),
  };
  athleteValueCache.set(athlete, value);
  return value;
}

/**
 * Valor SADA v5 do atleta dono da linha (temporada atual). O valor é do
 * ATLETA no ano — o mesmo em todas as competições que ele jogou.
 * null se a linha não está no compilado do ano ou o modelo não carregou.
 */
export function sadaValueV5(playerId: string): number | null {
  if (!valorModel()) return null;
  const athlete = athletes().index.get(playerId);
  if (!athlete) return null;
  const value = valueAthlete(athlete).sadaValue;
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Valor completo (fatores, faixa, motivos) para telas de explicação. */
export function valorDetailV5(playerId: string) {
  const athlete = athletes().index.get(playerId);
  return athlete && valorModel() ? valueAthlete(athlete) : null;
}

export const VALOR_V5_SEASON = CURRENT_SEASON;
