#!/usr/bin/env python3
"""Leituras de contexto das finalizações no card "Finalizações" da ficha — Série A e B 2026.

Só meias ofensivos (extremos) e atacantes. Quatro linhas em ``extra_metrics`` do item
"Finalizações" (fora de ``sub_metrics``: não entram na nota da seção nem no selo do card):

- **Gols − xG (sem pênaltis)**: gols sem pênalti − xG sem pênalti.
- **xG/90 com o jogo 0 a 0**: xG dos chutes com o placar 0 a 0 por 90 min em campo nesse
  trecho (90+ min de 0 a 0).
- **Gols decisivos**: gols que empataram ou puseram o time à frente ("11 de 21");
  percentil pelos decisivos por 90.
- **Gols que valeram pontos**: gol da vitória (o nº gols do perdedor + 1 do vencedor, +2)
  e gol que fixou o empate (+1); percentil pelos pontos somados.

Fonte: ``data/action-maps/{liga}-2026/shots.json`` (rode ``build_shot_maps.py`` antes).
Percentil contra a família do site na liga (referência: 450+ min), como em
``apply_action_aspects.py``. Grava family-*.json + profiles/. Rode de novo após rebuilds
de dados ou do mapa de chutes.

    python scripts/apply_shot_aspects.py [--league serie-a]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEASON = "2026"
LEAGUES = ("serie-a", "serie-b")
FAMILIES = ("extremos", "atacantes")
ANCHOR = "Finalizações"
REF_MINUTES = 450
MIN_MINUTES = 90

GXG = "Gols − xG (sem pênaltis)"
XG00 = "xG/90 com o jogo 0 a 0"
DEC = "Gols decisivos"
PTS = "Gols que valeram pontos"


def fmt(value: float, digits: int = 1) -> str:
    return f"{value:.{digits}f}".replace(".", ",")


def signed(value: float) -> str:
    return ("+" if value >= 0 else "−") + fmt(abs(value))


def pct_rank(values: list[float], v: float) -> float:
    if not values:
        return 50.0
    below = sum(1 for x in values if x < v)
    ties = sum(1 for x in values if x == v)
    return round((below + 0.5 * ties) / len(values) * 100, 1)


def readings(c: dict) -> dict[str, float | None]:
    mins = c.get("min") or 0
    npg = (c.get("g") or 0) - (c.get("gp") or 0)
    npxg = c.get("npxg")
    min00 = c.get("min00") or 0
    xg00 = c.get("xg00")
    return {
        GXG: (npg - npxg) if npxg is not None else None,
        XG00: (xg00 * 90 / min00) if xg00 is not None and min00 >= 90 else None,
        DEC: (c.get("dec", 0) * 90 / mins) if mins else None,
        PTS: float(c.get("pts", 0)),
    }


def rows_for(c: dict, vals: dict, refs: dict[str, list[float]]) -> list[dict]:
    out = []
    npg = c.get("g", 0) - c.get("gp", 0)
    if vals[GXG] is not None:
        note = f"{npg} gols · xG {fmt(c.get('npxg', 0))}" + (f" · +{c['gp']} de pênalti" if c.get("gp") else "")
        out.append({"label": GXG, "percentile": pct_rank(refs[GXG], vals[GXG]),
                    "display_value": signed(vals[GXG]), "note": note})
    if vals[XG00] is not None:
        mins00 = f"{c.get('min00', 0):,}".replace(",", ".")
        note = f"{fmt(c.get('xg00', 0))} xG em {mins00} min de 0 a 0 · {c.get('n00', 0)} chutes"
        out.append({"label": XG00, "percentile": pct_rank(refs[XG00], vals[XG00]),
                    "display_value": fmt(vals[XG00], 2), "note": note})
    g = c.get("g", 0)
    out.append({"label": DEC, "percentile": pct_rank(refs[DEC], vals[DEC] or 0.0),
                "display_value": f"{c.get('dec', 0)} de {g}" if g else "0",
                "note": f"{c.get('deq', 0)} empataram · {c.get('dfr', 0)} puseram o time à frente"})
    out.append({"label": PTS, "percentile": pct_rank(refs[PTS], vals[PTS]),
                "display_value": str(c.get("gw", 0) + c.get("gd", 0)),
                "note": f"{c.get('gw', 0)} da vitória · {c.get('gd', 0)} do empate · +{c.get('pts', 0)} pontos"})
    return out


def set_extra(aspects: dict, extra: list[dict] | None) -> bool:
    for items in aspects.values():
        if not isinstance(items, list):
            continue
        for it in items:
            if isinstance(it, dict) and it.get("label") == ANCHOR:
                if extra:
                    it["extra_metrics"] = extra
                else:
                    it.pop("extra_metrics", None)
                return True
    return False


def apply_league(league: str) -> None:
    maps = ROOT / "data" / "action-maps" / f"{league}-{SEASON}"
    index = json.loads((maps / "index.json").read_text(encoding="utf-8"))
    shots = json.loads((maps / "shots.json").read_text(encoding="utf-8"))["p"]

    def ctx_for(row: dict) -> dict | None:
        ss = str(row.get("sofascore_id") or "")
        if ss not in shots:
            ss = index["ath"].get(str(row.get("athlete_id") or ""), "")
        c = (shots.get(ss) or {}).get("c")
        return c if c and (c.get("min") or 0) >= MIN_MINUTES else None

    league_dir = ROOT / "data" / league
    total = 0
    for family in FAMILIES:
        path = league_dir / f"family-{family}.json"
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        rows = data.get("players") if isinstance(data, dict) else data
        ctx = {row["player_id"]: ctx_for(row) for row in rows}
        vals = {pid: readings(c) for pid, c in ctx.items() if c}
        refs: dict[str, list[float]] = {k: [] for k in (GXG, XG00, DEC, PTS)}
        for pid, c in ctx.items():
            if c and c["min"] >= REF_MINUTES:
                for k, v in vals[pid].items():
                    if v is not None:
                        refs[k].append(v)
        for row in rows:
            aspects = row.get("aspects")
            if not isinstance(aspects, dict):
                continue
            c = ctx[row["player_id"]]
            extra = rows_for(c, vals[row["player_id"]], refs) if c else None
            if extra:
                total += 1
            set_extra(aspects, extra)
            prof = league_dir / "profiles" / f"{row['player_id']}.json"
            if prof.is_file():
                p = json.loads(prof.read_text(encoding="utf-8"))
                if isinstance(p.get("aspects"), dict) and set_extra(p["aspects"], extra):
                    prof.write_text(json.dumps(p, ensure_ascii=False), encoding="utf-8")
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(f"{league} {SEASON}: contexto das finalizações em {total} linhas")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", action="append", choices=LEAGUES)
    args = ap.parse_args()
    for league in args.league or LEAGUES:
        apply_league(league)


if __name__ == "__main__":
    main()
