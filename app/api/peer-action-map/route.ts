import { NextResponse } from "next/server";
import { peerJson } from "@/lib/peerPool.server";
import { isPeerToken, peerLeagueId } from "@/lib/peerSite";

/**
 * Mapa de ações de um atleta do outro site SADA (Comparar mapas com atleta `peer:`):
 * repassa para o `/api/action-map` de lá, com o mesmo cache de 6 h do `peerJson`.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("league") ?? "";
  const league = isPeerToken(raw) ? peerLeagueId(raw) : raw;
  const season = url.searchParams.get("season") ?? "";
  const ss = url.searchParams.get("ss");
  const athleteId = url.searchParams.get("athlete_id");
  if (!/^[a-z0-9-]+$/.test(league) || !/^\d{4}$/.test(season)) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }
  const qs = new URLSearchParams({ league, season });
  if (ss && /^\d+$/.test(ss)) qs.set("ss", ss);
  if (athleteId && /^ath-\d+$/.test(athleteId)) qs.set("athlete_id", athleteId);
  if (url.searchParams.get("v")) qs.set("v", url.searchParams.get("v")!);
  const map = await peerJson<Record<string, unknown>>(`/api/action-map?${qs}`);
  if (!map) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(map, {
    headers: { "Cache-Control": "public, max-age=300, s-maxage=86400, stale-while-revalidate=3600" },
  });
}
