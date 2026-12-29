import { NextResponse } from "next/server";
import {
  filterPlayers,
  getFamilyPlayers,
  getMatchLog,
  getSofascoreMatchLog,
  getMeta,
  getPlayerProfile,
  getPlayers,
  getSearchRows,
  getSquadRows,
  getStandings,
} from "@/lib/data.server";
import { getAveragePlayers } from "@/lib/avgPlayer.server";
import { athleteSeasonRows } from "@/lib/athleteRows.server";
import { getActionMap } from "@/lib/actionMap.server";
import { getRoleFit } from "@/lib/roleFit.server";
import { findPlayerInSeason } from "@/lib/playerSeasonMatch.server";
import { listSimilarityFeatures, rankCrossLeagueSimilarity } from "@/lib/crossLeagueSimilarity";
import { isLeagueId, LEAGUES, type LeagueId } from "@/lib/leagues";
import { ESTADUAIS_LEAGUE_IDS } from "@/lib/estaduaisHub";
import { CURRENT_SEASON, parseSeasonParam } from "@/lib/seasons";
import { exportLeagues, exportSimilarPool, fetchPeerLeagues, fetchPeerPool } from "@/lib/peerPool.server";
import { isPeerToken, PEER_NAME, PEER_ORIGIN, peerLeagueId, SITE_NAME } from "@/lib/peerSite";
import { compareList, compareRow, exportCompareList, exportCompareRow } from "@/lib/compareExternal.server";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

type Params = { params: Promise<{ path: string[] }> };

/** Past seasons only change on deploy (which purges the CDN), so let Vercel's edge cache them. */
function archiveCacheHeaders(season: string | null | undefined): HeadersInit | undefined {
  if (parseSeasonParam(season) === CURRENT_SEASON) return undefined;
  return { "Cache-Control": "public, max-age=300, s-maxage=31536000, stale-while-revalidate=86400" };
}

/**
 * One route handler for every JSON API. Each `route.ts` is its own serverless
 * function when the traced bundle cannot be shared, and Hobby allows 12.
 */
