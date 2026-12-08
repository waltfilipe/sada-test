"""Auditoria de identidade — detecta fusões/splits suspeitos de atletas.

Roda depois de `apply_athlete_ids.py` (etapa extra da cadeia). Emite
`data/cross-season/identity-audit.json` + resumo no console; cada achado
é um candidato a `identity-overrides.json` (merge_people / pin_athlete /
row_athlete).

Regras:
  R1 ss-anchor-collision  — mesmo ss_id em 2+ pessoas/atletas
  R2 ss-anchor-club       — clube do ss_id no CSV defensivo diverge do
                            clube da linha do atleta naquela liga+temporada
  R3 same-season-family   — athlete_id com famílias diferentes na mesma
                            temporada, ou par de famílias improvável
  R4 homonym-collision    — mesmo nome com athlete_ids distintos na mesma
                            liga+temporada (watchlist de homônimos)
  R5 birth-spread         — anos de nascimento do atleta variando >2 anos
  R13 birth-date-conflict — nascimento completo (perfil SofaScore) divergente
  R14 ss-id-split         — linhas do atleta com ids SofaScore diferentes
  (R4 ignora homônimos provados distintos por nascimento completo/id SS)
  R6 multi-club-season    — athlete_id com 3+ clubes na mesma liga+temporada
  R7 name-divergence      — atleta com nomes de linha divergentes e sem
                            display_name curado (fila de sugestão p/ override)
  R8 photo-coverage       — atleta com foto em parte das linhas (tudo-ou-nada)
  R9 photo-mismatch       — foto da linha provadamente de outro atleta
  R10 height-spread       — alturas das linhas do atleta variando >=5cm
  R11 anchor-physique     — linha com físico incompatível com a âncora tm da
                            pessoa (altura/nascimento do cache de elencos)
  R12 position-mismatch   — linha cuja família é par improvável com a família
                            dominante do atleta (localiza a linha errada)
"""

from __future__ import annotations

import csv
import json
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from engine.identity_display import photo_is_foreign  # noqa: E402
DATA = ROOT / "data"
XS = DATA / "cross-season"
OUT = XS / "identity-audit.json"

LEAGUE_PREFIX = {"BRA": "serie-a", "BRB": "serie-b", "BRC": "serie-c", "BRD": "serie-d",
                 "BR26": "serie-a", "MLSN": "mls-next-pro"}
IMPROBABLE_PAIRS = {
    frozenset(("laterais", "zagueiros")),
    frozenset(("laterais", "atacantes")),
    frozenset(("zagueiros", "atacantes")),
    frozenset(("zagueiros", "extremos")),
}


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError:
        return default


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    return "".join(c for c in s if not unicodedata.combining(c)).lower().strip()


_CLUB_SUFFIX = ("fc", "ec", "sc", "afc", "safc")


def norm_club(s: str) -> str:
    """Normalização agressiva p/ comparar grafia Wyscout x SofaScore."""
    n = norm(s)
    n = "".join(ch for ch in n if ch.isalnum())
    for suf in _CLUB_SUFFIX:
        if n.endswith(suf) and len(n) > len(suf) + 3:
            n = n[: -len(suf)]
    return n


def same_club(a: str, b: str) -> bool:
    a, b = norm_club(a), norm_club(b)
    return bool(a and b and (a in b or b in a))


def season_of(path: Path) -> str:
    # data/<league>/family-*.json -> "2026" | data/<league>/seasons/<Y>/family-*.json -> Y
    return path.parent.name if path.parent.name.isdigit() else "2026"


def league_of(path: Path) -> str:
    parts = path.relative_to(DATA).parts
    # data/family-*.json (raiz) é o hub agregado — parts[0] é o próprio arquivo
    return "hub" if len(parts) == 1 else parts[0]


def load_rows() -> list[dict]:
    rows = []
    for path in sorted(DATA.rglob("family-*.json")):
        if "cross-season" in path.parts:
            continue
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        league, season = league_of(path), season_of(path)
        family = path.stem.removeprefix("family-")
        for p in payload.get("players", []):
            tm = p.get("transfermarkt") or {}
            rows.append({
                "league": league,
                "season": season,
                "player_id": p.get("player_id"),
                "name": p.get("name"),
                "name_display": p.get("name_display"),
                "photo": tm.get("photo"),
                "tm_id": str(tm.get("id")) if tm.get("id") else None,
                "club": p.get("club"),
                "birth_year": p.get("birth_year"),
                "height": p.get("height"),
                "family": p.get("position_family") or family,
                "position": p.get("position"),
                "athlete_id": p.get("athlete_id"),
                "person_key": p.get("person_key"),
                "sofascore_id": str(p["sofascore_id"]) if p.get("sofascore_id") else None,
                "birth_date": p.get("birth_date"),
                "full_name": p.get("full_name"),
            })
    return rows


