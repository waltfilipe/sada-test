"""Identidade a partir das linhas estaduais (fora do grafo de pessoas).

O grafo (persons.json → people.json) cobre só as séries A/B/C. As linhas
est-* recebem tm_id verificado pelo elenco da competição no Transfermarkt
(backfill_tm_by_competition / backfill_tm_by_club_history). Este módulo usa
esses tm_ids de duas formas, sempre com âncora única e coerente:

1. ``promote_est_anchors`` — pessoa do grafo SEM tm_id cujas linhas
   estaduais (já ligadas a ela por athlete_id/row_athlete) trazem um único
   tm_id, que nenhuma outra pessoa reivindica: o tm vira âncora da pessoa
   (foto/perfil passam a valer para todas as linhas do atleta).

2. ``build_est_only_people`` — atletas que só jogaram estaduais: linhas
   est-* sem identidade, agrupadas pelo tm_id. Cada grupo coerente
   (nascimento ±1, altura ±4cm) vira uma pessoa ``tm:{id}`` em
   est-people.json; o registro emite athlete_id para ela.
"""
from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Iterator

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
XS = DATA / "cross-season"
EST_PEOPLE = XS / "est-people.json"

MAX_BIRTH_SPREAD = 1
MAX_HEIGHT_SPREAD = 4
# mesma régua do audit (anchor-physique): linha x perfil TM
PHYS_HEIGHT_BAD = 4
PHYS_BIRTH_BAD = 3
TM_CDN_ID = re.compile(r"/portrait/[^/]+/(\d+)-")


