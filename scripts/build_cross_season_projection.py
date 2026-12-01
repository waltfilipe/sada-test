#!/usr/bin/env python3
"""Cross-season history index + per-metric supervised priors for projection (see projection_model.py)."""

from __future__ import annotations

import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from engine.json_util import dumps_json  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
BR_LEAGUES = ("serie-a", "serie-b", "serie-c")
SEASONS = ("2022", "2023", "2024", "2025")
CURRENT = "2026"

def norm_name(name: str) -> str:
    value = unicodedata.normalize("NFD", name)
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    value = re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()
    return value


def _tm_id(row: dict) -> str | None:
    tm = row.get("transfermarkt") or {}
    return str(tm.get("id")) if tm.get("id") else None


def _person_tm_ids(person: list[dict]) -> set[str]:
    return {tm_id for tm_id in (_tm_id(r) for r in person) if tm_id}


def _anchor_suspect(row: dict, tm_id: str | None, tm_physique: dict) -> bool:
    """A âncora tm da linha é fisicamente incompatível com a própria linha?

    Altura da linha diverge >=5cm da altura do perfil TM reivindicado —
    o match por nome+clube grudou o bloco de um homônimo na linha.
    """
    if not tm_id:
        return False
    h = row.get("height") or 0
    ref = (tm_physique.get(str(tm_id)) or {}).get("height")
    return bool(h and ref and abs(int(h) - int(ref)) >= 5)


def _heights(person: list[dict]) -> tuple[int, int] | None:
    hs = [int(r["height"]) for r in person if r.get("height")]
    return (min(hs), max(hs)) if hs else None


def _heights_incompatible(a: tuple[int, int] | None, b: tuple[int, int] | None) -> bool:
    """Faixas de altura disjuntas (>4cm de folga) — mesma pessoa não pode ser."""
    if not a or not b:
        return False
    return a[0] > b[1] + 4 or b[0] > a[1] + 4


def _split_persons(rows: list[dict], tm_physique: dict | None = None) -> list[list[dict]]:
    """Split an ambiguous (name, birth, family) group into persons.

    Verified Transfermarkt ids are a hard partition: rows sharing a tm_id are
    provably the same athlete, rows with different tm_ids can never merge —
    MAS um tm_id reivindicado só vale se for fisicamente compatível com a
    linha (altura da linha ≈ altura do perfil TM no cache de elencos); uma
    âncora suspeita deixa de ser prova. Altura também bloqueia merges entre
    pessoas com faixas disjuntas. Unpinned rows are chained by shared club;
    afterwards, persons whose season sets are disjoint are re-merged (same
    athlete changing clubs), unless both carry conflicting verified ids.
    """
    tm_physique = tm_physique or {}

    def verified_tm(row: dict) -> str | None:
        tm_id = _tm_id(row)
        return None if _anchor_suspect(row, tm_id, tm_physique) else tm_id

    def person_tm(person: list[dict]) -> set[str]:
        # só âncoras verificadas — uma linha com âncora de homônimo não deve
        # carregar o tm_id errado para dentro da pessoa nem bloquear merges
        return {t for t in (verified_tm(r) for r in person) if t}

    persons: list[list[dict]] = []
    for row in sorted(rows, key=lambda r: (r.get("_season") or "", r.get("_league") or "")):
        row_club = norm_name(row.get("club") or "")
        row_tm = verified_tm(row)
        row_h = int(row["height"]) if row.get("height") else None
        candidates = []
        for person in persons:
            ptm = person_tm(person)
            if row_tm and ptm:
                # verified ids disagree → provably different athletes
                if row_tm not in ptm:
                    continue
            if row_h and _heights_incompatible(
                (row_h, row_h), _heights(person)
            ):
                continue
            if row_club and any(norm_name(r.get("club") or "") == row_club for r in person):
                candidates.append(person)
        if row_tm and not candidates:
            # pin to the person already holding this tm_id, if any
            pinned = next((p for p in persons if row_tm in person_tm(p)), None)
            if pinned is not None:
                candidates.append(pinned)
        if not candidates:
            persons.append([row])
        else:
            best = max(candidates, key=lambda p: (p[-1].get("_season") or ""))
            best.append(row)
    merged: list[list[dict]] = []
    for person in persons:
        seasons = {r.get("_season") for r in person}
        ptm = person_tm(person)
        target = next(
            (
                m
                for m in merged
                if not seasons & {r.get("_season") for r in m}
                and not (ptm and person_tm(m) and ptm != person_tm(m))
                and not _heights_incompatible(_heights(person), _heights(m))
            ),
            None,
        )
        if target is None:
            merged.append(person)
        else:
            target.extend(person)
            target.sort(key=lambda r: (r.get("_season") or "", r.get("_league") or ""))
    return merged


