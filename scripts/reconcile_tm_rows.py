#!/usr/bin/env python3
"""Reconcilia o bloco `transfermarkt` linha a linha (todas as ligas).

`reconcile_tm_anchors.py` decide o dono de um tm_id disputado entre pessoas
do grafo (people.json). Linhas fora do grafo (est-*, serie-d, mls...) e
linhas cujo athlete_id vem de `row_athlete` escapam dele: um homônimo
casado só por nome carrega o tm (foto, valor, match log) de outro atleta.

Aqui, para cada tm_id presente em linhas de 2+ atletas, cada linha é
confrontada com o perfil TM do cache de elencos (transfermarkt-squads.json):

  - físico: nascimento |Δ| >= 2 ou altura |Δ| >= 4cm (régua do
    `anchor-physique`) = contradição;
  - SofaScore: o tm tem "ids SS próprios" (ids das linhas fisicamente
    compatíveis jogando num clube×ano onde o tm aparece no elenco); linha
    com outro id SS = outra pessoa.

Linha contraditória entra em `row_unanchor` (identity-overrides.json):
apply_athlete_ids.py remove o bloco e não re-ancora a linha pelo tm.
Linhas fisicamente compatíveis de atletas diferentes ficam (split de
atleta, não âncora errada) e são contadas como resíduo.

Roda depois de reconcile_tm_anchors.py e antes de build_people.py.
`--dry-run` só relata. Idempotente.
"""

from __future__ import annotations

import argparse
import json
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
XS = DATA / "cross-season"
OVERRIDES = XS / "identity-overrides.json"
SQUADS = DATA / "transfermarkt-squads.json"

BIRTH_TOL = 1   # >=2 anos = contradição
HEIGHT_TOL = 3  # >=4cm = contradição


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def norm(value) -> str:
    text = unicodedata.normalize("NFKD", str(value or "")).encode("ascii", "ignore").decode()
    return " ".join(text.lower().replace("-", " ").split())


def season_dirs():
    for league_dir in sorted(DATA.iterdir()):
        if not (league_dir / "meta.json").exists():
            continue
        if (league_dir / "players.json").exists():
            meta = load_json(league_dir / "meta.json", {})
            yield league_dir.name, str(meta.get("season") or "2026"), league_dir
        seasons = league_dir / "seasons"
        if seasons.is_dir():
            for child in sorted(seasons.iterdir()):
                if (child / "players.json").exists():
                    yield league_dir.name, child.name, child


def tm_profiles(squads: dict) -> dict[str, dict]:
    """tm_id -> {birth_year, height, club_years:{(clube, ano)}, clubs}."""
    out: dict[str, dict] = {}
    for key, entry in squads.items():
        club, _, year = key.partition("::")
        for e in entry.get("squad") or []:
            tm = str(e.get("id") or "")
            if not tm:
                continue
            rec = out.setdefault(tm, {"birth_year": None, "height": None, "club_years": set(),
                                      "clubs": set(), "names": set()})
            rec["names"].add(str(e.get("name") or ""))
            rec["club_years"].add((norm(club), year))
            rec["clubs"].add(norm(club))
            if e.get("birth_year"):
                rec["birth_year"] = int(e["birth_year"])
            if e.get("height"):
                rec["height"] = int(e["height"])
    return out


def physique_clash(row: dict, prof: dict) -> str | None:
    by, ph = row.get("birth_year"), prof.get("birth_year")
    if by and ph and abs(int(by) - ph) > BIRTH_TOL:
        return f"nasc {by}≠{ph}"
    h, phh = row.get("height") or 0, prof.get("height") or 0
    if h and phh and abs(int(h) - phh) > HEIGHT_TOL:
        return f"altura {h}≠{phh}"
    return None


def name_tokens(name) -> set[str]:
    """Tokens do nome sem iniciais ("L. Mugni" -> {"mugni"})."""
    return {t for t in norm(name).replace(".", " ").split() if len(t) > 1}


def name_compatible(name, known: set) -> bool:
    tokens = name_tokens(name)
    if not tokens:
        return True
    return any(tokens & name_tokens(k) for k in known if k)


