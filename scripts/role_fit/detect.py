"""Protótipo: função exercida por jogo (espaço) + estilo da temporada + estrelas por função."""
import json, collections, statistics as st
from pathlib import Path
from games import features, load_rows, ROOT

LEAGUE, YEAR = "serie-a", "2026"
FAM_SLOTS = {"laterais": {"RB", "LB", "RWB", "LWB"}, "meio-campistas": {"DM", "CM"}}

def stars(p):
    return 5 if p >= 90 else 4 if p >= 70 else 3 if p >= 40 else 2 if p >= 15 else 1

def pct_of(row, label, sub=None):
    for items in row["aspects"].values():
        for it in items if isinstance(items, list) else []:
            if not isinstance(it, dict) or it.get("label") != label:
                continue
            if sub is None:
                return it.get("percentile")
            for s in it.get("sub_metrics") or []:
                if s.get("label") == sub:
                    return s.get("percentile")
    return None

prem = json.loads((ROOT / f"data/premium-stats/{LEAGUE}-{YEAR}.json").read_text(encoding="utf-8"))["p"]

def P(row, key):
    """'Label' | 'Label>Sub' | 'prem:key' | 'gps:key'"""
    if key.startswith("prem:"):
        v = prem.get(str(row["sofascore_id"])) or {}
        return (v.get("pct") or {}).get(key[5:])
    if key.startswith("gps:"):
        return ((row.get("physical_run") or {}).get("percentiles") or {}).get(key[4:])
    if ">" in key:
        a, b = key.split(">")
        return pct_of(row, a, b)
    return pct_of(row, key)

