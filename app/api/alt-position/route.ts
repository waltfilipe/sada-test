import { NextResponse } from "next/server";
import { getAltPositionProfile, getAltPositions } from "@/lib/data.server";
import { isLeagueId } from "@/lib/leagues";

/**
 * Segunda posição do atleta (PDF → "Posição analisada").
 * `?league=&player_id=` → lista das posições adaptadas; com `&family=` → a ficha adaptada.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const league = url.searchParams.get("league");
  const playerId = url.searchParams.get("player_id");
  const family = url.searchParams.get("family");
  if (!league || !playerId || !isLeagueId(league) || !/^[a-z0-9-]+$/.test(playerId)) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }
  if (!family) return NextResponse.json({ alts: getAltPositions(playerId, league) });
  const profile = getAltPositionProfile(playerId, family, league);
  if (!profile) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(profile);
}
