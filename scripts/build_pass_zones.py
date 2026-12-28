"""Média da posição por zona para a "Bússola de passes" do mapa de ações.

Para cada liga+temporada em ``data/action-maps/{liga}-{ano}/`` soma, por família do xPass
(``ins.fam``: gk, cb, fb, mf, fw) e atletas com 450+ min, os passes que saem de cada uma das
12 zonas (4 faixas no comprimento × 3 na largura) → ``zones.json``. O site compara o atleta
com essa referência (``lib/passZones.ts`` faz a mesma conta no cliente — mantenha as regras
iguais): direção em 8 setores e em 4 quadrantes (``q``; ``qp`` só progressivos), acerto (só jogos v2), acerto e xPass sem cruzamentos, xPV dos
passes certos, progressivos (régua Wyscout), passes-chave, bolas longas, cruzamentos e xKP.
Escanteios e saídas do meio ficam fora.

    python scripts/build_pass_zones.py            # todas as ligas+anos com mapa
    python scripts/build_pass_zones.py --dir serie-a-2026

Rode depois de ``build_action_maps.py``.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "data" / "action-maps"
MIN_MINUTES = 450
FIELDS = ("n", "nv", "ok", "nvn", "okn", "xpn", "prog", "kp", "ast", "lng", "cross", "fwd")
FLOATS = ("xp", "xpv", "xkp", "dist")


def empty_zone() -> dict:
    z = {k: 0 for k in FIELDS}
    z.update({k: 0.0 for k in FLOATS})
    z["s"] = [0] * 8
    z["q"] = [0] * 4
    z["qp"] = [0] * 4
    return z


def is_progressive(x: float, ex: float) -> bool:
    if ex <= x:
        return False
    gain = ex - x
    if x < 50 and ex < 50:
        return gain >= 28.5
    if x < 50:
        return gain >= 14.3
    return gain >= 9.5


def is_restart(x: float, y: float) -> bool:
    corner = x >= 99 and (y <= 1 or y >= 99)
    kickoff = abs(x - 50) < 1.2 and abs(y - 50) < 1.2
    return corner or kickoff


def zone_of(x: float, y: float) -> int:
    x = min(100.0, max(0.0, x))
    y = min(100.0, max(0.0, y))
    r = min(2, int((100 - y) // (100 / 3)))
    c = min(3, int(x // 25))
    return r * 4 + c


def sector_of(x: float, y: float, ex: float, ey: float) -> int:
    ang = math.atan2((y - ey) * 0.68, (ex - x) * 1.05)
    return int(((ang + math.pi / 8) % (2 * math.pi)) // (math.pi / 4)) % 8


def quadrant_of(x: float, y: float, ex: float, ey: float) -> int:
    """0 = frente, 1 = direita do time (baixo na tela), 2 = trás, 3 = esquerda — igual a quadrantOf."""
    ang = math.atan2((y - ey) * 0.68, (ex - x) * 1.05)
    return int(((ang + math.pi / 4) % (2 * math.pi)) // (math.pi / 2)) % 4


def add_pass(zones: list[dict], a: list, v2: bool) -> None:
    t, x, y, ex, ey, f = a[0], a[1], a[2], a[3], a[4], a[5]
    if t not in ("p", "c", "m") or ex is None or ey is None or is_restart(x, y):
        return
    z = zones[zone_of(x, y)]
    z["n"] += 1
    z["s"][sector_of(x, y, ex, ey)] += 1
    quad = quadrant_of(x, y, ex, ey)
    z["q"][quad] += 1
    xp = a[6] if len(a) > 6 else None
    xpv = a[7] if len(a) > 7 else None
    xkp = a[8] if len(a) > 8 else None
    ok = bool(f & 1)
    if v2:
        z["nv"] += 1
        z["ok"] += ok
        if t != "c" and xp is not None:
            z["nvn"] += 1
            z["okn"] += ok
            z["xp"] += xp
            z["xpn"] += 1
        if ok and xpv is not None:
            z["xpv"] += xpv
    if xkp is not None:
        z["xkp"] += xkp
    if is_progressive(x, ex):
        z["prog"] += 1
        z["qp"][quad] += 1
    z["kp"] += bool(f & 2)
    z["ast"] += bool(f & 8)
    z["lng"] += bool(f & 4)
    z["cross"] += t == "c"
    z["fwd"] += ex > x
    z["dist"] += math.hypot((ex - x) * 1.05, (ey - y) * 0.68)


def build_dir(folder: Path) -> dict:
    out: dict[str, dict] = {}
    for f in sorted(folder.glob("*.json")):
        if f.name in ("index.json", "zones.json"):
            continue
        d = json.loads(f.read_text(encoding="utf-8"))
        ins = d.get("ins") or {}
        fam = ins.get("fam")
        if not fam or (ins.get("min") or 0) < MIN_MINUTES:
            continue
        ref = out.setdefault(fam, {"pool": 0, "zones": [empty_zone() for _ in range(12)]})
        ref["pool"] += 1
        for g in d.get("games") or []:
            v2 = not g.get("no_outcome")
            for a in g.get("a") or []:
                add_pass(ref["zones"], a, v2)
    for ref in out.values():
        for z in ref["zones"]:
            for k in FLOATS:
                z[k] = round(z[k], 3)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", help="pasta em data/action-maps (ex.: serie-a-2026)")
    args = ap.parse_args()
    folders = [ROOT / args.dir] if args.dir else sorted(p for p in ROOT.iterdir() if p.is_dir())
    for folder in folders:
        ref = build_dir(folder)
        (folder / "zones.json").write_text(json.dumps(ref, separators=(",", ":"), sort_keys=True), encoding="utf-8")
        print(folder.name, {fam: r["pool"] for fam, r in sorted(ref.items())})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
