"""Classificação por liga + temporada a partir dos jogos de data/match-ratings/{ss}.json.

Cada jogo aparece nos arquivos de todos os atletas que entraram; o id do evento (`ev`)
deduplica. Ordem = pontos por jogo (depois saldo e gols pró), em toda a temporada
(fases de grupo e mata-mata somam). Níveis do adversário: terço de cima (1),
meio (2), terço de baixo (3).

Saída: data/match-ratings/standings.json
  {liga: {temporada: {"n": times, "teams": {nome: [posição, nível, jogos, pts]}}}}
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RATINGS = ROOT / "data" / "match-ratings"
MIN_TEAMS = 6
MIN_GAMES = 3


def main() -> None:
    events: dict[tuple[str, str], dict[int, tuple[str, str, int, int]]] = defaultdict(dict)
    for path in RATINGS.glob("*.json"):
        if not path.stem.isdigit():
            continue
        try:
            games = json.loads(path.read_text(encoding="utf-8")).get("games") or []
        except Exception:
            continue
        for g in games:
            ev, lg, season, sc = g.get("ev"), g.get("lg"), g.get("season"), g.get("sc")
            team, opp, venue = g.get("team"), g.get("opp"), g.get("v")
            if not (ev and lg and season and sc and team and opp and venue in ("h", "a")):
                continue
            try:
                hg, ag = (int(x) for x in sc.split("-"))
            except ValueError:
                continue
            home, away = (team, opp) if venue == "h" else (opp, team)
            events[(lg, str(season))].setdefault(ev, (home, away, hg, ag))

    out: dict[str, dict[str, dict]] = defaultdict(dict)
    for (lg, season), evs in sorted(events.items()):
        tab: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0, 0])  # jogos, pts, gp, gc
        for home, away, hg, ag in evs.values():
            for team, gf, ga in ((home, hg, ag), (away, ag, hg)):
                row = tab[team]
                row[0] += 1
                row[1] += 3 if gf > ga else 1 if gf == ga else 0
                row[2] += gf
                row[3] += ga
        teams = [(t, r) for t, r in tab.items() if r[0] >= MIN_GAMES]
        if len(teams) < MIN_TEAMS:
            continue
        teams.sort(key=lambda tr: (-tr[1][1] / tr[1][0], -(tr[1][2] - tr[1][3]) / tr[1][0], -tr[1][2] / tr[1][0]))
        n = len(teams)
        cut1, cut2 = round(n / 3), round(2 * n / 3)
        out[lg][season] = {
            "n": n,
            "teams": {
                t: [i + 1, 1 if i < cut1 else 2 if i < cut2 else 3, r[0], r[1]] for i, (t, r) in enumerate(teams)
            },
        }
    target = RATINGS / "standings.json"
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{sum(len(v) for v in out.values())} temporadas em {len(out)} ligas -> {target.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
