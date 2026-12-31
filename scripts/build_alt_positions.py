#!/usr/bin/env python3
"""Avaliação do atleta numa segunda posição (PDF: "posição analisada").

Atleta da temporada corrente que jogou 300+ min e 20%+ dos minutos (posição por jogo do
SofaScore, `match_positions.roles`) numa família diferente da sua ganha uma ficha
adaptada: a linha dele entra no pool daquela família (mesmas fontes do build_league) e
recebe percentis, aspectos, perfil e nota contra os jogadores da posição — sem entrar
na amostra de referência, então ninguém mais muda.

Saída: data/{liga}/alt-positions/{player_id}--{família}.json (ficha completa: blocos
que não dependem da posição — foto, valor, mapa de calor, GPS, posição por jogo — vêm
da ficha original) + data/{liga}/alt-positions/index.json
  {player_id: [{"family": f, "minutes": m, "share": %}]}

Uso: python scripts/build_alt_positions.py [--league serie-a ...]
Rode após rebuilds de dados (lê players.json/profiles e match_positions).
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from collections import Counter
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import pandas as pd

from engine.json_util import dumps_json
from engine.leagues import LEAGUES
from engine.load_data import load_players_dataframe
from engine.measures import attach_base_measures
from engine.pool_reference import reference_pool
from engine.positions import (
    POSITION_FAMILIES,
    attach_aspect_percentiles,
    build_player_payload,
    compute_family_metrics,
)
from engine.sofascore import attach_sofascore_metrics

ROOT = SCRIPTS_DIR.parent
DATA_DIR = ROOT / "data"
DEFAULT_LEAGUES = ["serie-a", "serie-b", "serie-c"]
MIN_MINUTES = 300
MIN_SHARE = 0.20
ALT = "__alt"

ROLE_FAMILY = {
    "CB_R": "zagueiros",
    "CB_C": "zagueiros",
    "CB_L": "zagueiros",
    "RB": "laterais",
    "LB": "laterais",
    "RWB": "laterais",
    "LWB": "laterais",
    "DM": "meio-campistas",
    "CM": "meio-campistas",
    "RM": "extremos",
    "LM": "extremos",
    "AM": "extremos",
    "RW": "extremos",
    "LW": "extremos",
    "ST": "atacantes",
}
# posição Wyscout que a cópia da linha recebe, pela função dominante na família
ROLE_POSITION = {
    "CB_R": "Zagueiro",
    "CB_C": "Zagueiro",
    "CB_L": "Zagueiro",
    "RB": "Lateral Direito",
    "RWB": "Lateral Direito",
    "LB": "Lateral Esquerdo",
    "LWB": "Lateral Esquerdo",
    "DM": "Meio-campista",
    "CM": "Meio-campista",
    "RM": "Extremo Direito",
    "RW": "Extremo Direito",
    "LM": "Extremo Esquerdo",
    "LW": "Extremo Esquerdo",
    "AM": "Meia Ofensivo",
    "ST": "Atacante",
}
# blocos da ficha que dependem da posição avaliada: saem da ficha adaptada
FAMILY_BOUND = {"xprog", "role_fit", "pass_value", "percentiles", "ranks", "similar", "hist_pool"}


def candidates(league_id: str) -> dict[str, list[dict]]:
    """player_id -> [{family, minutes, share, position}] das famílias secundárias."""
    data = json.loads((DATA_DIR / league_id / "players.json").read_text(encoding="utf-8"))
    rows = data["players"] if isinstance(data, dict) else data
    out: dict[str, list[dict]] = {}
    for row in rows:
        mp = row.get("match_positions") or {}
        total = mp.get("minutes") or 0
        if not total:
            continue
        minutes: Counter[str] = Counter()
        lead: dict[str, tuple[int, str]] = {}
        for role in mp.get("roles") or []:
            fam = ROLE_FAMILY.get(role.get("code"))
            if not fam:
                continue
            minutes[fam] += role.get("minutes") or 0
            if (role.get("minutes") or 0) > lead.get(fam, (-1, ""))[0]:
                lead[fam] = (role.get("minutes") or 0, role["code"])
        alts = [
            {
                "family": fam,
                "minutes": int(m),
                "share": round(100 * m / total, 1),
                "position": ROLE_POSITION[lead[fam][1]],
            }
            for fam, m in minutes.most_common()
            if fam != row.get("position_family") and m >= MIN_MINUTES and m / total >= MIN_SHARE
        ]
        if alts:
            out[str(row["player_id"])] = alts
    return out


def build(league_id: str) -> int:
    league = LEAGUES[league_id]
    wanted = candidates(league_id)
    out_dir = DATA_DIR / league_id / "alt-positions"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    if not wanted:
        print(f"{league_id}: nenhum atleta com segunda posição")
        return 0
    raw_df = load_players_dataframe(league_id)
    df = attach_base_measures(raw_df)
    df = attach_sofascore_metrics(df, path=league["defensive_csv"], require_club=league_id.startswith("est"))
    df = df[df["Posição"] != "Goleiro"].copy()
    df["player_id"] = df["player_id"].astype(str)

    out_dir.mkdir(parents=True, exist_ok=True)
    index: dict[str, list[dict]] = {}
    written = 0
    for family_key in POSITION_FAMILIES:
        picks = {pid: alt for pid, alts in wanted.items() for alt in alts if alt["family"] == family_key}
        if not picks:
            continue
        copies = df[df["player_id"].isin(picks)].copy()
        if copies.empty:
            continue
        copies["Posição"] = copies["player_id"].map(lambda pid: picks[pid]["position"])
        copies["player_id"] = copies["player_id"] + ALT
        alt_ids = set(copies["player_id"])
        pool_df = pd.concat([df, copies], ignore_index=True)
        computed = compute_family_metrics(pool_df, family_key, publish_all=True, exclude_reference=alt_ids)
        reference_index = computed.attrs.get("reference_index")
        with reference_pool(reference_index):
            computed = attach_aspect_percentiles(computed)
        pool_size = int((~computed["player_id"].isin(alt_ids)).sum())
        for _, row in computed[computed["player_id"].isin(alt_ids)].iterrows():
            pid = str(row["player_id"]).removesuffix(ALT)
            profile_path = DATA_DIR / league_id / "profiles" / f"{pid}.json"
            if not profile_path.is_file():
                continue
            base = json.loads(profile_path.read_text(encoding="utf-8"))
            payload = build_player_payload(row, family_key, pool_size)
            card = {k: v for k, v in base.items() if k not in FAMILY_BOUND}
            for key, value in payload.items():
                if key in ("player_id", "name", "club", "label", "transfermarkt"):
                    continue
                card[key] = value
            card["player_id"] = pid
            card["position_family"] = family_key
            card["alt_position"] = {
                "family": family_key,
                "home_family": base.get("position_family"),
                "home_position": base.get("position"),
                "minutes": picks[pid]["minutes"],
                "share": picks[pid]["share"],
            }
            (out_dir / f"{pid}--{family_key}.json").write_text(dumps_json(card), encoding="utf-8")
            index.setdefault(pid, []).append(
                {"family": family_key, "minutes": picks[pid]["minutes"], "share": picks[pid]["share"]}
            )
            written += 1
    (out_dir / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{league_id}: {written} fichas adaptadas ({len(index)} atletas)")
    return written


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--league", action="append", help="liga (repete); padrão: Série A, B e C")
    args = parser.parse_args()
    for league_id in args.league or DEFAULT_LEAGUES:
        build(league_id)


if __name__ == "__main__":
    main()