export async function GET(request: Request, { params }: Params) {
  const { path } = await params;
  const url = new URL(request.url);
  const [resource, id] = path;

  if (resource === "meta" && path.length === 1) {
    const league = url.searchParams.get("league") ?? undefined;
    const season = url.searchParams.get("season") ?? url.searchParams.get("temporada") ?? undefined;
    return NextResponse.json(getMeta(league, season));
  }

  if (resource === "players" && path.length === 1) {
    return NextResponse.json(listPlayers(url));
  }

  if (resource === "players" && path.length === 2) {
    const league = url.searchParams.get("league") ?? undefined;
    const season = url.searchParams.get("season") ?? url.searchParams.get("temporada") ?? undefined;
    const profile = getPlayerProfile(id, league, season);
    if (!profile) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(profile);
  }

  if (resource === "families" && path.length === 2) {
    const league = url.searchParams.get("league") ?? undefined;
    const season = url.searchParams.get("season") ?? url.searchParams.get("temporada") ?? undefined;
    const players = getFamilyPlayers(id as PositionFamily, league, season);
    return NextResponse.json(
      { family: id, players, total: players.length },
      { headers: archiveCacheHeaders(season) },
    );
  }

  if (resource === "search-rows" && path.length === 1) {
    const league = url.searchParams.get("league") ?? undefined;
    const season = url.searchParams.get("season") ?? url.searchParams.get("temporada") ?? undefined;
    try {
      const players = url.searchParams.get("slim") ? getSquadRows(league, season) : getSearchRows(league, season);
      return NextResponse.json(
        { players, total: players.length },
        { headers: archiveCacheHeaders(season) },
      );
    } catch {
      // Missing archive slice (ex.: liga sem a temporada) — same contract as `families`.
      return NextResponse.json({ players: [], total: 0 });
    }
  }

  if (resource === "standings" && path.length === 1) {
    const league = url.searchParams.get("league") ?? undefined;
    const season = url.searchParams.get("season") ?? url.searchParams.get("temporada") ?? undefined;
    return NextResponse.json(
      { clubs: getStandings(league, season) },
      { headers: archiveCacheHeaders(season) },
    );
  }

  if (resource === "avg-player" && path.length === 1) {
    const league = url.searchParams.get("league");
    const family = url.searchParams.get("family");
    const profile = url.searchParams.get("profile");
    const payload = getAveragePlayers(league, family);
    if (!payload) return NextResponse.json({ error: "invalid_family" }, { status: 400 });
    // O médio acumula todas as temporadas — estático por deploy, como os arquivos.
    const headers = {
      "Cache-Control": "public, max-age=300, s-maxage=31536000, stale-while-revalidate=86400",
    };
    if (profile) {
      const variants = payload.players.filter((item) => !item.player_id.endsWith("-todos"));
      const player = variants.find(
        (item) =>
          item.profile.toLowerCase() === profile.toLowerCase() ||
          item.player_id === `media-${payload.league}-${payload.family}-${profile}`,
      );
      if (!player) return NextResponse.json({ error: "not_found" }, { status: 404 });
      return NextResponse.json({ player }, { headers });
    }
    return NextResponse.json(payload, { headers });
  }

  if (resource === "scatter" && path.length === 2) {
    return NextResponse.json(scatterPayload(url, id));
  }

  if (resource === "similar" && path.length === 1) {
    return similarPayload(url);
  }

  // Pool exportado para o outro site SADA (similares entre os sites).
  if (resource === "similar-pool" && path.length === 1) {
    const token = process.env.SADA_PEER_TOKEN;
    if (token && request.headers.get("x-sada-peer") !== token) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    const cacheHeaders = { "Cache-Control": "public, max-age=300, s-maxage=21600, stale-while-revalidate=86400" };
    if (url.searchParams.get("list") === "1") {
      return NextResponse.json({ site: SITE_NAME, leagues: exportLeagues() }, { headers: cacheHeaders });
    }
    const family = url.searchParams.get("family") as PositionFamily | null;
    const league = url.searchParams.get("league");
    if (!family || !league) return NextResponse.json({ error: "missing_params" }, { status: 400 });
    const pool = exportSimilarPool(family, league, url.searchParams.get("season"), url.origin);
    if (!pool) return NextResponse.json({ error: "invalid_league" }, { status: 400 });
    return NextResponse.json({ site: SITE_NAME, family, ...pool }, { headers: cacheHeaders });
  }

  // Comparar: atletas de outra liga deste site ou do outro site SADA (`peer:<id>`).
  if ((resource === "compare-pool" || resource === "compare-row") && path.length === 1) {
    const family = url.searchParams.get("family") as PositionFamily | null;
    const league = url.searchParams.get("league");
    if (!family || !league) return NextResponse.json({ error: "missing_params" }, { status: 400 });
    if (resource === "compare-pool") {
      return NextResponse.json({ league, players: await compareList(family, league) });
    }
    const id = url.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "missing_params" }, { status: 400 });
    const player = await compareRow(family, league, id);
    if (!player) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ player });
  }

  // Exportado para o Comparar do outro site: lista leve da posição ou a linha completa (`id`).
  if (resource === "compare-export" && path.length === 1) {
    const token = process.env.SADA_PEER_TOKEN;
    if (token && request.headers.get("x-sada-peer") !== token) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    const family = url.searchParams.get("family") as PositionFamily | null;
    const league = url.searchParams.get("league");
    if (!family || !league) return NextResponse.json({ error: "missing_params" }, { status: 400 });
    const cacheHeaders = { "Cache-Control": "public, max-age=300, s-maxage=21600, stale-while-revalidate=86400" };
    const id = url.searchParams.get("id");
    if (id) {
      const player = exportCompareRow(family, league, id, url.origin);
      if (!player) return NextResponse.json({ error: "not_found" }, { status: 404 });
      return NextResponse.json({ site: SITE_NAME, player }, { headers: cacheHeaders });
    }
    const players = exportCompareList(family, league);
    if (!players) return NextResponse.json({ error: "invalid_league" }, { status: 400 });
    return NextResponse.json({ site: SITE_NAME, players }, { headers: cacheHeaders });
  }

  // Ligas do outro site SADA (seletor do modal de similares).
  if (resource === "similar-peer-leagues" && path.length === 1) {
    const leagues = await fetchPeerLeagues();
    return NextResponse.json({ site: PEER_NAME, origin: PEER_ORIGIN, leagues });
  }

  if (resource === "similar-features" && path.length === 1) {
    const family = url.searchParams.get("family") as PositionFamily | null;
    const league = url.searchParams.get("league") ?? undefined;
    const season = url.searchParams.get("season") ?? undefined;
    if (!family) return NextResponse.json({ error: "missing_params" }, { status: 400 });
    let pool = getFamilyPlayers(family, league, season);
    if (!pool.length) pool = getFamilyPlayers(family, "serie-a");
    return NextResponse.json({ family, features: listSimilarityFeatures(family, pool) });
  }

  if (resource === "player-season" && path.length === 1) {
    const league = url.searchParams.get("league");
    const season = url.searchParams.get("season") ?? url.searchParams.get("temporada");
    const name = url.searchParams.get("name");
    const birthRaw = url.searchParams.get("birth_year");
    if (!league || !season || !name || !isLeagueId(league)) {
      return NextResponse.json({ error: "missing_params" }, { status: 400 });
    }
    const birth = birthRaw ? Number(birthRaw) : null;
    const hit = findPlayerInSeason(
      league,
      season,
      name,
      Number.isFinite(birth) ? birth : null,
      url.searchParams.get("club"),
      {
        athleteId: url.searchParams.get("athlete_id"),
        personKey: url.searchParams.get("person_key"),
      },
    );
    if (!hit) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(hit, { headers: archiveCacheHeaders(season) });
  }

  if (resource === "match-log" && path.length === 1) {
    const tm = url.searchParams.get("tm");
    const ss = url.searchParams.get("ss");
    const lg = url.searchParams.get("lg");
    if (ss && /^\d+$/.test(ss)) {
      // histórico só pelo SofaScore (competições sem Transfermarkt)
      const league = lg && /^[a-z0-9-]+$/.test(lg) ? lg : null;
      const label = league ? LEAGUES.find((item) => item.id === league)?.name : undefined;
      const log = getSofascoreMatchLog(ss, league, label);
      if (!log) return NextResponse.json({ error: "not_found" }, { status: 404 });
      return NextResponse.json(log, {
        headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600" },
      });
    }
    if (!tm || !/^\d+$/.test(tm)) {
      return NextResponse.json({ error: "missing_params" }, { status: 400 });
    }
    const log = getMatchLog(tm);
    if (!log) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(log, {
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600" },
    });
  }

  if (resource === "role-fit" && path.length === 1) {
    const league = url.searchParams.get("league");
    const season = url.searchParams.get("season");
    const pid = url.searchParams.get("pid");
    if (!league || !season || !pid || !/^[a-z0-9-]+$/.test(league) || !/^\d{4}$/.test(season)) {
      return NextResponse.json({ error: "missing_params" }, { status: 400 });
    }
    const fit = getRoleFit(league, season, pid);
    if (!fit) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(fit, { headers: { "Cache-Control": "public, max-age=300" } });
  }

  if (resource === "action-map" && path.length === 1) {
    const league = url.searchParams.get("league");
    const season = url.searchParams.get("season");
    const ss = url.searchParams.get("ss");
    const athleteId = url.searchParams.get("athlete_id");
    if (!league || !season || !/^[a-z0-9-]+$/.test(league) || !/^\d{4}$/.test(season)) {
      return NextResponse.json({ error: "missing_params" }, { status: 400 });
    }
    const map = getActionMap(
      league,
      season,
      ss && /^\d+$/.test(ss) ? ss : null,
      athleteId && /^ath-\d+$/.test(athleteId) ? athleteId : null,
    );
    if (!map) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(map, {
      headers: { "Cache-Control": "public, max-age=300, s-maxage=86400, stale-while-revalidate=3600" },
    });
  }

  if (resource === "athlete-rows" && path.length === 1) {
    const athleteId = url.searchParams.get("athlete_id");
    const personKey = url.searchParams.get("person_key");
    const league = url.searchParams.get("league");
    const season = url.searchParams.get("season");
    const playerId = url.searchParams.get("player_id");
    if (!athleteId && !personKey && !(league && season && playerId)) {
      return NextResponse.json({ error: "missing_params" }, { status: 400 });
    }
    const rows = athleteSeasonRows({ athleteId, personKey, league, season, playerId });
    return NextResponse.json({ rows });
  }

  return NextResponse.json({ error: "not_found" }, { status: 404 });
}

