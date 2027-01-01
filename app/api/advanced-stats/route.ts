import { NextResponse } from "next/server";
import { ADVANCED_SEASONS } from "@/lib/advancedStats";
import { getAdvancedRow } from "@/lib/advancedStats.server";

/** Aba "Avançado" da ficha: `?league=&season=&player_id=&ss=` → linha de coordenadas do atleta. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const league = url.searchParams.get("league") ?? "";
  const season = url.searchParams.get("season") ?? "";
  const playerId = url.searchParams.get("player_id") ?? "";
  const ss = url.searchParams.get("ss");
  if (!ADVANCED_SEASONS[league]?.includes(season) || !/^[a-z0-9-]+$/.test(playerId) || (ss && !/^\d+$/.test(ss))) {
    return NextResponse.json({ row: null });
  }
  return NextResponse.json({ row: getAdvancedRow(league, season, playerId, ss) });
}
