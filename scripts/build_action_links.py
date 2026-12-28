#!/usr/bin/env python3
"""Ligações entre ações do mesmo atleta no mesmo jogo: condução → chute, drible → chute,
bola recuperada → progressão.

A coleta (``rating-breakdown``) não traz a ordem nem o minuto das ações, mas as coordenadas se
encaixam: a condução termina exatamente no ponto em que começa o passe ou o chute seguinte, e a
bola recuperada tem o mesmo ponto do primeiro passe ou condução. Regras:

- **Condução que terminou em finalização** (``cs``): o fim da condução fica a até 1,5 m do chute
  e não é a origem de um passe do atleta. Um chute vale para uma condução só.
- **Drible que terminou em finalização** (``ds``): drible certo a até 1 m da linha de uma condução
  ``cs``. Drible seguido de chute sem condução registrada fica fora (sobra coincidência demais).
- **Bola recuperada que virou progressão** (``rp``): desarme, interceptação ou recuperação cujo
  ponto é o início de uma condução (exato) ou de um passe (até 0,5 m). Conta se a condução é
  progressiva ou se o passe seguinte (direto ou no fim dessa condução) é progressivo e certo.
  Duas ações defensivas no mesmo ponto são a mesma bola.

Pênalti e falta direta ficam fora. Só o próprio atleta: desarme cuja sobra foi de um companheiro
não conta. Precisão medida contra o acaso (as mesmas ações contra o jogo seguinte do atleta,
Séries A e B, Argentina, Colômbia, Chile e Equador 2026): conduções 96–98%, bolas recuperadas
97–98%, dribles 81–93%. Repetição entre metades da temporada (r): conduções 0,64–0,78, bolas
recuperadas 0,47–0,55; drible é raro (~100 por liga) e só aparece como contagem. São pisos: a
condução só entra quando a coleta a registrou.

Saída: ``data/action-maps/{liga}-{ano}/links.json``::

    {"p": {ss: {"cs": [[jogo, i_condução, i_chute, i_drible|-1], ...],
                "rp": [[jogo, i_defesa, i_condução|-1, i_passe|-1, bits], ...],   # bits: 1 condução, 2 passe
                "wins": n, "cs_p90": x, "rp_p90": x, "pct": {...}}}}

Índices = posição em ``games[].a`` (e em ``shots.json`` para o chute): rode de novo depois de
``build_action_maps.py`` e ``build_shot_maps.py``. Percentil na família do xPass, 450+ min.

Também grava na ficha (``extra_metrics``, fora da nota e da similaridade):
"Conduções que viraram finalização" no card "Progressão" de meio-campistas, meias ofensivos e
atacantes e "Recuperações que viraram progressão" em "Ações Defensivas e Recuperações" de
zagueiros, laterais e meio-campistas. Percentil contra a família do site (450+ min).

    python scripts/build_action_links.py [--dir serie-a-2026] [--no-rows]
"""
from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAPS = ROOT / "data" / "action-maps"
SHOT_M = 1.5
DRIBBLE_M = 1.0
PASS_M = 0.5
REF_MINUTES = 450
MIN_MINUTES = 90
FAMILIES = ("zagueiros", "laterais", "meio-campistas", "extremos", "atacantes")

CS_LABEL = "Conduções que viraram finalização"
RP_LABEL = "Recuperações que viraram progressão"
ROWS = {
    CS_LABEL: ("Conduções Progressivas", {"meio-campistas", "extremos", "atacantes"}),
    RP_LABEL: ("Ações Defensivas e Recuperações", {"zagueiros", "laterais", "meio-campistas"}),
}


def is_progressive(x: float, ex: float | None) -> bool:
    """Régua do Wyscout (30/15/10 m) — igual a isProgressive em lib/actionMap.ts."""
    if ex is None or ex <= x:
        return False
    gain = ex - x
    if x < 50 and ex < 50:
        return gain >= 28.5
    if x < 50:
        return gain >= 14.3
    return gain >= 9.5


def is_progressive_carry(x: float, ex: float | None) -> bool:
    """Condução progressiva (dez/2026): 15 m no próprio campo, 10 m cruzando o meio, 5 m no
    campo de ataque (1 un. = 1,05 m) — igual a isProgressiveCarry em lib/actionMap.ts. Passes
    seguem a régua do Wyscout (30/15/10 m)."""
    if ex is None or ex <= x:
        return False
    gain = ex - x
    if x < 50 and ex < 50:
        return gain >= 14.3
    if x < 50:
        return gain >= 9.5
    return gain >= 4.8



def dist(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 1.05, (a[1] - b[1]) * 0.68)


