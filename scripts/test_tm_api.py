"""Smoke test: Transfermarkt internal JSON API (tmapi.transfermarkt.technology).

Exercises the three things engine/transfermarkt.py does today via HTML scraping:
  1. player search by name (incl. hard cases: abbreviated first name, common name)
  2. club squad listing
  3. player profile + market value
"""
from __future__ import annotations

import json
import sys
import time

import requests

BASE = "https://tmapi-alpha.transfermarkt.technology"
HEADERS = {"Accept": "application/json", "User-Agent": "transfermarkt-api"}
S = requests.Session()
S.headers.update(HEADERS)


def get(path: str, **params):
    r = S.get(f"{BASE}{path}", params=params, timeout=20)
    if r.status_code != 200:
        print(f"  !! {path} -> HTTP {r.status_code} {r.text[:120]!r}")
        return None
    body = r.json()
    if not body.get("success"):
        print(f"  !! {path} -> success=false {str(body)[:200]}")
        return None
    return body["data"]


def search(term: str):
    print(f"\n=== quick-search: {term!r} ===")
    data = get("/quick-search", term=term, page=1)
    if not data:
        return []
    result = data.get("result") or {}
    counts = data.get("totalCount") or {}
    print(f"  totalCount: {counts}")
    player_ids = [str(i) for i in (result.get("playerIds") or [])][:10]
    club_ids = [str(i) for i in (result.get("clubIds") or [])][:5]
    print(f"  playerIds: {player_ids}")
    print(f"  clubIds:   {club_ids}")
    if club_ids:
        clubs = get("/clubs", **{"ids[]": club_ids}) or []
        for c in clubs[:5]:
            print(f"    club {c.get('id')}: {c.get('name')}")
    if player_ids:
        players = get("/players", **{"ids[]": player_ids}) or []
        for p in players[:10]:
            mv = ((p.get("marketValueDetails") or {}).get("current") or {})
            print(
                f"    {p.get('id')}: {p.get('name')} | {p.get('lifeDates', {}).get('dateOfBirth')} | "
                f"{(p.get('attributes') or {}).get('positionGroupName')} | mv={mv}"
            )
    return player_ids


def squad(club_id: str, club_name: str):
    print(f"\n=== squad: {club_name} (club {club_id}) ===")
    data = get(f"/club/{club_id}/squad")
    if not data:
        return
    members = data.get("squad") or []
    print(f"  {len(members)} membros; primeiros 8:")
    ids = [str(m["playerId"]) for m in members[:8]]
    players = {str(p["id"]): p for p in (get("/players", **{"ids[]": ids}) or [])}
    for m in members[:8]:
        p = players.get(str(m["playerId"]), {})
        attrs = p.get("attributes") or {}
        mv = ((p.get("marketValueDetails") or {}).get("current") or {})
        print(
            f"    #{m.get('shirtNumber') or '-':>2} {p.get('name', m['playerId']):<28} "
            f"{p.get('lifeDates', {}).get('dateOfBirth', '?'):<10} "
            f"{attrs.get('height', '?')}m | {mv.get('determined', '')}"
        )


def player_detail(player_id: str):
    print(f"\n=== player {player_id} profile + market value ===")
    p = get(f"/player/{player_id}")
    if p:
        attrs = p.get("attributes") or {}
        mv = (p.get("marketValueDetails") or {})
        print(json.dumps({
            "name": p.get("name"),
            "dob": (p.get("lifeDates") or {}).get("dateOfBirth"),
            "height": attrs.get("height"),
            "foot": attrs.get("preferredFootId"),
            "positionGroup": attrs.get("positionGroupName"),
            "contractUntil": attrs.get("contractUntil"),
            "marketValue": mv.get("current"),
            "portraitUrl": (p.get("portraitUrl") or "")[:80],
        }, ensure_ascii=False, indent=2))
    hist = get(f"/player/{player_id}/market-value-history")
    if hist:
        current = (hist.get("current") or {}).get("marketValue") or {}
        entries = hist.get("history") or []
        print(f"  market value atual: {current.get('value')} {current.get('currency')} (em {current.get('determined')})")
        print(f"  historico: {len(entries)} registros; ultimos 3:")
        for e in entries[-3:]:
            m = e.get("marketValue") or {}
            print(f"    {m.get('determined')}: {m.get('value')} {m.get('currency')} (idade {e.get('age')}, clube {e.get('clubId')})")


def main():
    t0 = time.time()

    # 1. Search — the two shapes that break the HTML scraper
    search("Estevao")                       # jovem BR comum
    search("G. Gomez")                      # nome abreviado (scraper HTML retorna 0 hits)
    ids = search("Bastos")                  # nome comum — candidatos de varias ligas
    search("Palmeiras")                     # busca de clube

    # 2. Squad — Palmeiras (id 1023), via clubId confirmado na busca
    squad("1023", "SE Palmeiras")

    # 3. Profile + market value de um jogador BR conhecido
    #     (pega o primeiro id da busca "Estevao" se houver)
    player_detail(ids[0] if ids else "74857")

    print(f"\n=== total: {time.time() - t0:.1f}s ===")


if __name__ == "__main__":
    sys.exit(main())
