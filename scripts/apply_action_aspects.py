#!/usr/bin/env python3
"""Stats da ficha tirados do mapa de ações (coordenadas SofaScore) — Série A e Série B 2026.

- **Conduções para Área** (/90): condução que começa fora e termina dentro da área
  adversária. Só meias ofensivos (extremos) e atacantes; na ficha vira a 2ª linha do
  cartão "Progressão", abaixo de "Conduções Progressivas".
- **Distância da Condução Progressiva** (m): distância média das conduções
  progressivas (régua do Wyscout 30/15/10 m, mesma de ``isProgressive``), com 8+ na
  temporada. Todas as famílias de linha; na ficha vira mais uma linha do cartão
  "Progressão". Quem só conduz no próprio campo precisa de 30 m para contar — a média
  de zagueiros tende a ser maior pela régua, por isso o percentil é na família.
- **1v1 Ofensivo no Terço Final** (/90 + % certos): dribles tentados no terço final
  (x ≥ 66,7). Entra logo abaixo de "1v1 - Ofensivo" (laterais, meio-campistas, meias
  ofensivos e atacantes — zagueiros não). O % de certos usa só jogos da
  coleta v2 (a v1 não separa certo/errado) e só aparece quando eles cobrem 70%+ dos
  jogos do atleta e há 8+ dribles neles.

Percentil contra a família do site na liga (referência: 450+ min no mapa), mesma régua
de letra do builder. Lê ``data/action-maps/{liga}-2026`` (rode ``build_action_maps.py``
antes) e grava o item em ``aspects`` de family-*.json + profiles/. Rode de novo após
rebuilds de dados ou do mapa de ações.

    python scripts/apply_action_aspects.py [--league serie-a]
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEASON = "2026"
LEAGUES = ("serie-a", "serie-b")
FAMILIES = ("zagueiros", "laterais", "meio-campistas", "extremos", "atacantes")
REF_MINUTES = 450
MIN_MINUTES = 90
BOX_X = 100 - 16.5 / 105 * 100
BOX_HALF = 40.3 / 68 * 50
FINAL_THIRD = 100 * 2 / 3
MIN_DRIBBLES_ACC = 8
KNOWN_SHARE = 0.7

BOX_LABEL = "Conduções para Área"
DRIB_LABEL = "1v1 Ofensivo no Terço Final"
DIST_LABEL = "Distância da Condução Progressiva"
MIN_PROG_CARRIES = 8
ANCHORS = {BOX_LABEL: "Conduções Progressivas", DIST_LABEL: "Conduções Progressivas", DRIB_LABEL: "1v1 - Ofensivo"}
# famílias do site que recebem cada stat
STAT_FAMILIES = {
    BOX_LABEL: {"extremos", "atacantes"},
    DRIB_LABEL: {"laterais", "meio-campistas", "extremos", "atacantes"},
    DIST_LABEL: set(FAMILIES),
}


def is_progressive(x: float, ex: float | None) -> bool:
    """Régua do Wyscout (30/15/10 m; 1 un. = 1,05 m) — igual a isProgressive em lib/actionMap.ts."""
    if ex is None or ex <= x:
        return False
    gain = ex - x
    if x < 50 and ex < 50:
        return gain >= 28.5
    if x < 50:
        return gain >= 14.3
    return gain >= 9.5


def in_box(x: float, y: float) -> bool:
    return x >= BOX_X and abs(y - 50) <= BOX_HALF


def grade(pct: float) -> str:
    for cut, letter in ((85, "A"), (75, "B+"), (65, "B"), (55, "B-"), (45, "C+"), (35, "C"), (25, "C-")):
        if pct >= cut:
            return letter
    return "D"


def fmt(value: float, digits: int = 1) -> str:
    return f"{value:.{digits}f}".replace(".", ",")


def season_stats(path: Path) -> dict:
    blob = json.loads(path.read_text(encoding="utf-8"))
    games = blob.get("games") or []
    minutes = sum(g.get("min") or 0 for g in games)
    box = drib = 0
    prog_d: list[float] = []
    k_games = k_drib = k_ok = 0
    for g in games:
        known = not g.get("no_outcome")
        k_games += int(known)
        for a in g["a"]:
            t, x, y, ex, ey, f = a[0], a[1], a[2], a[3], a[4], a[5]
            if t == "bc" and ex is not None and ey is not None:
                if in_box(ex, ey) and not in_box(x, y):
                    box += 1
                if is_progressive(x, ex):
                    prog_d.append(math.hypot((ex - x) * 1.05, (ey - y) * 0.68))
            elif t == "dr" and x >= FINAL_THIRD:
                drib += 1
                if known:
                    k_drib += 1
                    k_ok += int(bool(f & 1))
    acc = None
    if games and k_games / len(games) >= KNOWN_SHARE and k_drib >= MIN_DRIBBLES_ACC:
        acc = k_ok / k_drib * 100
    dist = sum(prog_d) / len(prog_d) if len(prog_d) >= MIN_PROG_CARRIES else None
    return {"min": minutes, "box": box, "drib": drib, "drib_acc": acc, "prog_dist": dist}


def pct_rank(values: list[float], v: float) -> float:
    if not values:
        return 50.0
    below = sum(1 for x in values if x < v)
    ties = sum(1 for x in values if x == v)
    return round((below + 0.5 * ties) / len(values) * 100, 1)


def place(aspects: dict, item: dict) -> bool:
    """Põe o item logo abaixo da âncora (no mesmo bloco); troca o antigo se já existir."""
    anchor = ANCHORS[item["label"]]
    for items in aspects.values():
        if not isinstance(items, list):
            continue
        for i in range(len(items) - 1, -1, -1):
            if isinstance(items[i], dict) and items[i].get("label") == item["label"]:
                items.pop(i)
    for items in aspects.values():
        if not isinstance(items, list):
            continue
        for i, it in enumerate(items):
            if isinstance(it, dict) and it.get("label") == anchor:
                items.insert(i + 1, item)
                return True
    return False


def drop(aspects: dict) -> None:
    for items in aspects.values():
        if isinstance(items, list):
            items[:] = [it for it in items if not (isinstance(it, dict) and it.get("label") in ANCHORS)]


def apply_league(league: str) -> None:
    maps = ROOT / "data" / "action-maps" / f"{league}-{SEASON}"
    index = json.loads((maps / "index.json").read_text(encoding="utf-8"))
    cache: dict[str, dict] = {}

    def stats_for(row: dict) -> dict | None:
        ss = str(row.get("sofascore_id") or "")
        if ss not in index["ss"]:
            ss = index["ath"].get(str(row.get("athlete_id") or ""), "")
        if not ss:
            return None
        if ss not in cache:
            cache[ss] = season_stats(maps / f"{ss}.json")
        s = cache[ss]
        return s if s["min"] >= MIN_MINUTES else None

    league_dir = ROOT / "data" / league
    total = 0
    for family in FAMILIES:
        path = league_dir / f"family-{family}.json"
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        rows = data.get("players") if isinstance(data, dict) else data
        st = {row["player_id"]: stats_for(row) for row in rows}
        ref = [s for s in st.values() if s and s["min"] >= REF_MINUTES]
        box_ref = [s["box"] * 90 / s["min"] for s in ref]
        drib_ref = [s["drib"] * 90 / s["min"] for s in ref]
        acc_ref = [s["drib_acc"] for s in ref if s["drib_acc"] is not None]
        dist_ref = [s["prog_dist"] for s in ref if s["prog_dist"] is not None]
        for row in rows:
            aspects = row.get("aspects")
            if not isinstance(aspects, dict):
                continue
            s = st[row["player_id"]]
            items = []
            if s:
                box90 = s["box"] * 90 / s["min"]
                pct = pct_rank(box_ref, box90)
                items.append({"label": BOX_LABEL, "kind": "metric", "grade": grade(pct), "percentile": pct,
                              "stats": [], "display_value": fmt(box90)})
                d90 = s["drib"] * 90 / s["min"]
                pct = pct_rank(drib_ref, d90)
                item = {"label": DRIB_LABEL, "kind": "metric", "grade": grade(pct), "percentile": pct,
                        "stats": [], "display_value": fmt(d90)}
                if s["drib_acc"] is not None and len(acc_ref) >= 8:
                    item["efficiency_pct"] = pct_rank(acc_ref, s["drib_acc"])
                    item["efficiency_value"] = f"{round(s['drib_acc'])}%"
                items.append(item)
                if s["prog_dist"] is not None and len(dist_ref) >= 8:
                    pct = pct_rank(dist_ref, s["prog_dist"])
                    items.append({"label": DIST_LABEL, "kind": "metric", "grade": grade(pct), "percentile": pct,
                                  "stats": [], "display_value": f"{fmt(s['prog_dist'])} m"})
                total += 1
            targets = [aspects]
            prof = league_dir / "profiles" / f"{row['player_id']}.json"
            p = json.loads(prof.read_text(encoding="utf-8")) if prof.is_file() else None
            if p is not None and isinstance(p.get("aspects"), dict):
                targets.append(p["aspects"])
            items = [it for it in items if family in STAT_FAMILIES[it["label"]]]
            for asp in targets:
                drop(asp)
                for it in items:
                    place(asp, dict(it))
            if p is not None and len(targets) > 1:
                prof.write_text(json.dumps(p, ensure_ascii=False), encoding="utf-8")
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(f"{league} {SEASON}: stats do mapa de ações em {total} linhas")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", action="append", choices=LEAGUES)
    args = ap.parse_args()
    for league in args.league or LEAGUES:
        apply_league(league)


if __name__ == "__main__":
    main()