def dist_to_line(p, a, b) -> float:
    ax, ay, bx, by, px, py = a[0] * 1.05, a[1] * 0.68, b[0] * 1.05, b[1] * 0.68, p[0] * 1.05, p[1] * 0.68
    size = (bx - ax) ** 2 + (by - ay) ** 2
    t = 0 if size == 0 else max(0.0, min(1.0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / size))
    return math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay))


def link_game(acts: list, shots: list[tuple[int, tuple[float, float]]]) -> tuple[list, list, int]:
    passes = [(i, a) for i, a in enumerate(acts) if a[0] in ("p", "c") and a[3] is not None]
    carries = [(i, a) for i, a in enumerate(acts) if a[0] == "bc" and a[3] is not None and a[4] is not None]
    pass_from = {(a[1], a[2]) for a in acts if a[0] in ("p", "c")}

    # condução → chute (pares mais próximos primeiro, um para um)
    pairs = sorted(
        (dist((c[3], c[4]), xy), ci, si)
        for ci, c in carries if (c[3], c[4]) not in pass_from
        for si, xy in shots
    )
    used_c: set[int] = set()
    used_s: set[int] = set()
    cs = []
    for m, ci, si in pairs:
        if m > SHOT_M:
            break
        if ci in used_c or si in used_s:
            continue
        used_c.add(ci)
        used_s.add(si)
        cs.append([ci, si, -1])

    # drible certo na linha dessa condução
    drib = sorted(
        (dist_to_line((a[1], a[2]), acts[row[0]][1:3], acts[row[0]][3:5]), i, k)
        for i, a in enumerate(acts) if a[0] == "dr" and a[5] & 1
        for k, row in enumerate(cs)
    )
    used_d: set[int] = set()
    for m, i, k in drib:
        if m > DRIBBLE_M:
            break
        if i in used_d or cs[k][2] != -1:
            continue
        used_d.add(i)
        cs[k][2] = i

    # bola recuperada → condução/passe
    carry_from = {}
    for ci, c in carries:
        carry_from.setdefault((c[1], c[2]), (ci, c))
    pass_at = {}
    for pi, p in passes:
        pass_at.setdefault((p[1], p[2]), (pi, p))
    carry_end = {(c[3], c[4]) for _i, c in carries}
    free = [(pi, p) for pi, p in passes if (p[1], p[2]) not in carry_end]
    wins: dict[tuple, int] = {}
    for i, a in enumerate(acts):
        if a[0] in ("tk", "int", "rec"):
            wins.setdefault((a[1], a[2]), i)
    used_p: set[int] = set()
    rp = []
    for xy, wi in wins.items():
        carry = carry_from.get(xy)
        nxt = None
        if carry:
            nxt = pass_at.get((carry[1][3], carry[1][4]))
        else:
            near = [(dist(xy, (p[1], p[2])), pi, p) for pi, p in free if pi not in used_p]
            best = min(near, key=lambda r: r[0], default=None)
            if best and best[0] <= PASS_M:
                nxt = (best[1], best[2])
                used_p.add(best[1])
        bits = 0
        if carry and is_progressive_carry(carry[1][1], carry[1][3]):
            bits |= 1
        if nxt and nxt[1][5] & 1 and is_progressive(nxt[1][1], nxt[1][3]):
            bits |= 2
        if bits:
            rp.append([wi, carry[0] if carry else -1, nxt[0] if nxt and bits & 2 else -1, bits])
    return cs, rp, len(wins)


def pct_rank(values: list[float], v: float) -> float:
    if not values:
        return 50.0
    below = sum(1 for x in values if x < v)
    ties = sum(1 for x in values if x == v)
    return round((below + 0.5 * ties) / len(values) * 100, 1)


