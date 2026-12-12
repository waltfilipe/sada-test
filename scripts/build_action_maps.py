#!/usr/bin/env python3
"""Mapa de ações por atleta (coordenadas do SofaScore ``rating-breakdown``).

Fonte: {SOFASCORE_DIR}/<grupo>/<liga>/<ano>/acoes.jsonl (``allmatch/fetch_action_coords.py``)
+ partidas.jsonl da mesma pasta (data, rodada, adversário, placar, minutos).

Saída: data/action-maps/{liga}-{ano}/{ss_id}.json — jogo a jogo::

    {"ss": 1, "lg": "serie-a", "season": "2026",
     "games": [{"e": 1, "d": "2026-01-28", "rd": 1, "opp": "Palmeiras", "v": "h",
                "sc": "0-1", "min": 90, "a": [[t, x, y, ex, ey, f], ...]}]}

Ação: t = tipo (p passe, c cruzamento, bc condução, dr drible, rec recuperação,
tk desarme, int interceptação, clr corte, blk bloqueio …), x = direção de ataque
(0→100), y = 0 direita → 100 esquerda, ex/ey = fim (passe/condução) ou null,
f = bits (1 certo, 2 passe-chave, 4 bola longa, 8 assistência). Jogo da coleta v1
leva ``"no_outcome": true`` — o bit 1 não vale e o site esconde certo/errado.
Também grava ``index.json`` por liga+ano: ``ss`` (ss_id → nº de jogos) e ``ath``
(athlete_id → ss_id pela âncora ``sofascore["{liga}/{ano}"]`` de athletes.json —
reserva para linha sem ``sofascore_id``). Rode de novo depois da cadeia de identidade.

Leituras (``engine/action_insights.py``): cada passe ganha ``[xp, xpv, xkp, cl]`` depois
dos bits (xPass da posição, valor do passe certo, chance de passe-chave, padrão 0–4),
cada condução ``[cv]`` (xT ganho) e cada drible ``[zv]`` (xT do local); o arquivo ganha
``ins`` (5 maiores padrões de passe + números por 90 com percentil na família).
O xPV só sai com ``--engine`` (pasta backend/ do xpv-xp_site); sem ele fica null.

    python scripts/build_action_maps.py --engine <xpv-xp_site>/backend   # todas as ligas+anos
    python scripts/build_action_maps.py --liga serie-a --ano 2026 --engine <...>
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "action-maps"
SS_DIR = Path(os.environ.get("SOFASCORE_DIR") or ROOT.parent / "sofascore-download")
sys.path.insert(0, str(ROOT / "scripts"))
# pasta do coletor → id da liga no site
SITE_LEAGUE = {"nacionais": lambda slug: slug, "estaduais": lambda slug: f"est-{slug}"}


_ATHLETES: dict | None = None


def athletes() -> dict:
    global _ATHLETES
    if _ATHLETES is None:
        path = ROOT / "data" / "cross-season" / "athletes.json"
        _ATHLETES = json.loads(path.read_text(encoding="utf-8")).get("athletes", {}) if path.exists() else {}
    return _ATHLETES


def read_jsonl(path: Path) -> list[dict]:
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            try:
                out.append(json.loads(line))
            except ValueError:
                pass
    return out


def build(acoes: Path, grupo: str, slug: str, ano: str, engine: Path | None = None) -> None:
    from engine.action_insights import enrich_league

    league = SITE_LEAGUE[grupo](slug)
    matches = {int(m["event_id"]): m for m in read_jsonl(acoes.with_name("partidas.jsonl"))}
    per_player: dict[str, list[dict]] = {}
    # jogo rebaixado com --atualizar aparece de novo no fim do arquivo: vale a última linha
    latest = {int(rec["event_id"]): rec for rec in read_jsonl(acoes)}
    for eid, rec in latest.items():
        # coleta v1 não separa certo/errado (o SofaScore omite "outcome" no erro)
        has_outcome = int(rec.get("v") or 1) >= 2
        m = matches.get(eid)
        if not m:
            continue
        sides = {}
        for side in ("home", "away"):
            for p in (m.get(side) or {}).get("players", []):
                sides[str(p["id"])] = (side, p)
        date = datetime.fromtimestamp(int(m["ts"]), tz=timezone.utc).strftime("%Y-%m-%d") if m.get("ts") else None
        hs, as_ = (m.get("score") or [None, None])[:2]
        for pid, acts in rec["players"].items():
            if pid not in sides or not acts:
                continue
            side, p = sides[pid]
            home = side == "home"
            opp = (m["away"] if home else m["home"]).get("name")
            sc = f"{hs}-{as_}" if home else f"{as_}-{hs}"
            game = {
                "e": eid, "d": date, "rd": m.get("round"), "opp": opp,
                "v": "h" if home else "a", "sc": sc if hs is not None else None,
                "min": p.get("min"), "a": acts, "_pos": p.get("p"),
            }
            if not has_outcome:
                game["no_outcome"] = True
            per_player.setdefault(pid, []).append(game)
    insights = enrich_league(per_player, {}, matches, engine)
    for games in per_player.values():
        for g in games:
            g.pop("_pos", None)
    dest = OUT / f"{league}-{ano}"
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    counts = {}
    for pid, games in per_player.items():
        games.sort(key=lambda g: (g["d"] or "", g["e"]))
        blob = {"ss": int(pid), "lg": league, "season": ano, "ins": insights.get(pid), "games": games}
        (dest / f"{pid}.json").write_text(json.dumps(blob, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        counts[pid] = len(games)
    # athlete_id → ss pela âncora do registro (linha sem sofascore_id carimbado, ex.: Flaco López)
    ath = {}
    for aid, rec in athletes().items():
        ss = str((rec.get("sofascore") or {}).get(f"{league}/{ano}") or "")
        if ss in counts:
            ath[aid] = ss
    index = {"ss": counts, "ath": ath}
    (dest / "index.json").write_text(json.dumps(index, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    n_games = len({g["e"] for gs in per_player.values() for g in gs})
    print(f"{league} {ano}: {len(per_player)} atletas, {n_games} jogos -> {dest.relative_to(ROOT)}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--liga", help="slug no coletor (serie-a, paulista-a2 …)")
    ap.add_argument("--ano")
    ap.add_argument("--engine", type=Path, help="pasta backend/ do xpv-xp_site (xPV por passe)")
    args = ap.parse_args()
    found = 0
    for grupo in ("nacionais", "estaduais"):
        for acoes in sorted((SS_DIR / grupo).glob("*/*/acoes.jsonl")):
            slug, ano = acoes.parent.parent.name, acoes.parent.name
            if (args.liga and slug != args.liga) or (args.ano and ano != args.ano):
                continue
            build(acoes, grupo, slug, ano, args.engine)
            found += 1
    if not found:
        print(f"nenhum acoes.jsonl em {SS_DIR}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