function listPlayers(url: URL) {
  const params = url.searchParams;
  const league = params.get("league") ?? undefined;
  const season = params.get("season") ?? params.get("temporada") ?? undefined;
  const family = params.get("family") as PositionFamily | null;
  const players = filterPlayers(
    getPlayers(league, season),
    {
      family: family ?? undefined,
      club: params.get("club") ?? undefined,
      nationality: params.get("nationality") ?? undefined,
      foot: params.get("foot") ?? undefined,
      search: params.get("search") ?? undefined,
      height: readRange(params, "height"),
      minutes: readRange(params, "minutes"),
      birthYear: readRange(params, "birth"),
      rating: readRange(params, "rating"),
    },
    league,
    season,
  );
  return { players, total: players.length };
}

function scatterPayload(url: URL, family: string) {
  const xKey = url.searchParams.get("x") ?? "intervencoes";
  const yKey = url.searchParams.get("y") ?? "confrontos_of";
  const playerA = url.searchParams.get("a");
  const playerB = url.searchParams.get("b");
  const players = getFamilyPlayers(family as PositionFamily);
  const points = players.map((player) => ({
    player_id: player.player_id,
    label: player.label,
    x: player.scatter[xKey] ?? 0,
    y: player.scatter[yKey] ?? 0,
  }));
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const avgX = xs.reduce((sum, value) => sum + value, 0) / (xs.length || 1);
  const avgY = ys.reduce((sum, value) => sum + value, 0) / (ys.length || 1);
  return {
    family,
    xKey,
    yKey,
    avgX,
    avgY,
    points,
    highlightA: playerA,
    highlightB: playerB,
  };
}

