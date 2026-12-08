#!/usr/bin/env python3
"""
Vincula linhas estaduais ao Transfermarkt pelo elenco *da competição*.

O cache de elencos (transfermarkt-squads.json) guarda o plantel atual do clube
(~15 nomes em clubes menores): quem jogou só o estadual e saiu depois não
existe ali, e a linha fica sem tm_id (e portanto sem athlete_id).

Aqui o conjunto de candidatos vem da página de desempenho do clube NAQUELE
campeonato e temporada (`/leistungsdaten/verein/{clube}/reldata/{comp}&{ano}`),
que lista todo mundo que esteve no plantel do torneio, com idade e minutos.
O match reaproveita `match_player_in_squad` (nome + nascimento + altura) e
soma a minutagem do torneio como desempate.

Ano: o Transfermarkt numera temporadas de calendário pelo ano anterior
(Baiano 2026 = saison_id 2025).

Travas:
  - clube TM tem de ser brasileiro (countryId 26) e participante da competição;
  - um tm_id nunca é dado a duas linhas da mesma liga+temporada;
  - um tm_id já usado por OUTRO atleta (athlete_id diferente) é recusado;
  - minutagem muito divergente derruba o score.

Ligas sem dados de partida no TM (Paulista A2/A3/A4, Copa Paulista) usam o
fallback de elenco do clube nas temporadas TM ano-1 e ano (união), com as
mesmas travas.

Cache: data/transfermarkt-competition-squads.json.
Depois de aplicar, rode a cadeia de identidade (AGENTS.md, passos 2–4).

Uso:
    python scripts/backfill_tm_by_competition.py [--apply] [--only est-baiano]
        [--season 2026] [--delay 0.9] [--report caminho.json]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from engine.transfermarkt import (  # noqa: E402
    BASE_URL,
    HEADERS,
    SESSION,
    _api_batch,
    _api_get,
    _club_match_score,
    _name_similarity,
    _normalize_text,
    _player_records,
    _record_birth_year,
    _record_height_cm,
    _record_path,
    _scrape_profile,
    fetch_club_squad,
    match_player_in_squad,
)
DATA = ROOT / "data"


def write_row_tm(player: dict, directory: Path, league: str, tm: dict) -> None:
    """Grava o bloco transfermarkt na linha + family-*.json + perfil (indent=2,
    o formato dos arquivos estaduais; players.json é salvo pelo chamador)."""
    merged = {**(player.get("transfermarkt") or {}), **tm}
    player["transfermarkt"] = merged
    pid = player["player_id"]
    for family_file in directory.glob("family-*.json"):
        try:
            payload = json.loads(family_file.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        hit = False
        for entry in payload.get("players", []):
            if entry.get("player_id") == pid:
                entry["transfermarkt"] = merged
                hit = True
        if hit:
            family_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    profile_file = DATA / league / "profiles" / f"{pid}.json"
    if profile_file.exists():
        try:
            profile = json.loads(profile_file.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return
        profile["transfermarkt"] = merged
        profile_file.write_text(json.dumps(profile, ensure_ascii=False, indent=2), encoding="utf-8")
CACHE_PATH = DATA / "transfermarkt-competition-squads.json"
SQUADS_PATH = DATA / "transfermarkt-squads.json"
BRAZIL = 26

# Códigos TM por campeonato (fase principal primeiro; finais/rebaixamento somam).
LEAGUE_COMPS: dict[str, list[str]] = {
    "est-alagoano": ["BRAL"],
    "est-baiano": ["BRCB"],
    "est-carioca": ["BRCG", "BRCF", "BRCR", "BRP5"],
    "est-catarinense": ["BRSC", "BRP3"],
    "est-cearense": ["BRCE", "BCE1", "BCE2"],
    "est-gaucho": ["BRRS", "RSFF", "BRQR"],
    "est-goiano": ["BRGO", "BRP2"],
    "est-mineiro": ["BRCM", "CMR2"],
    "est-paraense": ["BRPA"],
    "est-paranaense": ["BRPR", "BRP1"],
    "est-pernambucano": ["BRPE"],
    "est-potiguar": ["BRRN", "CPF1"],
    "est-paulista-a1": ["BCP1", "BCP2", "BCPF"],
}
# Sem partidas no TM: elenco do clube (união de duas temporadas TM).
SQUAD_FALLBACK = ("est-paulista-a2", "est-paulista-a3", "est-paulista-a4", "est-copa-paulista")

ROW_RE = re.compile(r'<tr class="(?:odd|even)">(.*?)</tr>\s*(?=<tr class="(?:odd|even)">|</tbody>)', re.S)
PID_RE = re.compile(r'href="(/[^"]*/profil/spieler/(\d+))"[^>]*>([^<]+)</a>')
CELL_RE = re.compile(r"<td[^>]*>(.*?)</td>", re.S)


# ── cache ─────────────────────────────────────────────────────────────────────


def load_json(path: Path, default):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def save_json(path: Path, payload) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")


# ── fontes TM ─────────────────────────────────────────────────────────────────


def competition_clubs(code: str, tm_season: int, cache: dict, delay: float) -> list[str]:
    key = f"clubs::{code}::{tm_season}"
    if key not in cache:
        try:
            data = _api_get(f"/competition/{code}/club", {"season": tm_season}) or {}
            cache[key] = [str(c) for c in data.get("clubIds") or []]
        except Exception as exc:  # noqa: BLE001
            print(f"    ! clubes {code} {tm_season}: {exc}")
            cache[key] = []
        time.sleep(delay)
    return cache[key]


def club_records(ids: list[str], cache: dict) -> dict[str, dict]:
    missing = [i for i in ids if f"club::{i}" not in cache]
    if missing:
        for cid, rec in _api_batch("/clubs", missing).items():
            base = rec.get("baseDetails") or {}
            cache[f"club::{cid}"] = {"name": rec.get("name") or "", "short": base.get("shortName") or "",
                                     "country": base.get("countryId")}
        for cid in missing:
            cache.setdefault(f"club::{cid}", {"name": "", "short": "", "country": None})
    return {i: cache[f"club::{i}"] for i in ids}


def _to_int(text: str) -> int:
    digits = re.sub(r"[^\d]", "", text or "")
    return int(digits) if digits else 0


def club_competition_roster(club_id: str, code: str, tm_season: int, cache: dict, delay: float) -> list[dict]:
    """[{id, name, path, age, apps, minutes}] — plantel do clube no torneio."""
    key = f"roster::{code}::{tm_season}::{club_id}"
    if key in cache:
        return cache[key]
    url = f"{BASE_URL}/x/leistungsdaten/verein/{club_id}/reldata/{code}%26{tm_season}/plus/1"
    out: list[dict] = []
    try:
        resp = SESSION.get(url, headers=HEADERS, timeout=30)
        if resp.status_code == 200:
            for row in ROW_RE.findall(resp.text):
                m = PID_RE.search(row)
                if not m:
                    continue
                cells = [re.sub(r"<[^>]+>", "", c).strip() for c in CELL_RE.findall(row)]
                tail = [c for c in cells if c]
                minutes = _to_int(tail[-1]) if tail and tail[-1].endswith("'") else 0
                out.append({"id": m.group(2), "name": m.group(3).strip(), "path": m.group(1),
                            "minutes": minutes})
    except Exception as exc:  # noqa: BLE001
        print(f"    ! plantel {club_id} {code} {tm_season}: {exc}")
    cache[key] = out
    time.sleep(delay)
    return out


def enrich_with_records(entries: list[dict], cache: dict) -> None:
    """Nascimento e altura vêm do registro /players (exatos, não da idade da tabela)."""
    missing = [e["id"] for e in entries if f"player::{e['id']}" not in cache]
    if missing:
        records = _player_records(missing)
        for pid in missing:
            rec = records.get(pid) or {}
            cache[f"player::{pid}"] = {"birth_year": _record_birth_year(rec) if rec else None,
                                       "height": _record_height_cm(rec) if rec else None,
                                       "path": _record_path(rec) if rec else None}
    for e in entries:
        rec = cache[f"player::{e['id']}"]
        e["birth_year"] = rec["birth_year"]
        e["height"] = rec["height"]
        e["path"] = rec.get("path") or e.get("path")


def squad_fallback(club_tm_id: str, season: int, cache: dict, delay: float) -> list[dict]:
    """União dos elencos TM ano-1 e ano para ligas sem partidas no TM."""
    merged: dict[str, dict] = {}
    for tm_season in (season - 1, season):
        key = f"squad::{club_tm_id}::{tm_season}"
        if key not in cache:
            try:
                cache[key] = fetch_club_squad(club_tm_id, tm_season)
            except Exception as exc:  # noqa: BLE001
                print(f"    ! elenco {club_tm_id} {tm_season}: {exc}")
                cache[key] = []
            time.sleep(delay)
        for e in cache[key]:
            merged.setdefault(str(e["id"]), {**e, "id": str(e["id"]), "minutes": None})
    return list(merged.values())


# ── linhas do site ───────────────────────────────────────────────────────────


def season_dirs(league_dir: Path) -> list[tuple[int, Path]]:
    meta = load_json(league_dir / "meta.json", {})
    out = [(int(meta.get("season") or 2026), league_dir)]
    root = league_dir / "seasons"
    if root.is_dir():
        for child in sorted(root.iterdir()):
            if (child / "players.json").exists():
                out.append((int(child.name), child))
    return out


def tm_id_of(player: dict) -> str | None:
    tm = player.get("transfermarkt") or {}
    return str(tm["id"]) if tm.get("id") else None


def global_tm_owners() -> dict[str, set[str]]:
    """tm_id → athlete_ids que já o carregam (qualquer liga/temporada)."""
    owners: dict[str, set[str]] = defaultdict(set)
    paths = list(DATA.glob("*/players.json")) + list(DATA.glob("*/seasons/*/players.json"))
    for path in paths:
        try:
            rows = load_json(path, {}).get("players", [])
        except (json.JSONDecodeError, AttributeError):
            continue
        for r in rows:
            tid = tm_id_of(r)
            if tid and r.get("athlete_id"):
                owners[tid].add(r["athlete_id"])
    return owners


# ── match ─────────────────────────────────────────────────────────────────────


CLUB_AFFIXES = {"ec", "sd", "ad", "ac", "fc", "sc", "ca", "se", "cr", "ce", "esporte", "clube", "club",
                 "futebol", "de", "do", "da", "atl", "atletico", "associacao", "sociedade", "ba", "pe",
                 "ce", "rn", "rs", "sp", "pa", "go", "mg", "pr", "al", "fbc", "afc", "ltda", "saf"}


def club_tokens(name: str) -> set[str]:
    return {t for t in re.split(r"[\s\-./]+", _normalize_text(name)) if t and t not in CLUB_AFFIXES}


def club_score(ours: str, rec: dict) -> int:
    score = max(_club_match_score(ours, rec["name"]), _club_match_score(ours, rec["short"]))
    mine = club_tokens(ours)
    for label in (rec["name"], rec["short"]):
        theirs = club_tokens(label)
        if not mine or not theirs:
            continue
        if mine == theirs:
            return 200  # mesmo nome sem siglas ("Bahia" = "EC Bahia")
        if theirs <= mine or mine <= theirs:
            score = max(score, 70)  # "Atlético Alagoinhas" ⊇ "Alagoinhas AC"
    return score


def map_club(club: str, candidates: dict[str, dict]) -> str | None:
    best, best_score, second = None, 0, 0
    for cid, rec in candidates.items():
        if rec.get("country") not in (None, BRAZIL):
            continue
        score = club_score(club, rec)
        if score > best_score:
            best, best_score, second = cid, score, best_score
        elif score > second:
            second = score
    if best_score >= 60 and best_score - second >= 10:
        return best
    return None


def pick(player: dict, roster: list[dict]) -> tuple[dict | None, str]:
    """Match com minutagem como sinal extra; devolve (entrada, motivo)."""
    probe = {"name": player.get("name") or "", "birth_year": player.get("birth_year"),
             "height": player.get("height") or None}
    adjusted = []
    ours = player.get("minutes") or 0
    for e in roster:
        bonus = 0.0
        theirs = e.get("minutes")
        if theirs is not None and ours:
            if theirs == 0 and ours >= 270:
                bonus = -10.0
            elif theirs and abs(theirs - ours) <= max(90, 0.2 * ours):
                bonus = 5.0
            elif theirs and abs(theirs - ours) > max(360, 0.6 * ours):
                bonus = -6.0
        adjusted.append((bonus, e))
    # match_player_in_squad não conhece minutagem: pontua cada candidato isolado
    # (nome + nascimento + altura) e soma o bônus antes de checar score e margem.
    scores = []
    for bonus, e in adjusted:
        single = match_player_in_squad(probe, [e], min_score=0, min_margin=0)
        if single:
            scores.append((single["match_score"] + bonus, e))
    if not scores:
        return None, "sem candidato"
    scores.sort(key=lambda t: -t[0])
    best_score, best = scores[0]
    runner = scores[1][0] if len(scores) > 1 else 0.0
    if best_score < 76:
        return None, f"score baixo ({best_score:.0f} {best['name']})"
    if best_score - runner < 4:
        return None, f"empate ({best['name']} {best_score:.0f} vs {runner:.0f})"
    # Nome que não bate por inteiro ("Pedro Dias" → "Pedro Lima", apelido de TM):
    # só aceita com minutagem compatível no torneio e mesmo ano de nascimento.
    # Minutagem só prova algo com amostra: exige ≥270 min e score ≥ 85 — o resto
    # vai para o relatório (revisão humana) em vez de virar âncora.
    if _name_similarity(probe["name"], best["name"]) < 90:
        same_birth = probe["birth_year"] and best.get("birth_year") == probe["birth_year"]
        bonus = next(b for b, e in adjusted if e is best)
        proved = bonus > 0 and ours >= 270
        if not (same_birth and proved and best_score >= 85):
            return None, f"nome parcial sem prova ({best['name']})"
    return {**best, "match_score": round(best_score, 1)}, "ok"


# ── main ──────────────────────────────────────────────────────────────────────


def main() -> int:
    sys.stdout.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--apply", action="store_true", help="grava (padrão: só relatório)")
    ap.add_argument("--only", default="", help="liga (ex.: est-baiano)")
    ap.add_argument("--season", type=int, default=0)
    ap.add_argument("--delay", type=float, default=0.9)
    ap.add_argument("--report", default="")
    args = ap.parse_args()

    cache = load_json(CACHE_PATH, {})
    squads_cache = load_json(SQUADS_PATH, {})
    owners = global_tm_owners()
    report: list[dict] = []
    totals = defaultdict(int)

    leagues = list(LEAGUE_COMPS) + list(SQUAD_FALLBACK)
    if args.only:
        leagues = [lg for lg in leagues if lg == args.only]

    for league in leagues:
        league_dir = DATA / league
        if not league_dir.is_dir():
            continue
        for season, directory in season_dirs(league_dir):
            if args.season and season != args.season:
                continue
            payload = load_json(directory / "players.json", {})
            rows = payload.get("players", [])
            pending = [r for r in rows if not tm_id_of(r)]
            if not pending:
                continue
            used = {tm_id_of(r) for r in rows if tm_id_of(r)}
            tm_season = season - 1

            # candidatos por clube TM
            rosters: dict[str, list[dict]] = defaultdict(list)
            club_pool: dict[str, dict] = {}
            if league in LEAGUE_COMPS:
                for code in LEAGUE_COMPS[league]:
                    ids = competition_clubs(code, tm_season, cache, args.delay)
                    if not ids:
                        continue
                    club_pool.update(club_records(ids, cache))
                    for cid in ids:
                        for e in club_competition_roster(cid, code, tm_season, cache, args.delay):
                            prev = next((x for x in rosters[cid] if x["id"] == e["id"]), None)
                            if prev:
                                prev["minutes"] = (prev.get("minutes") or 0) + (e.get("minutes") or 0)
                            else:
                                rosters[cid].append(dict(e))
            else:
                ids = []
                for club in sorted({r.get("club") or "" for r in pending}):
                    for key in (f"{_normalize_text(club)}::{season}", f"{_normalize_text(club)}::2026"):
                        rec = squads_cache.get(key) or {}
                        if rec.get("id"):
                            ids.append(str(rec["id"]))
                            break
                club_pool.update(club_records(list(dict.fromkeys(ids)), cache))

            club_map: dict[str, str | None] = {}
            proposals: list[tuple[dict, dict]] = []
            for r in pending:
                club = r.get("club") or ""
                if club not in club_map:
                    club_map[club] = map_club(club, club_pool)
                cid = club_map[club]
                if not cid:
                    totals["sem clube TM"] += 1
                    report.append({"league": league, "season": season, "name": r["name"], "club": club,
                                   "status": "clube não mapeado"})
                    continue
                roster = rosters.get(cid) if league in LEAGUE_COMPS else None
                if roster is None:
                    roster = squad_fallback(cid, season, cache, args.delay)
                    rosters[cid] = roster
                if not roster:
                    totals["plantel vazio"] += 1
                    continue
                enrich_with_records(roster, cache)
                best, why = pick(r, roster)
                if not best:
                    totals["sem match"] += 1
                    report.append({"league": league, "season": season, "name": r["name"], "club": club,
                                   "status": why})
                    continue
                tid = str(best["id"])
                aid = r.get("athlete_id")
                other = owners.get(tid, set()) - ({aid} if aid else set())
                if tid in used or other:
                    totals["tm_id já de outro"] += 1
                    report.append({"league": league, "season": season, "name": r["name"], "club": club,
                                   "status": f"tm {tid} já de outro atleta", "tm_name": best["name"]})
                    continue
                used.add(tid)
                proposals.append((r, best))
                report.append({"league": league, "season": season, "name": r["name"], "club": club,
                               "status": "match", "tm_id": tid, "tm_name": best["name"],
                               "score": best["match_score"], "minutes": r.get("minutes"),
                               "tm_minutes": best.get("minutes"), "tm_club": club_pool[cid]["name"]})

            totals["match"] += len(proposals)
            print(f"{league} {season}: {len(pending)} sem TM → {len(proposals)} vinculados")

            if args.apply and proposals:
                for r, best in proposals:
                    try:
                        profile = _scrape_profile(best["path"] or best["id"])
                        time.sleep(args.delay)
                    except Exception as exc:  # noqa: BLE001
                        print(f"    ! perfil {best['id']}: {exc}")
                        continue
                    profile["matched_name"] = best["name"]
                    profile["match_via"] = f"competição {league} {season}"
                    write_row_tm(r, directory, league, profile)
                    if r.get("athlete_id"):
                        owners[profile["id"]].add(r["athlete_id"])
                (directory / "players.json").write_text(
                    json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            save_json(CACHE_PATH, cache)

    print("\nResumo:", dict(totals))
    if args.report:
        save_json(Path(args.report), report)
        print(f"Relatório: {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