def build(folder: Path) -> dict[str, dict]:
    shots_path = folder / "shots.json"
    shots = json.loads(shots_path.read_text(encoding="utf-8"))["p"] if shots_path.is_file() else {}
    out: dict[str, dict] = {}
    for path in sorted(folder.glob("[0-9]*.json")):
        blob = json.loads(path.read_text(encoding="utf-8"))
        ss = path.stem
        by_game: dict[int, list] = defaultdict(list)
        for i, s in enumerate(shots.get(ss, {}).get("s", [])):
            if s[8] not in ("pen", "fk"):
                by_game[s[0]].append((i, (s[3], s[4])))
        cs, rp, wins, minutes = [], [], 0, 0
        for g in blob["games"]:
            if g.get("no_outcome"):  # sem certo/errado não dá para validar passe e drible
                continue
            minutes += g.get("min") or 0
            a, b, n = link_game(g["a"], by_game.get(g["e"], []))
            cs += [[g["e"], *row] for row in a]
            rp += [[g["e"], *row] for row in b]
            wins += n
        if not minutes:
            continue
        out[ss] = {
            "fam": (blob.get("ins") or {}).get("fam"), "min": minutes, "cs": cs, "rp": rp, "wins": wins,
            "cs_p90": round(len(cs) * 90 / minutes, 2), "rp_p90": round(len(rp) * 90 / minutes, 2), "pct": {},
        }
    for fam in {v["fam"] for v in out.values()}:
        ref = [v for v in out.values() if v["fam"] == fam and v["min"] >= REF_MINUTES]
        if len(ref) < 8:
            continue
        for key in ("cs_p90", "rp_p90"):
            vals = [v[key] for v in ref]
            for v in out.values():
                if v["fam"] == fam:
                    v["pct"][key] = int(round(pct_rank(vals, v[key])))
    (folder / "links.json").write_text(json.dumps({"p": out}, separators=(",", ":")), encoding="utf-8")
    n_cs, n_rp = sum(len(v["cs"]) for v in out.values()), sum(len(v["rp"]) for v in out.values())
    n_ds = sum(1 for v in out.values() for r in v["cs"] if r[3] >= 0)
    print(f"{folder.name}: {n_cs} conduções e {n_ds} dribles em finalização, {n_rp} recuperações em progressão")
    return out


def fmt(value: float, digits: int = 2) -> str:
    return f"{value:.{digits}f}".replace(".", ",")


def row_for(label: str, v: dict, refs: dict[str, list[float]]) -> dict:
    if label == CS_LABEL:
        n = len(v["cs"])
        drib = sum(1 for r in v["cs"] if r[3] >= 0)
        value, note = v["cs_p90"], f"{n} na temporada" + (f" · {drib} com drible no caminho" if drib else "")
    else:
        by_carry = sum(1 for r in v["rp"] if r[4] & 1)
        by_pass = sum(1 for r in v["rp"] if r[4] & 2)
        n = len(v["rp"])
        value, note = v["rp_p90"], f"{n} na temporada · {by_pass} com passe · {by_carry} conduzindo"
    return {"label": label, "percentile": pct_rank(refs[label], value), "display_value": fmt(value), "note": note}


def set_row(aspects: dict, label: str, anchor: str, row: dict | None) -> None:
    for items in aspects.values():
        for it in items if isinstance(items, list) else []:
            if not isinstance(it, dict) or it.get("label") != anchor:
                continue
            extra = [r for r in it.get("extra_metrics") or [] if r.get("label") != label]
            if row:
                extra.append(row)
            if extra:
                it["extra_metrics"] = extra
            else:
                it.pop("extra_metrics", None)


def apply_rows(folder: Path, links: dict[str, dict]) -> None:
    league = folder.name.rsplit("-", 1)[0]
    ath = json.loads((folder / "index.json").read_text(encoding="utf-8"))["ath"]
    league_dir = ROOT / "data" / league
    total = 0
    for family in FAMILIES:
        path = league_dir / f"family-{family}.json"
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        data = json.loads(text)
        rows = data["players"] if isinstance(data, dict) else data
        mine = {}
        for row in rows:
            v = links.get(str(row.get("sofascore_id") or "")) or links.get(ath.get(str(row.get("athlete_id") or ""), ""))
            if v and v["min"] >= MIN_MINUTES:
                mine[row["player_id"]] = v
        ref = [v for v in mine.values() if v["min"] >= REF_MINUTES]
        refs = {CS_LABEL: [v["cs_p90"] for v in ref], RP_LABEL: [v["rp_p90"] for v in ref]}
        for row in rows:
            v = mine.get(row["player_id"])
            prof = league_dir / "profiles" / f"{row['player_id']}.json"
            p = json.loads(prof.read_text(encoding="utf-8")) if prof.is_file() else {}
            for label, (anchor, fams) in ROWS.items():
                if family not in fams:
                    continue
                new = row_for(label, v, refs) if v else None
                for target in (row, p):
                    if isinstance(target.get("aspects"), dict):
                        set_row(target["aspects"], label, anchor, dict(new) if new else None)
            if p:
                prof.write_text(json.dumps(p, ensure_ascii=False), encoding="utf-8")
            total += bool(v)
        indent = 2 if text.startswith("{\n") else None
        path.write_text(json.dumps(data, ensure_ascii=False, indent=indent), encoding="utf-8")
    print(f"  ficha: {total} linhas de {league}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", action="append", help="pasta em data/action-maps (repetível); padrão: todas")
    ap.add_argument("--no-rows", action="store_true", help="só links.json, sem gravar na ficha")
    args = ap.parse_args()
    for name in args.dir or sorted(p.name for p in MAPS.iterdir() if (p / "index.json").is_file()):
        links = build(MAPS / name)
        if not args.no_rows:
            apply_rows(MAPS / name, links)


if __name__ == "__main__":
    main()