def assign_season_keys(
    rows: list[dict],
    prev_keys: dict[tuple[str, str, str], str] | None = None,
    tm_physique: dict | None = None,
) -> dict[tuple[str, int], str]:
    """Link seasons by normalized name + birth-year cluster + family + club chain.

    Wyscout archives report the same athlete's birth year inconsistently across
    seasons (±1), so an exact name|birth match loses most history. Rows of the
    same normalized name are clustered by birth proximity (each member within
    ±1 year of the cluster's earliest birth), then split by position family
    and club-chain so homonyms don't merge into one career.
    """
    by_name: dict[str, list[dict]] = {}
    for row in rows:
        by_name.setdefault(norm_name(row.get("name", "")), []).append(row)
    index: dict[tuple[str, int], str] = {}
    for name, members in by_name.items():
        members.sort(key=lambda r: (r.get("birth_year") or 0))
        cluster_min: int | None = None
        prev_birth = 0
        groups: dict[int, list[dict]] = {}
        for row in members:
            birth = row.get("birth_year") or 0
            if not birth:
                groups.setdefault(0, []).append(row)
                continue
            if cluster_min is None or birth - prev_birth > 1:
                cluster_min = birth
            prev_birth = birth
            groups.setdefault(cluster_min, []).append(row)
        for cluster, group_rows in groups.items():
            season_counts: dict[str, int] = {}
            for row in group_rows:
                s = row.get("_season") or ""
                season_counts[s] = season_counts.get(s, 0) + 1
            # O atalho de 1-linha-por-temporada ainda exige âncoras únicas:
            # 2+ tm_ids distintos no grupo provam homônimos colados.
            persons = (
                [group_rows]
                if all(count == 1 for count in season_counts.values())
                and len({t for t in (_tm_id(r) for r in group_rows) if t}) <= 1
                else _split_persons(group_rows, tm_physique)
            )
            # Carry-forward: a person identical to a previous build keeps its
            # person_key, so transfers.json/people.json survive rebuilds.
            prev_keys = prev_keys or {}
            prefix = f"name:{name}|{cluster}|"
            taken: set[str] = set()
            for person in persons:
                votes: Counter[str] = Counter()
                for row in person:
                    old = prev_keys.get((row.get("_league"), row.get("_season"), row.get("player_id")))
                    if old and old.startswith(prefix):
                        votes[old] += 1
                person_key = next((key for key, _ in votes.most_common() if key not in taken), None)
                if person_key is None:
                    i = 0
                    while f"{prefix}{i}" in taken:
                        i += 1
                    person_key = f"{prefix}{i}"
                taken.add(person_key)
                for row in person:
                    row["_person_key"] = person_key
                    sig = (
                        name,
                        row.get("birth_year") or 0,
                        row.get("position_family") or "",
                        norm_name(row.get("club") or ""),
                    )
                    index.setdefault(sig, person_key)
    return index


def load_season_players(league: str, season: str) -> list[dict]:
    if season == CURRENT:
        base = DATA / league
    else:
        base = DATA / league / "seasons" / season
    out: list[dict] = []
    for path in base.glob("family-*.json"):
        payload = json.loads(path.read_text(encoding="utf-8"))
        for p in payload.get("players", []):
            p = dict(p)
            p["_season"] = season
            p["_league"] = league
            out.append(p)
    return out