def load_tm_physique() -> dict[str, dict]:
    """tm_id -> {height, birth_year} do cache de elencos (âncora verificada)."""
    out: dict[str, dict] = {}
    for entry in load_json(DATA / "transfermarkt-squads.json", {}).values():
        for e in entry.get("squad", []):
            tid = str(e.get("id") or "")
            if tid and tid not in out:
                out[tid] = {"height": e.get("height"), "birth_year": e.get("birth_year")}
    return out


def defensive_csvs() -> dict[tuple[str, str], Path]:
    out = {}
    for f in ROOT.glob("*_defensive.csv"):
        stem = f.stem.split("_")[0]
        prefix = "".join(ch for ch in stem if not ch.isdigit())
        season = "".join(ch for ch in stem if ch.isdigit())
        league = LEAGUE_PREFIX.get(prefix)
        if league and len(season) == 2:
            out[(league, "20" + season)] = f
    return out


def ss_clubs(csv_path: Path) -> dict[str, set[str]]:
    """ss_player_id -> clubes observados no CSV."""
    clubs: dict[str, set[str]] = defaultdict(set)
    try:
        with csv_path.open(encoding="utf-8", newline="") as fh:
            for r in csv.DictReader(fh):
                pid = r.get("player_id") or ""
                club = r.get("home_team") if r.get("is_home") == "True" else r.get("away_team")
                if pid and club:
                    clubs[pid].add(club)
    except (OSError, UnicodeDecodeError):
        pass
    return clubs


