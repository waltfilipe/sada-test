#!/usr/bin/env python3
"""Funções por posição (estrelas 1–5) — bloco ``role_fit`` nas linhas.

Cada família tem 5–7 funções, cada uma com métricas **essenciais** e **complementares**
(percentis da ficha). Encaixe = 0,45·média(essenciais) + 0,25·média(complementares)
+ 0,30·min(essenciais): um essencial fraco derruba a função. ``("inv", k)`` = leitura
inversa (100 − percentil: "pouca finalização"). Sem GPS (muitas ligas não têm).

Ajustes antes do encaixe (por liga+temporada):
- **Posse**: volume defensivo (peso 1) e de passe (peso 0,5) viram o resíduo do percentil
  contra os passes/90 do time (``xprog.team_p90``) e é re-percentilado — chave ``"<rótulo> *"``.
  Meias ofensivos e atacantes não têm ajuste (quase não mudava nada).
- **Abertura / Altura**: percentil do |y−50| e do x médio ponderado por minutos
  (``match_positions.roles``). Ausente = métrica ignorada.

Estrelas: percentil do encaixe contra o pool da **liga em todas as temporadas**
(900+ min; estaduais 450+): ≥90 → 5, ≥70 → 4, ≥40 → 3, ≥15 → 2, senão 1. Linhas abaixo
do mínimo de exibição (450 min; estaduais 270) ficam sem bloco.

Grava ``role_fit = {"fam", "roles": [{"r", "st", "pct"}], "best", "pos"}`` (pos = percentis de Abertura/Altura) em family-*.json
(raiz + seasons/) e profiles/ de toda liga com dados. Rode após rebuilds de dados.

    python scripts/build_role_fit.py [--league serie-a] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

INV = lambda k: ("inv", k)  # noqa: E731

DEF_VOL = ["Interceptações", "Recuperações", "Duelos Defensivos", "Rebatidas"]
PASS_VOL = ["Passes", "Passes Progressivos", "Passes para Terço Final"]

FAMILIES: dict[str, dict] = {
    "zagueiros": {
        "def_vol": DEF_VOL + ["Chutes Bloqueados", "Aéreo"],
        "pass_share": 0.5,
        "roles": {
            "Zagueiro de saída": (
                {"Passes Progressivos *": 1, "Passes *": 1, "Passes Longos": 1},
                {"Conduções Progressivas": 1, "Passes Progressivos (ef)": .6, "Passes Longos (ef)": .5, "Passes para Terço Final *": .7}),
            "Stopper": (
                {"Duelos Defensivos *": 1, "Recuperações *": 1, "Estilo de defesa": 1},
                {"Interceptações *": .8, "Duelos Defensivos (ef)": .5, "Conduções Progressivas": .5}),
            "Zagueiro posicional": (
                {"Aéreo *": 1, "Rebatidas *": 1, "Aéreo (ef)": .7},
                {INV("Estilo de defesa"): .6, "Chutes Bloqueados *": .4, "Erros Totais": .3}),
            "Zagueiro posicional de saída": (
                {"Aéreo *": 1, "Passes Longos": 1, "Aéreo (ef)": .7},
                {"Rebatidas *": .8, INV("Estilo de defesa"): .5, "Passes Longos (ef)": .5, "Chutes Bloqueados *": .3, "Erros Totais": .3}),
            "Zagueiro aberto": (
                {"Conduções Progressivas": 1, "Passes Progressivos *": 1, "Duelos Defensivos *": 1},
                {"Recuperações *": .8, "Interceptações *": .6, "Passes para Terço Final *": .6, "Duelos Defensivos (ef)": .5, "Passes Longos": .5}),
        },
    },
    "laterais": {
        "def_vol": DEF_VOL,
        "pass_share": 0.5,
        "roles": {
            "Lateral base": (
                {"Rebatidas *": 1, "Interceptações *": 1, "Passes Longos": 1, "Tendência de Passe": .8},
                {"Duelos Aéreos": .6, INV("Altura"): .8, INV("Ações Ofensivas"): .8, INV("Conduções Progressivas ao Terço Final"): .5}),
            # ida e volta (como o Box-to-box do meio): ataca e defende; sem leitura de posição
            "Lateral de corredor": (
                {"Ações Ofensivas": 1, "Duelos Defensivos *": 1, "Conduções Progressivas": .8},
                {"Recuperações *": .6, "Conduções Progressivas ao Campo Ofensivo": .5, "Interceptações *": .4, "Duelos Defensivos (ef)": .4}),
            "Lateral por dentro": (
                {"Passes *": 1, "Passes Progressivos *": 1, "Passes Recebidos": .8, INV("Cruzamentos"): .8, INV("Tendência de Passe"): .8},
                {"Passes para Terço Final *": .6, "Passes Progressivos (ef)": .5, "Disputas com Bola (ef)": .4, INV("Abertura"): .6, INV("Toques na Área"): .4}),
            "Ala": (
                {"Cruzamentos": 1, "CPPA": .8, "Passes para Terço Final *": .8},
                {"Cruzamentos (ef)": .4, "Abertura": .8, "Conduções Progressivas": .4, "Passes Chave": .4}),
            "Lateral apoiador": (
                {"1v1 - Ofensivo": 1, "Ações Ofensivas": 1, "Toques na Área": 1},
                {"1v1 Ofensivo no Terço Final": .8, "Finalizações": .5, "Altura": .5, INV("Ações Defensivas e Recuperações"): .7}),
        },
    },
    "meio-campistas": {
        "def_vol": DEF_VOL,
        "pass_share": 0.5,
        "roles": {
            "Half-back": (
                {"Duelos Aéreos": 1, "Passes Longos": 1, "Passes Progressivos *": .6},
                {"Duelos Aéreos (ef)": .4, "Tendência de Passe": .5, "Rebatidas *": .4, "Interceptações *": .4, INV("Ações Ofensivas"): .5}),
            "Médio destruidor": (
                {"Duelos Defensivos *": 1, "Interceptações *": 1},
                {"Recuperações *": .6, "Duelos Defensivos (ef)": .5, "Estilo de defesa": .6}),
            "Médio protetor": (
                {"Rebatidas *": 1, "Duelos Aéreos": 1},
                {"Duelos Aéreos (ef)": .4, "Chutes Bloqueados": .4, INV("Passes Longos"): .6, INV("Passes *"): .4,
                 INV("Ações Ofensivas"): .8, INV("Toques na Área"): .6, INV("Altura"): .4}),
            "Armador recuado": (
                {"Passes *": 1, "Passes Progressivos *": 1, "Passes Recebidos": .8},
                {"Passes Longos": .5, "Passes Progressivos (ef)": .4, INV("Ações Ofensivas"): .8, INV("Toques na Área"): .5}),
            "Box-to-box": (
                {"Duelos Defensivos *": 1, "Ações Ofensivas": 1, "Toques na Área": 1},
                {"Recuperações *": .6, "Conduções Progressivas": .6, "Finalizações": .4, "Altura": .4}),
            "Médio ofensivo": (
                {"Passes Chave": 1, "Passes Criativos": 1, "1v1 - Ofensivo": 1},
                {"Passes para Terço Final *": .6, "Pré Assistências e xA": .6, "Disputas com Bola": .4, "Conduções Progressivas": .4, INV("Abertura"): .6}),
        },
        # cruzar muito não combina com o médio ofensivo (só acima do percentil 50)
        "cross_penalty": ("Médio ofensivo",),
    },
    "extremos": {
        "def_vol": [],
        "pass_share": 0.0,
        "roles": {
            "Extremo aberto": (
                {"Cruzamentos": 1, "1v1 - Ofensivo": 1, "Conduções Progressivas": 1},
                {"Abertura": .8, "Conduções Progressivas ao Terço Final": .5, "Passes para Terço Final *": .4, "Cruzamentos (ef)": .3}),
            "Extremo central de habilidade": (
                {"1v1 - Ofensivo": 1, "Passes Criativos": 1, "Passes Chave": 1},
                {"Disputas com Bola": .5, "1v1 - Ofensivo (ef)": .4, "Pré Assistências e xA": .5, "Conduções Progressivas": .5,
                 INV("Abertura"): .6, INV("Passes *"): .3}),
            "Extremo central de finalização": (
                {"xG": 1, "1v1 - Ofensivo": 1, "Conduções para Área": 1},
                {"Finalizações": .6, "Toques na Área": .5, "1v1 Ofensivo no Terço Final": .5, INV("Passes Chave"): .6, INV("Abertura"): .5}),
            "Camisa 10": (
                {"Passes *": 1, "Passes Chave": 1, "Passes Criativos": 1},
                {"Passes Recebidos": .6, "Pré Assistências e xA": .5, INV("Finalizações"): .6, INV("Conduções Progressivas"): .6,
                 INV("Abertura"): .5, INV("1v1 - Ofensivo"): .6}),
            "Meia-atacante": (
                {"Passes Chave": 1, "xG": 1, "Finalizações": .6},
                {"Pré Assistências e xA": .6, "Passes Criativos": .5, INV("1v1 - Ofensivo"): .5, INV("Conduções para Área"): .4, INV("Abertura"): .5}),
        },
        "cross_penalty": ("Extremo central de habilidade", "Extremo central de finalização", "Camisa 10", "Meia-atacante"),
    },
    "atacantes": {
        "def_vol": [],
        "pass_share": 0.0,
        "roles": {
            "Falso 9": (
                {"Passes Chave": 1, "Passes Criativos": 1, "Passes Recebidos": .8, INV("Finalizações"): .8},
                {"Pré Assistências e xA": .6, "Passes *": .6, "Passes Progressivos *": .4, INV("xG"): .6, INV("Toques na Área"): .5, INV("Duelos Aéreos"): .4}),
            "Segundo atacante": (
                {"Finalizações": 1, "Passes Chave": 1, "1v1 - Ofensivo": .7},
                {"Passes Recebidos": .6, "Passes Criativos": .5, "xG": .5, INV("Recepção de Passes Longos"): .6,
                 INV("Conduções Progressivas"): .5, INV("Duelos Aéreos"): .4}),
            "Atacante de sustentação": (
                {"Duelos Aéreos": 1.3, "Disputas com Bola": .8, "Passes Recebidos": .6},
                {"Aéreo (ef)": .5, "Disputas com Bola (ef)": .5, "Recepção de Passes Longos": .5, INV("Finalizações"): .6,
                 INV("Conduções Progressivas"): .6, INV("1v1 - Ofensivo"): .5}),
            "Atacante de ruptura": (
                {"Conduções Progressivas": 1.2, "Recepção de Passes Longos": 1, "1v1 - Ofensivo": .6},
                {"Conduções para Área": .7, "xG": .5, "Finalizações": .3, INV("Passes Recebidos"): .4, INV("Duelos Aéreos"): .4}),
            "Camisa 9": (
                {"Duelos Aéreos": 1, "Efetividade": 1, "Toques na Área": 1},
                {"Gols": .7, "xG": .6, "Aéreo (ef)": .5, "% Toque na Área": .5, INV("Conduções Progressivas"): .3}),
        },
    },
}


def is_estadual(league: str) -> bool:
    return league.startswith("est-")


def pool_minutes(league: str) -> int:
    return 450 if is_estadual(league) else 900


def show_minutes(league: str) -> int:
    return 270 if is_estadual(league) else 450


def flat(row: dict, family: str) -> dict[str, float]:
    """Percentis da ficha por rótulo (+ " (ef)" para a eficiência do item)."""
    out: dict[str, float] = {}
    zag = family == "zagueiros"
    for sec, items in (row.get("aspects") or {}).items():
        for it in items or []:
            label = it.get("label")
            if not label:
                continue
            if sec == "perfil_construcao" and label == "Passes Progressivos":
                label = "Share Progressivos"
            if it.get("percentile") is not None:
                out[label] = float(it["percentile"])
            if it.get("efficiency_pct") is not None:
                out[label + " (ef)"] = float(it["efficiency_pct"])
            for s in it.get("sub_metrics") or []:
                if s.get("percentile") is None:
                    continue
                if zag:
                    out[s["label"]] = float(s["percentile"])
                else:
                    out.setdefault(s["label"], float(s["percentile"]))
            if zag:
                for s in it.get("extra_metrics") or []:
                    if s.get("percentile") is not None:
                        out[s["label"]] = float(s["percentile"])
    return out


def position_axes(row: dict) -> tuple[float | None, float | None]:
    roles = (row.get("match_positions") or {}).get("roles") or []
    pts = [(x["x"], x["y"], x.get("minutes") or 0) for x in roles if x.get("x") is not None and x.get("y") is not None]
    mins = sum(m for _, _, m in pts)
    if not mins:
        return None, None
    width = sum(abs(y - 50) * m for _, y, m in pts) / mins
    height = sum(x * m for x, _, m in pts) / mins
    return width, height


def g(m: dict, k) -> float | None:
    if isinstance(k, tuple):
        v = m.get(k[1])
        return None if v is None else 100 - v
    return m.get(k)


def wmean(m: dict, w: dict) -> float | None:
    vals = [(g(m, k), x) for k, x in w.items() if g(m, k) is not None]
    return sum(a * b for a, b in vals) / sum(b for _, b in vals) if vals else None


def fit(m: dict, ess: dict, comp: dict) -> float | None:
    e = wmean(m, ess)
    if e is None:
        return None
    c = wmean(m, comp)
    emin = min(g(m, k) for k in ess if g(m, k) is not None)
    return .45 * e + .25 * (c if c is not None else e) + .30 * emin


def stars(p: float) -> int:
    return 5 if p >= 90 else 4 if p >= 70 else 3 if p >= 40 else 2 if p >= 15 else 1


def adjust_season(rows: list[dict], cfg: dict) -> None:
    """Posse + abertura/altura, dentro de uma liga+temporada (in place em r['m'])."""
    t = np.array([r["team_p90"] if r["team_p90"] else np.nan for r in rows], float)
    if np.isnan(t).all():
        t = np.zeros(len(rows))
    t = np.where(np.isnan(t), np.nanmean(t), t)
    vol = [(k, 1.0) for k in cfg["def_vol"]] + [(k, cfg["pass_share"]) for k in PASS_VOL]
    for k, share in vol:
        y = np.array([r["m"].get(k, np.nan) for r in rows], float)
        ok = ~np.isnan(y)
        if not ok.any():
            continue
        if share == 0 or ok.sum() < 10 or np.ptp(t[ok]) == 0:
            adj = y
        else:
            b = np.polyfit(t[ok], y[ok], 1)
            adj = y - share * (np.polyval(b, t) - np.polyval(b, t.mean()))
        if share == 0:
            pc = y[ok]
        else:
            pc = (adj[ok].argsort().argsort() + .5) / ok.sum() * 100
        j = 0
        for i, r in enumerate(rows):
            if ok[i]:
                r["m"][k + " *"] = float(pc[j])
                j += 1
    for key, label in (("wid", "Abertura"), ("hx", "Altura")):
        vals = [r[key] for r in rows if r[key] is not None]
        for r in rows:
            if r[key] is not None:
                r["m"][label] = 100 * (sum(x < r[key] for x in vals) + .5) / len(vals)


def season_files(league_dir: Path, family: str) -> list[tuple[str, Path, bool]]:
    out = []
    root = league_dir / f"family-{family}.json"
    if root.is_file():
        out.append(("root", root, True))
    for p in sorted((league_dir / "seasons").glob(f"*/family-{family}.json")):
        out.append((p.parent.name, p, False))
    return out


def dump_like(path: Path, data, original: str) -> None:
    indent = 2 if original[:2] in ("{\n", "[\n") else None
    path.write_text(json.dumps(data, ensure_ascii=False, indent=indent), encoding="utf-8")


def run_family(league: str, family: str, cfg: dict, dry: bool) -> tuple[int, int]:
    league_dir = DATA / league
    files = season_files(league_dir, family)
    if not files:
        return 0, 0
    loaded = []
    rows: list[dict] = []
    for season, path, is_root in files:
        text = path.read_text(encoding="utf-8")
        data = json.loads(text)
        players = data.get("players") if isinstance(data, dict) else data
        loaded.append((season, path, is_root, text, data, players))
        season_rows = []
        for p in players:
            wid, hx = position_axes(p)
            season_rows.append({
                "src": p, "season": season, "is_root": is_root,
                "minutes": p.get("minutes") or 0,
                "m": flat(p, family),
                "team_p90": (p.get("xprog") or {}).get("team_p90"),
                "wid": wid, "hx": hx,
            })
        adjust_season(season_rows, cfg)
        rows.extend(season_rows)

    names = list(cfg["roles"])
    for r in rows:
        f = {k: fit(r["m"], *cfg["roles"][k]) for k in names}
        cz = r["m"].get("Cruzamentos")
        if cz is not None:
            for k in cfg.get("cross_penalty", ()):
                if f.get(k) is not None:
                    f[k] -= max(0.0, cz - 50) * .4
        r["fit"] = f

    complete = [r for r in rows if None not in r["fit"].values()]
    pool = [r for r in complete if r["minutes"] >= pool_minutes(league)]
    if len(pool) < 30:  # liga pequena: alarga o pool para não ranquear contra meia dúzia
        pool = [r for r in complete if r["minutes"] >= show_minutes(league)]
    if len(pool) < 15:
        pool = []
    sorted_pool = {k: np.sort([r["fit"][k] for r in pool]) for k in names} if pool else {}

    shown = 0
    for r in rows:
        src = r["src"]
        ok = pool and r["minutes"] >= show_minutes(league) and None not in r["fit"].values()
        if not ok:
            src.pop("role_fit", None)
            continue
        out = []
        for k in names:
            v = sorted_pool[k]
            pct = 100 * np.searchsorted(v, r["fit"][k]) / len(v)
            out.append({"r": k, "st": stars(pct), "pct": round(float(pct), 1)})
        best = max(out, key=lambda x: x["pct"])["r"]
        block = {"fam": family, "roles": out, "best": best}
        # percentis que não estão na ficha (posição média por jogo), para o balão das funções
        pos = {lab: round(float(r["m"][lab]), 1) for lab in ("Abertura", "Altura") if r["m"].get(lab) is not None}
        if pos:
            block["pos"] = pos
        src["role_fit"] = block
        shown += 1

    if not dry:
        for season, path, is_root, text, data, players in loaded:
            dump_like(path, data, text)
            if not is_root:
                continue
            prof_dir = league_dir / "profiles"
            for p in players:
                prof = prof_dir / f"{p['player_id']}.json"
                if not prof.is_file():
                    continue
                ptext = prof.read_text(encoding="utf-8")
                pdata = json.loads(ptext)
                if pdata.get("role_fit") == p.get("role_fit"):
                    continue
                if p.get("role_fit") is None:
                    pdata.pop("role_fit", None)
                else:
                    pdata["role_fit"] = p["role_fit"]
                dump_like(prof, pdata, ptext)
    return shown, len(pool)


def leagues() -> list[str]:
    return sorted(p.name for p in DATA.iterdir() if p.is_dir() and any(p.glob("family-*.json")))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", action="append")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    for league in args.league or leagues():
        parts = []
        for family, cfg in FAMILIES.items():
            shown, pool = run_family(league, family, cfg, args.dry_run)
            if shown or pool:
                parts.append(f"{family} {shown} (pool {pool})")
        print(f"{league}: " + (" · ".join(parts) if parts else "sem dados"))


if __name__ == "__main__":
    main()