async function similarPayload(url: URL) {
  const fromLeague = url.searchParams.get("from");
  const toLeague = url.searchParams.get("to");
  const playerId = url.searchParams.get("playerId");
  const family = url.searchParams.get("family") as PositionFamily | null;
  const limitRaw = url.searchParams.get("limit");
  const season = url.searchParams.get("season") ?? url.searchParams.get("temporada");

  if (!fromLeague || !toLeague || !playerId) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }
  if (!isLeagueId(fromLeague) || !toLeague.split(",").every((t) => t === "estaduais" || isLeagueId(t) || isPeerToken(t))) {
    return NextResponse.json({ error: "invalid_league" }, { status: 400 });
  }

  const source = getPlayerProfile(playerId, fromLeague, season ? parseSeasonParam(season) : undefined);
  if (!source) {
    return NextResponse.json({ error: "player_not_found" }, { status: 404 });
  }

  const positionFamily = family ?? source.position_family;
  // `to`: lista separada por vírgula; "estaduais" expande para todos os campeonatos.
  const targets = [
    ...new Set(
      toLeague
        .split(",")
        .flatMap((token) => (token === "estaduais" ? [...ESTADUAIS_LEAGUE_IDS] : [token]))
        .filter(isLeagueId),
    ),
  ] as LeagueId[];
  const targetSeasons = [
    ...new Set(
      (url.searchParams.get("targetSeason") ?? CURRENT_SEASON)
        .split(",")
        .map((value) => parseSeasonParam(value.trim())),
    ),
  ];
  const minMinutes = Number(url.searchParams.get("minMinutes") ?? "300");
  const ageMin = Number(url.searchParams.get("ageMin") ?? "");
  const ageMax = Number(url.searchParams.get("ageMax") ?? "");
  const leagueByPlayer = new Map<PlayerProfile, LeagueId>();
  const seasonByPlayer = new Map<PlayerProfile, string>();
  const peerUrlByPlayer = new Map<PlayerProfile, string | null>();
  const targetPool: PlayerProfile[] = [];
  const pools: { league: LeagueId; season: string; rows: PlayerProfile[] }[] = [];
  for (const league of targets) {
    for (const targetSeason of targetSeasons) {
      try {
        pools.push({ league, season: targetSeason, rows: getFamilyPlayers(positionFamily, league, targetSeason) });
      } catch {
        continue; // liga sem a temporada publicada
      }
    }
  }
  // Ligas do outro site SADA: pool buscado lá (mesma régua — percentis na própria
  // liga+temporada); o próprio atleta (mesmo id Transfermarkt) fica de fora.
  const peerTargets = [...new Set(toLeague.split(",").filter(isPeerToken))];
  const sourceTm = source.transfermarkt?.id ? String(source.transfermarkt.id) : null;
  const peerPools = await Promise.all(
    peerTargets.flatMap((token) =>
      targetSeasons.map(async (targetSeason) => ({
        token,
        targetSeason,
        rows: await fetchPeerPool(positionFamily, peerLeagueId(token), targetSeason),
      })),
    ),
  );
  for (const { token, targetSeason, rows } of peerPools) {
    const kept = rows.filter(({ row }) => !(sourceTm && row.transfermarkt?.id && String(row.transfermarkt.id) === sourceTm));
    for (const { row, url: peerUrl } of kept) peerUrlByPlayer.set(row, peerUrl);
    pools.push({ league: token as LeagueId, season: targetSeason, rows: kept.map(({ row }) => row) });
  }
  for (const { league, season: targetSeason, rows } of pools) {
    for (const player of rows) {
      const age = player.birth_year != null ? Number(targetSeason) - player.birth_year : null;
      if (Number.isFinite(ageMin) && ageMin > 0 && (age == null || age < ageMin)) continue;
      if (Number.isFinite(ageMax) && ageMax > 0 && (age == null || age > ageMax)) continue;
      leagueByPlayer.set(player, league);
      seasonByPlayer.set(player, targetSeason);
      targetPool.push(player);
    }
  }
  const limit = limitRaw ? Math.min(20, Math.max(1, Number(limitRaw))) : 5;
  const metricLabels = url.searchParams
    .get("metrics")
    ?.split("|")
    .map((value) => value.trim())
    .filter(Boolean);
  const modeParam = url.searchParams.get("mode");
  let sourcePool: PlayerProfile[] = [];
  try {
    sourcePool = getFamilyPlayers(positionFamily, fromLeague, parseSeasonParam(season));
  } catch {
    sourcePool = [];
  }
  // Carreira toda da referência: linhas do atleta (família alvo; se não houver
  // nenhuma nela, todas — comparação cruzada), cada uma na régua da própria
  // liga+temporada.
  let sourceCareer: { rows: PlayerProfile[]; poolOf: (row: PlayerProfile) => PlayerProfile[] } | undefined;
  if (url.searchParams.get("career") === "1") {
    const careerRows = athleteSeasonRows({
      athleteId: source.athlete_id ?? null,
      personKey: source.person_key ?? null,
      league: fromLeague,
      season: parseSeasonParam(season),
      playerId,
    });
    const poolByRow = new Map<PlayerProfile, PlayerProfile[]>();
    const load = (rows: typeof careerRows) => {
      const out: PlayerProfile[] = [];
      const seen = new Set<string>();
      for (const row of rows) {
        if (!row.family || !isLeagueId(row.league)) continue;
        const key = `${row.league}|${row.season}|${row.player_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const own = getFamilyPlayers(row.family, row.league, row.season).find((p) => p.player_id === row.player_id);
        if (!own) continue;
        poolByRow.set(own, getFamilyPlayers(positionFamily, row.league, row.season));
        out.push(own);
      }
      return out;
    };
    let rows = load(careerRows.filter((row) => row.family === positionFamily));
    if (!rows.length) rows = load(careerRows);
    if (rows.length) sourceCareer = { rows, poolOf: (row) => poolByRow.get(row) ?? [] };
  }
  const groupParam = url.searchParams.get("group");
  const groupCandidates: "row" | "athlete" =
    groupParam === "athlete" || groupParam === "row" ? groupParam : sourceCareer ? "athlete" : "row";

  // Filtros do PDF: similaridade mínima e teto de valor de mercado (TM; sem TM, valor SADA).
  const minSimilarity = Number(url.searchParams.get("minSimilarity") ?? "");
  const maxValue = Number(url.searchParams.get("maxValue") ?? "");
  const filtered = (Number.isFinite(minSimilarity) && minSimilarity > 0) || (Number.isFinite(maxValue) && maxValue > 0);
  const valueOf = (p: PlayerProfile | undefined) => p?.transfermarkt?.market_value_eur ?? p?.sada_value ?? null;
  const ranked = rankCrossLeagueSimilarity(source, targetPool, {
    limit: filtered ? 400 : limit,
    minMinutes: Number.isFinite(minMinutes) ? minMinutes : 300,
    family: positionFamily,
    sourceCareer,
    groupCandidates,
    mode: modeParam === "estilo" ? "estilo" : "nivel",
    leagueOf: (p) => leagueByPlayer.get(p),
    seasonOf: (p) => seasonByPlayer.get(p),
    sourcePool,
    debug: url.searchParams.get("debug") === "1",
    metricLabels: metricLabels?.length ? metricLabels : undefined,
    featureFilter: url.searchParams
      .get("features")
      ?.split("|")
      .map((value) => value.trim())
      .filter(Boolean),
  }).map((hit) => {
    const pooled = targetPool.find(
      (p) => p.player_id === hit.player_id && leagueByPlayer.get(p) === hit.league && seasonByPlayer.get(p) === hit.season,
    );
    const tm = pooled?.transfermarkt;
    const peer = pooled ? peerUrlByPlayer.has(pooled) : isPeerToken(hit.league);
    return {
      ...hit,
      ...(peer ? { site: PEER_NAME, external_url: pooled ? peerUrlByPlayer.get(pooled) ?? null : null } : {}),
      photo:
        tm?.photo ?? (peer ? null : getPlayerProfile(hit.player_id, hit.league, hit.season)?.transfermarkt?.photo ?? null),
      info: pooled
        ? {
            position: pooled.position,
            height: pooled.height ?? null,
            foot: pooled.foot ?? null,
            nationality: pooled.nationality ?? null,
            minutes_pct: pooled.minutes_pct ?? null,
            goals: pooled.goals ?? null,
            assists: pooled.assists ?? null,
            archetype: pooled.cluster?.archetype_label ?? pooled.profile ?? null,
            archetype_badge: (pooled.cluster as { hybrid_badge?: string | null } | undefined)?.hybrid_badge ?? null,
            market_value: tm?.market_value ?? null,
            market_value_eur: valueOf(pooled),
            value_is_estimate: tm?.market_value_eur == null && pooled.sada_value != null,
            contract_until: tm?.contract_until ?? null,
            athlete_id: pooled.athlete_id ?? null,
          }
        : undefined,
    };
  });
  const sourceValue = valueOf(source);
  const matches = filtered
    ? ranked
        .filter((hit) => !(Number.isFinite(minSimilarity) && minSimilarity > 0) || hit.similarity >= minSimilarity)
        .filter((hit) => !(source.athlete_id && hit.info?.athlete_id === source.athlete_id))
        .filter((hit) => {
          if (!(Number.isFinite(maxValue) && maxValue > 0)) return true;
          const value = hit.info?.market_value_eur;
          return value != null && value <= maxValue;
        })
        .slice(0, limit)
    : ranked;

  return NextResponse.json({
    from: fromLeague,
    to: [...targets, ...peerTargets],
    seasons: targetSeasons,
    player_id: playerId,
    family: positionFamily,
    pool_size: targetPool.length,
    career_rows: sourceCareer?.rows.length ?? 0,
    group: groupCandidates,
    source_value: sourceValue,
    matches,
  });
}

function readRange(params: URLSearchParams, prefix: string): [number, number] | undefined {
  const min = params.get(`${prefix}_min`);
  const max = params.get(`${prefix}_max`);
  if (min == null || max == null) return undefined;
  return [Number(min), Number(max)];
}