def representative(rows: list[dict]) -> dict:
    """Físico típico de um grupo de linhas (nascimento modal, altura modal > 0)."""
    births = Counter(int(it["row"]["birth_year"]) for it in rows if it["row"].get("birth_year"))
    heights = Counter(int(it["row"]["height"]) for it in rows if it["row"].get("height"))
    return {"birth_year": births.most_common(1)[0][0] if births else None,
            "height": heights.most_common(1)[0][0] if heights else None}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--show", type=int, default=0, help="lista N decisões")
    args = ap.parse_args()

    profiles = tm_profiles(load_json(SQUADS, {}))
    overrides = load_json(OVERRIDES, {})
    current = set(overrides.get("row_unanchor") or [])

    by_tm: dict[str, list[dict]] = defaultdict(list)
    ss_athletes: dict[str, Counter] = defaultdict(Counter)  # id SS -> atletas (linhas)
    leaked: list[dict] = []  # linhas desancoradas que ainda recebem o tm (atleta fundido)
    pre_stripped: list[tuple[str, str]] = []  # (person_key, tm) de linhas já desancoradas
    for league, season, directory in season_dirs():
        for row in load_json(directory / "players.json", {}).get("players", []):
            if row.get("sofascore_id") and row.get("athlete_id"):
                ss_athletes[str(row["sofascore_id"])][row["athlete_id"]] += 1
            tm = str((row.get("transfermarkt") or {}).get("id") or "")
            if not tm:
                continue
            key = f"{league}/{season}/{row.get('player_id') or ''}"
            if key in current:
                # bloco reposto pelo cartão canônico: a pessoa ainda carrega o tm
                if row.get("person_key"):
                    pre_stripped.append((row["person_key"], tm))
                leaked.append({"key": key, "row": row, "tm": tm})
                continue
            by_tm[tm].append({
                "key": key, "season": season, "row": row,
                "owner": row.get("athlete_id"),
            })
    kept_pk_tm = {(it["row"].get("person_key"), tm) for tm, items in by_tm.items() for it in items}

    distinct = {tuple(sorted(p)) for p in overrides.get("distinct_pairs") or []}
    row_athlete: dict = overrides.setdefault("row_athlete", {})
    new_unanchor: dict[str, str] = {}
    new_row_athlete: dict[str, str] = {}
    shared = no_owner = residual = 0
    residual_tms: list[str] = []
    for tm, items in sorted(by_tm.items()):
        # linhas sem athlete_id não contam como outro atleta
        if len({it["owner"] for it in items if it["owner"]}) < 2:
            continue
        shared += 1
        prof = profiles.get(tm) or {"birth_year": None, "height": None, "club_years": set(),
                                    "clubs": set(), "names": set()}
        for it in items:
            it["club"] = norm(it["row"].get("club") or it["row"].get("team"))
            it["ss"] = str(it["row"].get("sofascore_id") or "")
        # grupos por id SofaScore (pessoa); linhas sem id não votam
        groups: dict[str, list[dict]] = defaultdict(list)
        for it in items:
            if it["ss"]:
                groups[it["ss"]].append(it)

        def group_score(rows: list[dict]) -> tuple:
            club_years = {(it["club"], it["season"]) for it in rows} & prof["club_years"]
            clubs = {it["club"] for it in rows} & prof["clubs"]
            rep = representative(rows)
            fit = 0
            if prof["birth_year"] and rep["birth_year"]:
                fit += 2 if abs(rep["birth_year"] - prof["birth_year"]) <= BIRTH_TOL else -3
            if prof["height"] and rep["height"]:
                fit += 1 if abs(rep["height"] - prof["height"]) <= HEIGHT_TOL else -1
            return (3 * len(club_years) + len(clubs) + fit, len(rows))

        ranked = sorted(groups.items(), key=lambda kv: group_score(kv[1]), reverse=True)
        if not ranked or (len(ranked) > 1 and group_score(ranked[0][1]) == group_score(ranked[1][1])):
            no_owner += 1
            residual_tms.append(tm)
            continue
        owner_ss, owner_rows = ranked[0]
        if group_score(owner_rows)[0] <= 0 and prof["club_years"]:
            no_owner += 1  # nem o melhor grupo bate com o elenco TM
            residual_tms.append(tm)
            continue
        rep = representative(owner_rows)
        # grupo sem altura/nascimento (linhas zeradas): físico do perfil TM
        rep = {k: rep[k] or prof.get(k) for k in rep}
        kept = []
        for it in items:
            row = it["row"]
            why = None
            if it["ss"] and it["ss"] != owner_ss:
                why = f"ss {it['ss']}≠{owner_ss}"
            elif not it["ss"]:
                why = physique_clash(row, rep)
                known = prof["names"] | {o["row"].get("name") for o in owner_rows}
                if not why and not name_compatible(row.get("name"), known):
                    why = f"nome ∉ {sorted(n for n in known if n)[:3]}"
            if why:
                new_unanchor[it["key"]] = f"{tm} {row.get('name')} ({row.get('club')}) {why}"
                kept_pk_tm.discard((row.get("person_key"), tm))
                if row.get("person_key"):
                    pre_stripped.append((row["person_key"], tm))
            else:
                kept.append(it)
        # mesmo tm + mesmo id SS em 2+ atletas = atleta partido: junta no
        # athlete_id dominante (linhas com o id SS do dono)
        owners = defaultdict(int)
        for it in kept:
            if it["ss"] == owner_ss and it["row"].get("athlete_id"):
                owners[it["row"]["athlete_id"]] += 1
        main_ath = max(owners, key=owners.get) if owners else None
        owner_club_seasons = {(it["club"], it["season"]) for it in owner_rows}
        for it in kept:
            aid = it["row"].get("athlete_id")
            same_person = it["ss"] == owner_ss or (
                not it["ss"] and (it["club"], it["season"]) in owner_club_seasons)
            if (main_ath and aid and aid != main_ath and same_person
                    and tuple(sorted((aid, main_ath))) not in distinct
                    and row_athlete.get(it["key"]) != main_ath):
                new_row_athlete[it["key"]] = main_ath
        left = {new_row_athlete.get(it["key"], it["owner"]) for it in kept} - {None}
        if len(left) > 1:
            residual += 1
            residual_tms.append(tm)

    # linha desancorada cujo atleta ainda carrega o tm (atleta = fusão de duas
    # pessoas): vai para o atleta dominante do seu próprio id SofaScore
    for it in leaked:
        row = it["row"]
        sid, aid = str(row.get("sofascore_id") or ""), row.get("athlete_id")
        if not sid or not aid or it["key"] in new_row_athlete:
            continue
        ranking = ss_athletes.get(sid, Counter()).most_common(2)
        if not ranking or ranking[0][0] == aid or ranking[0][1] < 2:
            continue
        if len(ranking) > 1 and ranking[1][1] == ranking[0][1]:
            continue
        target = ranking[0][0]
        if tuple(sorted((aid, target))) not in distinct and row_athlete.get(it["key"]) != target:
            new_row_athlete[it["key"]] = target
    # o resto fica no atleta, mas o tm é provadamente alheio à linha:
    # apply_athlete_ids tira o bloco depois do cartão canônico
    tm_foreign: dict = overrides.setdefault("row_tm_foreign", {})
    new_foreign = {it["key"]: it["tm"] for it in leaked
                   if it["key"] not in new_row_athlete and tm_foreign.get(it["key"]) != it["tm"]}
    new_foreign.update({key: why.split(" ", 1)[0] for key, why in new_unanchor.items()})

    # pessoa do grafo cujas linhas com o tm foram todas desancoradas: a âncora
    # sai também da pessoa (senão o cartão canônico repõe o bloco nas linhas)
    tm_unanchor: dict = overrides.setdefault("tm_unanchor", {})
    new_tm_unanchor = {pk: tm for pk, tm in pre_stripped
                       if (pk, tm) not in kept_pk_tm and pk not in tm_unanchor}

    print(f"tm_ids em 2+ atletas: {shared} | sem dono claro: {no_owner} | "
          f"linhas a desancorar: {len(new_unanchor)} | linhas reatribuídas (atleta partido): "
          f"{len(new_row_athlete)} | pessoas desancoradas: {len(new_tm_unanchor)} | "
          f"tm alheio fixado: {len(new_foreign)} | "
          f"tm ainda em 2+ atletas: {residual}")
    for key, why in list(new_unanchor.items())[: args.show]:
        print(f"  - {key}: {why}")
    for key, aid in list(new_row_athlete.items())[: args.show]:
        print(f"  = {key} -> {aid}")
    if args.show:
        print("resíduo:", ", ".join(residual_tms[: args.show]))
    if not args.dry_run and (new_unanchor or new_row_athlete or new_tm_unanchor or new_foreign):
        tm_foreign.update(new_foreign)
        overrides["row_unanchor"] = sorted(current | set(new_unanchor))
        row_athlete.update(new_row_athlete)
        tm_unanchor.update(new_tm_unanchor)
        OVERRIDES.write_text(json.dumps(overrides, ensure_ascii=False, indent=1, sort_keys=True) + "\n",
                             encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