def _load(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


def iter_est_rows() -> Iterator[tuple[str, str, dict]]:
    """(liga, temporada, linha) de players.json de todas as ligas est-*."""
    for league_dir in sorted(DATA.glob("est-*")):
        if not league_dir.is_dir():
            continue
        dirs: list[tuple[str, Path]] = []
        meta = _load(league_dir / "meta.json", {})
        dirs.append((str(meta.get("season") or "2026"), league_dir))
        seasons = league_dir / "seasons"
        if seasons.is_dir():
            dirs += [(d.name, d) for d in sorted(seasons.iterdir()) if d.is_dir()]
        for season, directory in dirs:
            payload = _load(directory / "players.json", None)
            if not payload:
                continue
            for row in payload.get("players") or []:
                if isinstance(row, dict) and row.get("player_id"):
                    yield league_dir.name, season, row


_PHYS: dict[str, dict] | None = None


def tm_physique() -> dict[str, dict]:
    """tm_id -> {height, birth_year}: cache de elencos + cache por competição."""
    global _PHYS
    if _PHYS is None:
        out: dict[str, dict] = {}
        for entry in (_load(DATA / "transfermarkt-squads.json", {}) or {}).values():
            for e in (entry or {}).get("squad", []) if isinstance(entry, dict) else []:
                tid = str(e.get("id") or "")
                if tid and tid not in out:
                    out[tid] = {"height": e.get("height"), "birth_year": e.get("birth_year")}
        for key, value in (_load(DATA / "transfermarkt-competition-squads.json", {}) or {}).items():
            if key.startswith("player::") and isinstance(value, dict):
                tid = key.split("::", 1)[1]
                cur = out.setdefault(tid, {})
                for field in ("height", "birth_year"):
                    if not cur.get(field) and value.get(field):
                        cur[field] = value[field]
        _PHYS = out
    return _PHYS


def physique_ok(row: dict, tm: str) -> bool:
    """Linha compatível com o perfil TM (sem dado = compatível)."""
    phys = tm_physique().get(tm) or {}
    # altura da própria linha (Wyscout) — o bloco TM da linha é o próprio perfil
    try:
        h = int(float(row.get("height") or 0)) or None
    except (TypeError, ValueError):
        h = None
    by = row.get("birth_year")
    try:
        if h and phys.get("height") and abs(int(h) - int(phys["height"])) >= PHYS_HEIGHT_BAD:
            return False
        if by and phys.get("birth_year") and abs(int(by) - int(phys["birth_year"])) >= PHYS_BIRTH_BAD:
            return False
    except (TypeError, ValueError):
        return True
    return True


def tm_evidence(row: dict) -> set[str]:
    """tm_ids que a linha já carrega (bloco TM e id da foto no CDN do TM)."""
    out: set[str] = set()
    tm = row.get("transfermarkt") or {}
    if tm.get("id"):
        out.add(str(tm["id"]))
    for photo in (tm.get("photo"), row.get("photo")):
        m = TM_CDN_ID.search(str(photo or ""))
        if m:
            out.add(m.group(1))
    return out


def row_tm(row: dict) -> str | None:
    tm = row.get("transfermarkt") or {}
    return str(tm["id"]) if tm.get("id") else None


def _height(row: dict) -> int | None:
    for value in (row.get("height"), (row.get("transfermarkt") or {}).get("height")):
        try:
            h = int(float(value or 0))
        except (TypeError, ValueError):
            continue
        if 150 <= h <= 210:
            return h
    return None


def _coherent(rows: list[dict]) -> bool:
    births = [int(r["birth_year"]) for r in rows if str(r.get("birth_year") or "").isdigit()]
    heights = [h for h in (_height(r) for r in rows) if h]
    if births and max(births) - min(births) > MAX_BIRTH_SPREAD:
        return False
    if heights and max(heights) - min(heights) > MAX_HEIGHT_SPREAD:
        return False
    return True


def _tm_fields(rows: list[tuple[str, dict]]) -> dict:
    """Bloco TM da linha mais recente (foto/perfil/clube)."""
    season, row = sorted(rows, key=lambda t: t[0])[-1]
    tm = row.get("transfermarkt") or {}
    return {
        "photo": tm.get("photo"),
        "tm_club": tm.get("club"),
        "profile_url": tm.get("profile_url"),
    }


def promote_est_anchors(people: dict, overrides: dict, graph_rows: dict | None = None) -> int:
    """Passo 1: âncora tm para pessoas do grafo a partir das linhas est-*."""
    row_athlete: dict = overrides.get("row_athlete") or {}
    row_unanchor = set(overrides.get("row_unanchor") or [])
    tm_unanchor: dict = overrides.get("tm_unanchor") or {}

    athletes = (_load(XS / "athletes.json", {}) or {}).get("athletes") or {}
    aid_to_key: dict[str, str] = {}
    for aid, rec in athletes.items():
        if rec.get("active") is False:
            continue
        keys = [rec.get("person_key"), *(rec.get("person_keys") or [])]
        key = next((k for k in keys if k in people), None)
        if key:
            aid_to_key[aid] = key

    taken = {str(p["tm_id"]) for p in people.values() if p.get("tm_id")}
    per_person: dict[str, list[tuple[str, str, dict]]] = defaultdict(list)
    # tm_ids já associados à pessoa por foto/bloco (registro anterior + linhas est)
    seen_tm: dict[str, set[str]] = defaultdict(set)
    for aid, pkey in aid_to_key.items():
        seen_tm[pkey] |= tm_evidence({"photo": (athletes.get(aid) or {}).get("photo")})
    for league, season, row in iter_est_rows():
        key = f"{league}/{season}/{row['player_id']}"
        tm = row_tm(row)
        aid = row_athlete.get(key) or row.get("athlete_id")
        if not tm or key in row_unanchor:
            pk = aid_to_key.get(aid or "")
            if pk:
                seen_tm[pk] |= tm_evidence({"photo": row.get("photo")})
                seen_tm[pk] |= tm_evidence({"photo": (row.get("transfermarkt") or {}).get("photo")})
            continue
        pkey = aid_to_key.get(aid or "")
        if pkey:
            # foto da linha (cartão canônico replicado) conta como evidência
            seen_tm[pkey] |= {t for t in tm_evidence({"photo": (row.get("transfermarkt") or {}).get("photo")})}
            seen_tm[pkey] |= tm_evidence({"photo": row.get("photo")})
        if pkey and not people[pkey].get("tm_id"):
            if not physique_ok(row, tm):
                per_person[pkey].append(("x", season, row))  # âncora física ruim bloqueia
                continue
            per_person[pkey].append((tm, season, row))

    claims: dict[str, list[str]] = defaultdict(list)
    chosen: dict[str, str] = {}
    for pkey, items in per_person.items():
        distinct = {tm for tm, _, _ in items}
        if len(distinct) != 1:
            continue
        tm = next(iter(distinct))
        if tm == "x" or tm in taken or tm_unanchor.get(pkey) == tm:
            continue
        # linhas do grafo com foto/bloco TM de outro id → a ligação est→pessoa
        # (ou o tm da linha estadual) é suspeita; não promove
        other: set[str] = set()
        for ref in people[pkey].get("rows") or []:
            grow = (graph_rows or {}).get((ref.get("league"), ref.get("season"), ref.get("player_id")))
            if grow:
                other |= tm_evidence(grow)
        if (other | seen_tm.get(pkey, set())) - {tm}:
            continue
        if not all(physique_ok(grow, tm) for grow in (
            (graph_rows or {}).get((ref.get("league"), ref.get("season"), ref.get("player_id")))
            for ref in people[pkey].get("rows") or []
        ) if grow):
            continue
        claims[tm].append(pkey)
        chosen[pkey] = tm

    promoted = 0
    for pkey, tm in chosen.items():
        if len(claims[tm]) != 1:
            continue  # duas pessoas disputando o mesmo tm → nenhuma leva
        rows = [(season, row) for _, season, row in per_person[pkey]]
        rec = people[pkey]
        rec["tm_id"] = tm
        for field, value in _tm_fields(rows).items():
            if value and not rec.get(field):
                rec[field] = value
        rec["tm_source"] = "estadual"
        promoted += 1
    return promoted


def row_ss(row: dict) -> str | None:
    return str(row["sofascore_id"]) if row.get("sofascore_id") else None


def graph_ss_owners(people: dict) -> dict[str, set[str]]:
    """id SofaScore -> person_keys do grafo que o têm como âncora."""
    owners: dict[str, set[str]] = defaultdict(set)
    for pkey, rec in people.items():
        for ss in (rec.get("sofascore") or {}).values():
            owners[str(ss)].add(pkey)
    return owners


def ss_link_owner(people: dict) -> dict[str, str]:
    """id SofaScore -> person_key, só para âncora limpa: um único dono e o
    dono com um único id SofaScore (pessoa com 2+ ids é suspeita de
    homônimos fundidos — não recebe linhas novas por SofaScore)."""
    owners = graph_ss_owners(people)
    out: dict[str, str] = {}
    for ss, keys in owners.items():
        if len(keys) != 1:
            continue
        key = next(iter(keys))
        if len({str(v) for v in (people[key].get("sofascore") or {}).values()}) == 1:
            out[ss] = key
    return out


def ss_link_ok(row: dict, person: dict) -> bool:
    """Linha compatível com a pessoa da âncora SofaScore (nascimento)."""
    by, pby = row.get("birth_year"), person.get("birth_year")
    try:
        if by and pby and abs(int(by) - int(pby)) > 1:
            return False
    except (TypeError, ValueError):
        pass
    bd, pbd = row.get("birth_date"), person.get("birth_date")
    return not (bd and pbd and bd != pbd)


def build_est_only_people(people: dict, overrides: dict) -> tuple[dict, dict]:
    """Passo 2: pessoas só-estaduais, agrupando linhas est-* sem identidade
    pelo tm verificado OU pelo id SofaScore (união: linhas que compartilham
    qualquer um dos dois são a mesma pessoa). Chave ``tm:{id}`` quando há tm,
    senão ``ss:{id}``. Grupo com 2 tm, 2 ids SS, a mesma liga+temporada
    repetida, nascimento (completo ou ano) ou altura incoerentes é descartado.
    """
    row_athlete: dict = overrides.get("row_athlete") or {}
    row_unanchor = set(overrides.get("row_unanchor") or [])
    tm_taken = {str(p["tm_id"]) for p in people.values() if p.get("tm_id")}
    ss_taken = set(graph_ss_owners(people))  # id SS já é âncora no grafo
    ss_owner = ss_link_owner(people)
    previous = _load(EST_PEOPLE, {}) or {}

    items: list[tuple[str, str, dict, str | None, str | None]] = []
    stats = {"pessoas": 0, "linhas": 0, "incoerentes": 0, "dup_temporada": 0,
             "fisico_tm": 0, "conflito_tm_ss": 0, "so_ss": 0}
    for league, season, row in iter_est_rows():
        key = f"{league}/{season}/{row['player_id']}"
        if row_athlete.get(key):
            continue
        tm = None if key in row_unanchor else row_tm(row)
        ss = row_ss(row)
        if tm and tm in tm_taken:
            continue  # liga a uma pessoa do grafo pelo tm (apply_athlete_ids)
        if ss and ss in ss_taken:
            owner = ss_owner.get(ss)
            if owner and ss_link_ok(row, people[owner]):
                continue  # liga ao grafo pelo SofaScore (apply_athlete_ids)
            # âncora suspeita (dono com 2+ ids SS / nascimento diverge): o id SS
            # não serve de ponte; a linha segue só pelo tm
            ss = None

        if tm and not physique_ok(row, tm):
            stats["fisico_tm"] += 1
            tm = None
        if tm or ss:
            items.append((league, season, row, tm, ss))

    # união por tm e por ss
    parent = list(range(len(items)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    first: dict[str, int] = {}
    for i, (_, _, _, tm, ss) in enumerate(items):
        for token in (f"tm:{tm}" if tm else None, f"ss:{ss}" if ss else None):
            if token is None:
                continue
            if token in first:
                parent[find(i)] = find(first[token])
            else:
                first[token] = i
    groups: dict[int, list[int]] = defaultdict(list)
    for i in range(len(items)):
        groups[find(i)].append(i)

    out: dict[str, dict] = {}
    for idxs in groups.values():
        grp = [items[i] for i in idxs]
        tms = {tm for *_, tm, _ in grp if tm}
        sss = {ss for *_, ss in grp if ss}
        rows = [row for _, _, row, _, _ in grp]
        if len(tms) > 1 or len(sss) > 1:
            stats["conflito_tm_ss"] += 1
            continue
        slots = [(league, season) for league, season, *_ in grp]
        if len(slots) != len(set(slots)):
            stats["dup_temporada"] += 1
            continue
        dates = {str(r["birth_date"]) for r in rows if r.get("birth_date")}
        if len(dates) > 1 or not _coherent(rows):
            stats["incoerentes"] += 1
            continue
        tm = next(iter(tms), None)
        ss = next(iter(sss), None)
        grp.sort(key=lambda t: (t[1], t[0]))
        head = grp[-1][2]
        births = [int(r["birth_year"]) for r in rows if str(r.get("birth_year") or "").isdigit()]
        clubs = sorted({r.get("club") for r in rows if r.get("club")})
        pkey = f"tm:{tm}" if tm else f"ss:{ss}"
        rec = {
            "name": head.get("name"),
            "birth_year": max(set(births), key=births.count) if births else None,
            "birth_date": next(iter(dates), None),
            "full_name": next((r.get("full_name") for r in rows if r.get("full_name")), None),
            "tm_id": tm,
            **(_tm_fields([(season, row) for _, season, row, t, _ in grp if t]) if tm
               else {"photo": None, "tm_club": None, "profile_url": None}),
            "clubs": clubs,
            "sofascore": {f"{league}/{season}": s for league, season, _, _, s in grp if s},
            "rows": [
                {"league": league, "season": season, "player_id": row["player_id"], "club": row.get("club")}
                for league, season, row, _, _ in grp
            ],
            "source": "estadual",
        }
        if (previous.get(pkey) or {}).get("athlete_id"):
            rec["athlete_id"] = previous[pkey]["athlete_id"]
        out[pkey] = rec
        stats["pessoas"] += 1
        stats["linhas"] += len(grp)
        stats["so_ss"] += 0 if tm else 1
    return out, stats