def mean_of(row, keys):
    vals = [P(row, k) for k in keys]
    vals = [v for v in vals if v is not None]
    return sum(vals) / len(vals) if len(vals) >= max(2, len(keys) // 2) else None

ROLES = {
  "laterais": {
    "Lateral": ("Full-Back", ["Ações Defensivas e Recuperações", "Saldo Defensivo", "Duelos Aéreos", "Distribuição", "prem:def.val_p90", "prem:loss.cost_p90"]),
    "Lateral por dentro": ("Inside Full-Back", ["Saldo Defensivo", "Distribuição", "Passes Progressivos", "Ações Defensivas e Recuperações>Interceptações", "prem:def.val_p90", "prem:loss.danger_p90"]),
    "Ala por dentro": ("Inside Wing-Back", ["Passes Progressivos", "Passes para Terço Final", "Distribuição", "prem:prog.pass_m_p90", "prem:val.net_p90", "prem:recv.xt_mean"]),
    "Ala armador": ("Playmaking Wing-Back", ["Passes para Terço Final", "Passes Chave", "Passes Criativos", "prem:xa.xa_p90", "prem:sca.p90", "prem:val.gain_p90"]),
    "Ala": ("Wing-Back", ["Conduções Progressivas", "Cruzamentos", "Ações Defensivas e Recuperações", "prem:prog.total_m_p90", "gps:sprints_p90", "gps:high_speed_km_p90"]),
    "Ala avançado": ("Advanced Wing-Back", ["Cruzamentos", "Passes Chave", "1v1 Ofensivo no Terço Final", "Conduções Progressivas ao Terço Final", "prem:sca.p90", "prem:xa.cb_p90"]),
  },
  "meio-campistas": {
    "Volante": ("Defensive Midfielder", ["Ações Defensivas e Recuperações", "Saldo Defensivo", "Ações Defensivas e Recuperações>Interceptações", "Distribuição", "prem:def.val_p90", "prem:loss.danger_p90"]),
    "Volante entre zagueiros": ("Half Back", ["Distribuição", "Passes Longos", "Duelos Aéreos", "Saldo Defensivo", "prem:def.val_p90", "prem:loss.cost_p90"]),
    "Armador recuado": ("Deep-Lying Playmaker", ["Passes Progressivos", "Passes Longos", "Passes para Terço Final", "Distribuição", "prem:prog.pass_m_p90", "prem:val.gain_p90"]),
    "Meio-campista": ("Central Midfielder", ["Distribuição", "Ações Defensivas e Recuperações", "Conduções Progressivas", "Passes para Terço Final", "Saldo Defensivo", "prem:val.net_p90"]),
    "Armador de meio-campo": ("Midfield Playmaker", ["Passes para Terço Final", "Passes Chave", "Passes Criativos", "prem:xa.xa_p90", "prem:sca.p90", "prem:recv.xt_mean"]),
    "Box-to-box": ("Box-To-Box Midfielder", ["Conduções Progressivas", "Toques na Área" if False else "Ofensividade", "Ações Defensivas e Recuperações", "prem:sca.p90", "prem:press.p90", "gps:kilometers_p90"]),
    "Meia de corredor": ("Channel Midfielder", ["Conduções Progressivas ao Terço Final", "Passes Chave", "Ofensividade", "prem:recv.ft_in_pct", "prem:press.p90", "gps:sprints_p90"]),
  },
}
PROFILE_ROLES = {
  "laterais": {"Defensivo": ["Lateral", "Lateral por dentro"], "Construtor": ["Ala por dentro", "Ala armador", "Lateral por dentro"], "Ofensivo": ["Ala avançado", "Ala"]},
  "meio-campistas": {"Contenção": ["Volante", "Volante entre zagueiros"], "Construtor": ["Armador recuado", "Armador de meio-campo", "Meio-campista"], "Box-to-box": ["Box-to-box", "Meia de corredor"]},
}

def style(row, fam):
    if fam == "laterais":
        create = mean_of(row, ["Passes Progressivos", "Passes para Terço Final", "Passes Chave", "prem:xa.xa_p90"])
        cross = P(row, "Cruzamentos")
        return {"create": create, "cross": cross}
    return {
        "pass": mean_of(row, ["Passes Progressivos", "Passes para Terço Final", "Distribuição", "Passes Longos", "prem:prog.pass_m_p90"]),
        "def": mean_of(row, ["Ações Defensivas e Recuperações", "Saldo Defensivo", "Ações Defensivas e Recuperações>Interceptações", "prem:def.val_p90"]),
        "run": mean_of(row, ["Conduções Progressivas", "Ofensividade", "prem:sca.p90", "prem:press.p90"]),
    }

def game_role(fam, g, sty):
    if fam == "laterais":
        narrow = g["w"] < 28
        if narrow:
            return "Lateral por dentro" if g["dcb"] < 10 else "Ala por dentro"
        back3 = g.get("slot") in ("RWB", "LWB")
        if g["dcb"] < 14 and not back3:
            return "Lateral"
        playmaker = (sty["create"] or 0) >= 65 and (sty["cross"] or 0) < 50
        if playmaker:
            return "Ala armador"
        return "Ala avançado" if g["dcb"] >= 20 else "Ala"
    # meio-campistas
    if g["dcb"] < 4.5 and g["w"] < 12:
        return "Volante entre zagueiros"
    s = {k: (v or 0) for k, v in sty.items()}
    deep = g["mid_rank"] == 0 and g["dcb"] < 13 or g["dcb"] < 9
    if deep:
        return "Armador recuado" if s["pass"] >= 60 and s["pass"] >= s["def"] + 5 else "Volante"
    if g["w"] >= 15:
        return "Meia de corredor"
    top = max(s, key=s.get)
    if g["dcb"] >= 19:
        return "Armador de meio-campo" if s["pass"] > s["run"] + 10 else "Box-to-box"
    if s[top] < 50 or max(s.values()) - min(s.values()) < 10:
        return "Meio-campista"
    return {"pass": "Armador de meio-campo", "run": "Box-to-box", "def": "Meio-campista"}[top]

def run():
    feats = features(LEAGUE, YEAR)
    slots = {}
    for f in feats:
        mr = ROOT / f"data/match-ratings/{f['ss']}.json"
        if f["ss"] not in slots:
            slots[f["ss"]] = {}
            if mr.is_file():
                for g in json.loads(mr.read_text(encoding="utf-8"))["games"]:
                    slots[f["ss"]][g.get("ev")] = (g.get("role"), g.get("form"))
    out = {}
    for fam in ("laterais", "meio-campistas"):
        rows = [r for r in load_rows(LEAGUE, fam) if r["minutes"] >= 450]
        # escore por função → percentil na família → estrelas
        scores = {role: {} for role in ROLES[fam]}
        for r in rows:
            for role, (_fm, keys) in ROLES[fam].items():
                v = mean_of(r, keys)
                if v is not None:
                    scores[role][r["player_id"]] = v
        def role_pct(role, pid):
            vals = sorted(scores[role].values()); v = scores[role].get(pid)
            if v is None: return None
            return 100 * sum(1 for x in vals if x < v) / max(1, len(vals) - 1)
        for r in rows:
            ss = int(r["sofascore_id"]); sty = style(r, fam)
            gs = [g for g in feats if g["ss"] == ss and g["fam"] == fam]
            used, other = [], 0
            for g in gs:
                role = (slots.get(ss, {}).get(g["ev"]) or (None,))[0]
                if role and role not in FAM_SLOTS[fam]:
                    other += 1; continue
                g["slot"] = role
                g["role"] = game_role(fam, g, sty); used.append(g)
            cnt = collections.Counter(g["role"] for g in used)
            prof = (r.get("profile") or "").split(" |")[0]
            hist = ((r.get("cluster") or {}).get("hist") or {})
            label = (r.get("cluster") or {}).get("archetype_label") or prof
            out[r["player_id"]] = {
                "name": r["name"], "club": r["club"], "fam": fam, "min": r["minutes"], "profile": prof, "label": label,
                "shares": r.get("profile_shares") or (r.get("cluster") or {}).get("shares"), "hist": hist,
                "games": len(used), "other": other, "dist": dict(cnt.most_common()), "style": sty,
                "pts": [[round(g["x"], 1), round(g["y"], 1), g["role"], g["ev"]] for g in used],
                "roles": {role: {"pct": role_pct(role, r["player_id"]), "fm": ROLES[fam][role][0]} for role in ROLES[fam]},
                "foot": r.get("foot"),
            }
    return out

if __name__ == "__main__":
    out = run()
    Path("proto.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    for fam in ("laterais", "meio-campistas"):
        tot = collections.Counter()
        for v in out.values():
            if v["fam"] == fam:
                for k, n in v["dist"].items(): tot[k] += n
        print(fam, dict(tot.most_common()))