def main() -> None:
    # Index all seasons by clustered player key (computed over every row so
    # minute thresholds don't shift the clusters)
    all_rows: list[dict] = []
    for league in BR_LEAGUES:
        for season in (*SEASONS, CURRENT):
            if season != CURRENT:
                if not (DATA / league / "seasons" / season).is_dir():
                    continue
            all_rows.extend(load_season_players(league, season))
    prev_keys: dict[tuple[str, str, str], str] = {}
    prev_path = DATA / "cross-season" / "persons.json"
    if prev_path.exists():
        try:
            prev_persons = json.loads(prev_path.read_text(encoding="utf-8"))
            for lg, seasons in prev_persons.items():
                for s, mapping in seasons.items():
                    for pid, key in mapping.items():
                        prev_keys[(lg, s, pid)] = key
        except json.JSONDecodeError:
            pass
    # Física de referência por tm_id (cache de elencos): altura/nascimento do
    # perfil verificado — invalida âncoras de homônimo coladas por nome+clube.
    squads_path = DATA / "transfermarkt-squads.json"
    tm_physique: dict[str, dict] = {}
    if squads_path.exists():
        try:
            for entry in json.loads(squads_path.read_text(encoding="utf-8")).values():
                for e in entry.get("squad", []):
                    tid = str(e.get("id") or "")
                    if tid and tid not in tm_physique:
                        tm_physique[tid] = {
                            "height": e.get("height"),
                            "birth_year": e.get("birth_year"),
                        }
        except json.JSONDecodeError:
            pass
    key_index = assign_season_keys(all_rows, prev_keys, tm_physique)

    # ``pin_person`` overrides (liga/temporada/player_id -> person_key): força
    # de pessoa no nivel do grafo — a contrapartida do ``row_athlete`` para
    # splits que a inferencia nao resolve (ex.: homonimos colados pelo merge
    # de temporadas disjuntas). Linhas pinadas nao podem ser absorvidas por
    # outra pessoa.
    try:
        _ov = json.loads((DATA / "cross-season" / "identity-overrides.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        _ov = {}
    for row in all_rows:
        forced = (_ov.get("pin_person") or {}).get(
            f"{row.get('_league')}/{row.get('_season')}/{row.get('player_id')}"
        )
        if forced:
            row["_person_key"] = forced
            sig = (
                norm_name(row.get("name", "")),
                row.get("birth_year") or 0,
                row.get("position_family") or "",
                norm_name(row.get("club") or ""),
            )
            key_index[sig] = forced

    timeline: dict[str, list[dict]] = {}
    persons_map: dict[str, dict[str, dict[str, str]]] = {}
    for p in all_rows:
        key = p.get("_person_key")
        if not key:
            continue
        persons_map.setdefault(p["_league"], {}).setdefault(p["_season"], {})[p["player_id"]] = key
        if (p.get("minutes") or 0) < 180:
            continue
        timeline.setdefault(key, []).append(p)

    for key in timeline:
        timeline[key].sort(key=lambda r: (r.get("_season") or "", r.get("_league") or ""))

    # ── Estaduais entram no histórico da projeção ────────────────────────────
    # Linhas est-* NÃO participam do clustering acima (person_keys nacionais
    # ficam intactos). Entram aqui pelo athlete_id carimbado pela cadeia de
    # identidade, mapeado ao person_key via athletes.json. Cobre o grupo
    # "sem histórico nacional" com temporadas reais medidas.
    athlete_person: dict[str, str] = {}
    reg_path = DATA / "cross-season" / "athletes.json"
    if reg_path.is_file():
        try:
            for aid, rec in (json.loads(reg_path.read_text(encoding="utf-8")).get("athletes") or {}).items():
                if rec.get("person_key"):
                    athlete_person[aid] = rec["person_key"]
        except json.JSONDecodeError:
            pass
    est_injected = 0
    for est_dir in sorted(DATA.glob("est-*")):
        seasons_dir = est_dir / "seasons"
        if not seasons_dir.is_dir():
            continue
        for season_dir in sorted(seasons_dir.iterdir()):
            if not season_dir.is_dir() or season_dir.name == CURRENT:
                continue
            for row in load_season_players(est_dir.name, season_dir.name):
                key = athlete_person.get(row.get("athlete_id") or "")
                if not key or (row.get("minutes") or 0) < 180:
                    continue
                row["_estadual"] = True
                timeline.setdefault(key, []).append(row)
                est_injected += 1
    print(f"Linhas estaduais no historico da projecao: {est_injected}")

    from projection_model import (  # noqa: E402
        backtest,
        extract_samples,
        fit_ridge,
        league_tier,
        predict,
        transitions,
        _features,
    )

    for rows in timeline.values():
        for row in rows:
            row["_samples"] = extract_samples(row)
            row["_n90"] = (row.get("minutes") or 0) / 90

    # Agrega linhas da MESMA temporada (nacional + estadual no mesmo ano):
    # minutos somados, amostras ponderadas por minutos, liga/clube/família da
    # linha dominante. Sem isso y1/hist ficam ambíguos entre duas linhas do
    # mesmo ano. Famílias divergentes na mesma temporada não se misturam —
    # ficam só as da família dominante em minutos.
    for key, rows in timeline.items():
        by_season: dict[str, list[dict]] = {}
        for r in rows:
            by_season.setdefault(r.get("_season") or "", []).append(r)
        merged_rows: list[dict] = []
        for season, group in by_season.items():
            fam_minutes: dict[str, float] = {}
            for r in group:
                fam = r.get("position_family") or ""
                fam_minutes[fam] = fam_minutes.get(fam, 0.0) + (r.get("minutes") or 0)
            dom_fam = max(fam_minutes, key=fam_minutes.get)
            grp = [r for r in group if (r.get("position_family") or "") == dom_fam] or list(group)
            rep = max(grp, key=lambda r: r.get("minutes") or 0)
            total_minutes = sum((r.get("minutes") or 0) for r in grp)
            merged = dict(rep)
            merged["minutes"] = total_minutes
            merged["_n90"] = total_minutes / 90
            merged["_has_national"] = any(not g.get("_estadual") for g in grp)
            merged["_league"] = rep.get("_league")
            sample_keys: set[str] = set()
            for r in grp:
                sample_keys.update((r.get("_samples") or {}).keys())
            merged_samples: dict[str, dict] = {}
            for sk in sample_keys:
                num = den = 0.0
                meta = None
                for r in grp:
                    s = (r.get("_samples") or {}).get(sk)
                    if s is None:
                        continue
                    w = max(1.0, (r.get("_n90") or 0))
                    num += s["value"] * w
                    den += w
                    meta = s
                if den > 0 and meta is not None:
                    merged_samples[sk] = {**meta, "value": num / den}
            merged["_samples"] = merged_samples
            merged_rows.append(merged)
        timeline[key] = sorted(merged_rows, key=lambda r: (r.get("_season") or "", r.get("_league") or ""))

    families = sorted({r.get("position_family") for rows in timeline.values() for r in rows if r.get("position_family")})
    keys_by_family: dict[str, set[str]] = {}
    for rows in timeline.values():
        for r in rows:
            keys_by_family.setdefault(r.get("position_family"), set()).update(r["_samples"].keys())

    models: dict[str, dict] = {}
    fitted = 0
    for family in families:
        for key in sorted(keys_by_family.get(family, ())):
            model = fit_ridge(transitions(timeline, family, key))
            if model:
                models[f"{family}|{key}"] = model
                fitted += 1

    bt = backtest(timeline, families, keys_by_family)
    out_models = DATA / "cross-season" / "models.json"
    out_models.parent.mkdir(parents=True, exist_ok=True)
    out_models.write_text(dumps_json(models), encoding="utf-8")
    (DATA / "cross-season" / "backtest.json").write_text(dumps_json(bt), encoding="utf-8")
    (DATA / "cross-season" / "persons.json").write_text(dumps_json(persons_map), encoding="utf-8")
    print(f"Fitted {fitted} per-metric ridge models; backtest 2025 (train<=2024):")
    for fam, rep in bt.items():
        print(f"  {fam}: {rep}")

    enriched = 0
    registry_path = DATA / "cross-season" / "athletes.json"
    athlete_rows: dict[str, set] = {}
    if registry_path.is_file():
        try:
            reg = json.loads(registry_path.read_text(encoding="utf-8"))
            for aid, rec in (reg.get("athletes") or {}).items():
                athlete_rows[aid] = {
                    (r.get("league"), r.get("season"), r.get("player_id"))
                    for r in (rec.get("rows") or [])
                }
        except json.JSONDecodeError:
            pass
    for league in BR_LEAGUES:
        for path in sorted((DATA / league).glob("family-*.json")):
            payload = json.loads(path.read_text(encoding="utf-8"))
            for player in payload.get("players", []):
                player.pop("cross_season", None)
                family = player.get("position_family") or path.stem.removeprefix("family-")
                sig = (
                    norm_name(player.get("name", "")),
                    player.get("birth_year") or 0,
                    family,
                    norm_name(player.get("club") or ""),
                )
                key = key_index.get(sig)
                hist = timeline.get(key, []) if key else []
                owned = athlete_rows.get(player.get("athlete_id") or "")
                if owned and hist:
                    # Posse por tupla do registro (linhas nacionais) OU pelo
                    # athlete_id carimbado na propria linha — o registro nao
                    # lista linhas est-*, sem isso o filtro descartava todo
                    # o historico estadual injetado.
                    aid = player.get("athlete_id") or ""
                    filtered = [
                        h
                        for h in hist
                        if (h.get("_league"), h.get("_season"), h.get("player_id")) in owned
                        or (aid and h.get("athlete_id") == aid)
                    ]
                    if filtered:
                        hist = filtered
                past = [h for h in hist if h.get("_season") != CURRENT]
                if not past:
                    continue
                ordered = sorted(past, key=lambda h: (h.get("_season") or "", h.get("_league") or ""))
                age = 2026 - (player.get("birth_year") or 1998)
                tier_cur = league_tier(league)
                cur_samples = extract_samples(player)
                low_minutes = (player.get("minutes_pct") or 100) < 50
                metrics: dict[str, dict] = {}
                for sample_key, cur_sample in cur_samples.items():
                    feats = _features(ordered, sample_key, age, tier_cur)
                    if feats is None:
                        continue
                    model = models.get(f"{family}|{sample_key}")
                    signed = cur_sample["signed"]
                    if model:
                        predicted = predict(model, feats, signed)
                        resid_sd, train_n90 = model["resid_sd"], model["train_n90"]
                    else:
                        predicted = feats[2]
                        resid_sd, train_n90 = None, None
                    vals = [h["_samples"][sample_key]["value"] for h in ordered if sample_key in h["_samples"]]
                    spread = max(vals) - min(vals) if len(vals) >= 2 else 999.0
                    consistent = spread <= max(0.35 * max(feats[2], 0.01), 0.4)
                    obs = cur_sample["value"]
                    tol = max(0.5 * max(abs(predicted), 0.5), 0.6, 2 * (resid_sd or 0))
                    flag = bool(abs(obs - predicted) > tol and low_minutes and not consistent)
                    entry = {"predicted": round(predicted, 4)}
                    if flag:
                        entry["role_change_flag"] = True
                    if resid_sd is not None:
                        entry["resid_sd"] = round(resid_sd, 4)
                        entry["train_n90"] = round(train_n90, 2)
                    metrics[sample_key] = entry
                if not metrics:
                    continue
                player["cross_season"] = {
                    "seasons": [
                        {
                            "year": h.get("_season"),
                            "league": h.get("_league"),
                            "minutes": h.get("minutes"),
                            "club": h.get("club"),
                        }
                        for h in past
                        if h.get("_has_national", True)
                    ],
                    "metrics": metrics,
                }
                enriched += 1
            path.write_text(dumps_json(payload), encoding="utf-8")
            prof_dir = DATA / league / "profiles"
            if prof_dir.is_dir():
                for player in payload.get("players", []):
                    cid = player.get("player_id")
                    if cid and (prof_dir / f"{cid}.json").is_file():
                        (prof_dir / f"{cid}.json").write_text(dumps_json(player), encoding="utf-8")

    print(f"Wrote models -> {out_models}")
    print(f"Enriched {enriched} player rows with cross_season")


if __name__ == "__main__":
    main()