def main() -> None:
    rows = load_rows()
    athletes = json.loads((XS / "athletes.json").read_text(encoding="utf-8")).get("athletes") or {}
    people = json.loads((XS / "people.json").read_text(encoding="utf-8"))
    # atletas só-estaduais entram nas mesmas checagens (físico, foto, nome)
    est_people = XS / "est-people.json"
    if est_people.exists():
        people = {**people, **json.loads(est_people.read_text(encoding="utf-8"))}

    findings: dict[str, list[dict]] = defaultdict(list)

    # ---- R1: mesmo ss_id em 2+ identidades ------------------------------------
    # dono = person_key do registro (evita contar atleta contra a própria pessoa)
    ss_owner: dict[str, set[str]] = defaultdict(set)
    for aid, rec in athletes.items():
        owner = rec.get("person_key") or aid
        for ss in (rec.get("sofascore") or {}).values():
            ss_owner[str(ss)].add(owner)
    for ss, owners in ss_owner.items():
        if len(owners) > 1:
            findings["ss-anchor-collision"].append({"ss_id": ss, "owners": sorted(owners)})

    # ---- R2: clube do ss_id no CSV x clube da linha --------------------------
    csvs = defensive_csvs()
    csv_cache: dict[Path, dict[str, set[str]]] = {}
    for aid, rec in athletes.items():
        row_club = {(r.get("league"), r.get("season")): r.get("club") or ""
                    for r in (rec.get("rows") or [])}
        for ls, ss in (rec.get("sofascore") or {}).items():
            league, _, season = ls.partition("/")
            csv_path = csvs.get((league, season))
            if not csv_path:
                continue
            if csv_path not in csv_cache:
                csv_cache[csv_path] = ss_clubs(csv_path)
            csv_club = csv_cache[csv_path].get(str(ss))
            my_club = row_club.get((league, season))
            if csv_club and my_club and not any(same_club(my_club, c) for c in csv_club):
                findings["ss-anchor-club"].append({
                    "athlete_id": aid, "name": rec.get("name"), "anchor": ls,
                    "ss_id": ss, "row_club": my_club, "csv_clubs": sorted(csv_club),
                })

    # ---- R3/R5/R6/R7/R8/R9/R10/R11/R12: por athlete_id sobre as linhas --------
    tm_physique = load_tm_physique()
    by_ath: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        if r["athlete_id"]:
            by_ath[r["athlete_id"]].append(r)
    person_by_athlete = {
        (rec or {}).get("athlete_id"): (key, rec)
        for key, rec in people.items()
        if (rec or {}).get("athlete_id")
    }

    for aid, rs in by_ath.items():
        name = rs[0]["name"]
        by_season: dict[tuple[str, str], list[dict]] = defaultdict(list)
        for r in rs:
            by_season[(r["league"], r["season"])].append(r)

        # R3a: famílias improváveis na mesma temporada em clubes diferentes
        fams_by_year: dict[str, set] = defaultdict(set)
        for r in rs:
            fams_by_year[r["season"]].add(r["family"])
        for season, fams in fams_by_year.items():
            clubs = {r["club"] for r in rs if r["season"] == season and r["club"]}
            if len(clubs) > 1 and any(p <= fams for p in IMPROBABLE_PAIRS):
                findings["same-season-family"].append({
                    "athlete_id": aid, "name": name, "season": season,
                    "families": sorted(fams), "clubs": sorted(clubs),
                })
        # R3b: par de famílias improvável na trajetória
        fams_all = {r["family"] for r in rs}
        bad = [sorted(p) for p in IMPROBABLE_PAIRS if p <= fams_all]
        if bad:
            findings["improbable-family-pair"].append({
                "athlete_id": aid, "name": name,
                "families": sorted(fams_all), "pairs": bad,
                "rows": [f'{r["league"]}/{r["season"]}:{r["club"]}({r["family"]})' for r in rs],
            })

        # R5: dispersão de nascimento
        years = [r["birth_year"] for r in rs if r.get("birth_year")]
        if years and max(years) - min(years) > 2:
            findings["birth-spread"].append({
                "athlete_id": aid, "name": name,
                "min": min(years), "max": max(years),
                "rows": [f'{r["league"]}/{r["season"]}:{r["club"]}({r["birth_year"]})' for r in rs],
            })

        # R13: nascimento completo (perfil SofaScore) divergente entre linhas
        dates = {r["birth_date"] for r in rs if r.get("birth_date")}
        if len(dates) > 1:
            findings["birth-date-conflict"].append({
                "athlete_id": aid, "name": name, "birth_dates": sorted(dates),
                "rows": [f'{r["league"]}/{r["season"]}:{r["club"]}({r.get("birth_date") or "-"})' for r in rs],
            })

        # R14: duas âncoras SofaScore diferentes no mesmo atleta
        ss_ids = {r["sofascore_id"] for r in rs if r.get("sofascore_id")}
        if len(ss_ids) > 1:
            findings["ss-id-split"].append({
                "athlete_id": aid, "name": name, "ss_ids": sorted(ss_ids),
                "rows": [f'{r["league"]}/{r["season"]}:{r["club"]}(ss {r.get("sofascore_id") or "-"})' for r in rs],
            })

        # R6: 3+ clubes na mesma liga+temporada
        for (league, season), rs2 in by_season.items():
            clubs = {r["club"] for r in rs2 if r["club"]}
            if len(clubs) >= 3:
                findings["multi-club-season"].append({
                    "athlete_id": aid, "name": name,
                    "league": league, "season": season, "clubs": sorted(clubs),
                })

        # R7: nomes de linha divergentes sem nome de exibição curado — fila de
        # sugestão para overrides.display_name (nome de guerra ≠ registro)
        person_key, person = person_by_athlete.get(aid) or (None, {})
        distinct_names = {norm(r["name"]) for r in rs if r.get("name")}
        if len(distinct_names) > 1 and not person.get("display_name"):
            findings["name-divergence"].append({
                "athlete_id": aid, "person_key": person_key,
                "names": sorted({r["name"] for r in rs if r.get("name")}),
                "rows": [f'{r["league"]}/{r["season"]}:{r["name"]}' for r in rs],
            })

        # R8: foto em parte das linhas — a política é tudo-ou-nada por atleta
        with_photo = sum(1 for r in rs if r.get("photo"))
        if 0 < with_photo < len(rs):
            findings["photo-coverage"].append({
                "athlete_id": aid, "name": name,
                "with_photo": with_photo, "rows_total": len(rs),
                "missing": [f'{r["league"]}/{r["season"]}:{r["club"]}' for r in rs if not r.get("photo")],
            })

        # R9: foto provadamente de outro atleta (id embutido diverge da âncora)
        for r in rs:
            if r.get("photo") and photo_is_foreign(r["photo"], r.get("tm_id"), person):
                findings["photo-mismatch"].append({
                    "athlete_id": aid, "name": name,
                    "league": r["league"], "season": r["season"], "club": r["club"],
                    "photo": r["photo"], "person_tm": person.get("tm_id"),
                })

        # R10: dispersão física — alturas das linhas variando >=5cm
        heights = [int(r["height"]) for r in rs if r.get("height")]
        if len(heights) >= 2 and max(heights) - min(heights) >= 5:
            findings["height-spread"].append({
                "athlete_id": aid, "name": name,
                "min": min(heights), "max": max(heights),
                "rows": [f'{r["league"]}/{r["season"]}:{r["club"]}({r["height"]}cm)' for r in rs],
            })

        # R11: linha incompatível com a âncora tm da própria pessoa —
        # localiza a linha mal ancorada (homônimo colado por nome+clube)
        p_tm = person.get("tm_id")
        phys = tm_physique.get(str(p_tm)) if p_tm else None
        if phys:
            for r in rs:
                h, by = r.get("height"), r.get("birth_year")
                h_bad = h and phys.get("height") and abs(int(h) - int(phys["height"])) >= 4
                b_bad = by and phys.get("birth_year") and abs(int(by) - int(phys["birth_year"])) >= 3
                if h_bad or b_bad:
                    findings["anchor-physique"].append({
                        "athlete_id": aid, "name": name,
                        "league": r["league"], "season": r["season"], "club": r["club"],
                        "row_height": h, "tm_height": phys.get("height"),
                        "row_birth": by, "tm_birth": phys.get("birth_year"),
                        "tm_id": p_tm, "player_id": r["player_id"],
                    })

        # R12: linha cuja família é par improvável com a família dominante —
        # aponta a linha estranha dentro da pessoa (o R3b diz que existe)
        fam_counter = Counter(r["family"] for r in rs if r.get("family"))
        modal = fam_counter.most_common(1)[0][0] if fam_counter else None
        for r in rs:
            if modal and r["family"] and frozenset((modal, r["family"])) in IMPROBABLE_PAIRS:
                findings["position-mismatch"].append({
                    "athlete_id": aid, "name": name, "dominant_family": modal,
                    "league": r["league"], "season": r["season"], "club": r["club"],
                    "row_family": r["family"], "position": r.get("position"),
                    "player_id": r["player_id"],
                })

    # ---- R4: homônimos na mesma liga+temporada --------------------------------
    overrides = load_json(XS / "identity-overrides.json", {})
    distinct_pairs = {tuple(sorted(p)) for p in overrides.get("distinct_pairs", [])}

    def all_pairs_allowlisted(aids: list) -> bool:
        from itertools import combinations
        return all(tuple(sorted(pair)) in distinct_pairs for pair in combinations(sorted(aids), 2))

    by_name: dict[tuple[str, str, str], set] = defaultdict(set)
    for r in rows:
        if r["athlete_id"]:
            by_name[(r["league"], r["season"], norm(r["name"]))].add(r["athlete_id"])
    # homônimos provados distintos: nascimento completo ou id SofaScore
    # diferentes entre os atletas — não precisam de revisão humana
    fingerprint: dict[str, set] = defaultdict(set)
    for r in rows:
        if r["athlete_id"]:
            if r.get("birth_date"):
                fingerprint[r["athlete_id"]].add(("d", r["birth_date"]))
            if r.get("sofascore_id"):
                fingerprint[r["athlete_id"]].add(("s", r["sofascore_id"]))

    def proven_distinct(aids: list) -> bool:
        from itertools import combinations
        for a, b in combinations(aids, 2):
            fa, fb = fingerprint.get(a, set()), fingerprint.get(b, set())
            kinds = {k for k, _ in fa} & {k for k, _ in fb}
            if not kinds or any({v for k, v in fa if k == kind} & {v for k, v in fb if k == kind} for kind in kinds):
                return False
        return True

    proven = 0
    for (league, season, nm), aids in sorted(by_name.items()):
        if len(aids) > 1 and proven_distinct(sorted(aids)):
            proven += 1
            continue
        if len(aids) > 1 and not all_pairs_allowlisted(sorted(aids)):
            findings["homonym-collision"].append({
                "league": league, "season": season, "name": nm,
                "athlete_ids": sorted(aids),
            })

    report = {
        "generated_for": "identity audit",
        "counts": {k: len(v) for k, v in sorted(findings.items())},
        "findings": findings,
    }
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"audit -> {OUT.relative_to(ROOT)}")
    for k, v in sorted(findings.items()):
        print(f"  {k}: {len(v)}")
    print(f"  (homônimos provados distintos por nascimento/SofaScore: {proven})")
    if not findings:
        print("  nenhum achado")


if __name__ == "__main__":
    sys.exit(main() or 0)
