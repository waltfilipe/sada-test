"""Per-game positional features for laterais and meio-campistas (Série A 2026)."""
import json, statistics as st, sys
from pathlib import Path
ROOT = Path("C:/Users/Walt/Desktop/sada-test")
SS = Path("C:/Users/Walt/Desktop/sofascore-download/nacionais")

def load_rows(league, fam):
    d = json.loads((ROOT / f"data/{league}/family-{fam}.json").read_text(encoding="utf-8"))
    return [r for r in d["players"] if r.get("sofascore_id")]

def games(league, year):
    out = []
    for line in (SS / league / year / "partidas.jsonl").read_text(encoding="utf-8").splitlines():
        if line.strip():
            out.append(json.loads(line))
    # última linha por evento vale
    by = {}
    for g in out:
        by[g["event_id"]] = g
    return list(by.values())

def features(league="serie-a", year="2026"):
    targets = {}
    for fam in ("laterais", "meio-campistas"):
        for r in load_rows(league, fam):
            targets[int(r["sofascore_id"])] = fam
    feats = []
    for g in games(league, year):
        for side in ("home", "away"):
            t = g.get(side) or {}
            ps = [p for p in t.get("players") or [] if p.get("x") is not None and (p.get("min") or 0) >= 45]
            if len(ps) < 9:
                continue
            defs = sorted([p for p in ps if p.get("p") == "D"], key=lambda p: abs(p["y"] - 50))
            cbs = defs[:2] if len(defs) <= 4 else defs[:3]
            if not cbs:
                continue
            cb_x = st.mean(p["x"] for p in cbs)
            outf = [p for p in ps if p.get("p") != "G"]
            team_x = st.mean(p["x"] for p in outf)
            mids = sorted([p for p in ps if p.get("p") == "M"], key=lambda p: p["x"])
            for p in ps:
                fam = targets.get(int(p["id"]))
                if not fam:
                    continue
                feats.append({
                    "ss": int(p["id"]), "fam": fam, "ev": g["event_id"], "team": t.get("name"), "form": t.get("formation"),
                    "min": p["min"], "x": p["x"], "y": p["y"], "w": abs(p["y"] - 50), "dcb": p["x"] - cb_x,
                    "dteam": p["x"] - team_x, "pos": p.get("p"), "n_def": len(defs),
                    "mid_rank": next((i for i, m in enumerate(mids) if m["id"] == p["id"]), None), "n_mid": len(mids),
                })
    return feats

if __name__ == "__main__":
    f = features()
    print(len(f))
    import collections
    for fam in ("laterais", "meio-campistas"):
        xs = [r for r in f if r["fam"] == fam]
        for k in ("x", "w", "dcb", "dteam"):
            v = sorted(r[k] for r in xs)
            q = lambda p: round(v[int(p * (len(v) - 1))], 1)
            print(fam, k, [q(p) for p in (0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95)])
        print(fam, collections.Counter(r["pos"] for r in xs), collections.Counter(r["n_def"] for r in xs))
