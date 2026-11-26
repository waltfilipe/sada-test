from __future__ import annotations

import json
import os
import re
import time
import unicodedata
from datetime import date
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parents[2]
CACHE_PATH = ROOT / "data" / "transfermarkt-cache.json"
CLUB_CACHE_PATH = ROOT / "data" / "transfermarkt-clubs.json"
BASE_URL = "https://www.transfermarkt.com.br"
API_URL = "https://tmapi-alpha.transfermarkt.technology"
DEFAULT_SEASON = 2025

HEADERS = {
    "Accept": "application/json",
    "User-Agent": "transfermarkt-api",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
}

SESSION = requests.Session()
SESSION.headers.update(HEADERS)

# Clubs that are not real teams; mapped to the labels the old pt-BR scrape
# produced so sentinel checks ("sem clube"/"fim de carreira") keep working.
SPECIAL_CLUB_NAMES = {
    "123": "Fim de carreira",
    "515": "Sem clube",
}

CLUB_ALIASES: dict[str, list[str]] = {
    "athletico paranaense": ["athletico", "athletico paranaense", "cap"],
    "atletico mineiro": ["atlético mineiro", "atletico mineiro", "atl mineiro"],
    "vasco da gama": ["vasco", "cr vasco"],
    "red bull bragantino": ["bragantino", "rb bragantino", "red bull bragantino"],
    "sao paulo": ["são paulo", "spfc"],
    "internacional": ["inter", "sport club internacional"],
    "gremio": ["grêmio"],
    "cruzeiro": ["cruzeiro esporte clube"],
    "fluminense": ["fluminense football club"],
    "corinthians": ["sc corinthians", "corinthians"],
    "palmeiras": ["se palmeiras", "palmeiras"],
    "flamengo": ["cr flamengo", "flamengo"],
    "santos": ["santos fc"],
    "bahia": ["ec bahia", "bahia"],
    "fortaleza": ["fortaleza ec"],
    "ceara": ["ceará", "ceara sc"],
    "chapecoense": ["chapecoense af"],
    "mirassol": ["mirassol fc"],
    "remo": ["clube do remo"],
}


def _normalize_text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if not text or text.lower() == "nan":
        return ""
    value = unicodedata.normalize("NFKD", text)
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    value = value.lower()
    value = re.sub(r"[^a-z0-9]+", " ", value)
    return re.sub(r"\s+", " ", value).strip()


def _club_match_score(player_club: str, tm_club: str) -> int:
    player_norm = _normalize_text(player_club)
    tm_norm = _normalize_text(tm_club)
    if not player_norm or not tm_norm:
        return 0
    if player_norm in tm_norm or tm_norm in player_norm:
        return 100
    player_tokens = set(player_norm.split())
    tm_tokens = set(tm_norm.split())
    overlap = len(player_tokens & tm_tokens)
    if overlap:
        return 40 + overlap * 10
    for alias_key, aliases in CLUB_ALIASES.items():
        if alias_key in player_norm or any(alias in player_norm for alias in aliases):
            if any(alias in tm_norm for alias in aliases) or alias_key in tm_norm:
                return 80
    return 0


def _format_market_value_pt(raw: str | None, eur: int | None) -> str | None:
    if raw:
        cleaned = re.split(r"\s+Última alteração:", raw, maxsplit=1)[0].strip()
        cleaned = re.sub(r"\s+", " ", cleaned)
        return cleaned.replace("€", "€ ").replace("€  ", "€ ").strip()
    if eur is None:
        return None
    if eur >= 1_000_000:
        value = eur / 1_000_000
        text = f"{value:.2f}".rstrip("0").rstrip(".")
        return f"€ {text} mi"
    if eur >= 1_000:
        value = eur / 1_000
        text = f"{value:.0f}" if value.is_integer() else f"{value:.1f}"
        return f"€ {text} mil"
    return f"€ {eur}"


def _contract_remaining(contract_until: str | None) -> str | None:
    if not contract_until:
        return None
    try:
        end = date.fromisoformat(contract_until)
    except ValueError:
        return None
    today = date.today()
    if end <= today:
        return "Contrato vencido"
    years = end.year - today.year
    months = end.month - today.month
    days = end.day - today.day
    if days < 0:
        months -= 1
    if months < 0:
        years -= 1
        months += 12
    parts: list[str] = []
    if years:
        parts.append(f"{years} ano{'s' if years > 1 else ''}")
    if months:
        parts.append(f"{months} mes{'es' if months > 1 else ''}")
    if not parts:
        parts.append(f"{max((end - today).days, 1)} dia(s)")
    return " e ".join(parts)


def _tm_offline() -> bool:
    return os.environ.get("SCOUT_TM_OFFLINE", "").strip().lower() in {"1", "true", "yes"}


def seed_cache_from_profiles(profiles_root: Path) -> int:
    """Keep headshots already saved on profiles when the player returns in a new export."""
    cache = _load_cache()
    added = 0
    for path in profiles_root.rglob("*.json"):
        if path.parent.name != "profiles":
            continue
        try:
            player = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        tm = player.get("transfermarkt")
        name = player.get("name")
        club = player.get("club")
        if not tm or not name or not club:
            continue
        key = f"{_normalize_text(str(name))}::{_normalize_text(str(club))}"
        if cache.get(key):
            continue
        cache[key] = tm
        added += 1
    if added:
        _save_cache(cache)
    return added


def _load_cache() -> dict[str, Any]:
    if CACHE_PATH.exists():
        return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    return {}


def _save_cache(cache: dict[str, Any]) -> None:
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")


def load_club_cache() -> dict[str, Any]:
    if CLUB_CACHE_PATH.exists():
        return json.loads(CLUB_CACHE_PATH.read_text(encoding="utf-8"))
    return {}


def save_club_cache(cache: dict[str, Any]) -> None:
    CLUB_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    CLUB_CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")


# ── JSON API transport ────────────────────────────────────────────────────────
# Transfermarkt's own frontend consumes an internal JSON API (tmapi-*). It is
# undocumented and can change without notice, but it returns the same data the
# HTML pages render — structured, faster and friendlier to rate limits.


def _api_get(path: str, params: Any = None) -> Any:
    """GET a tmapi route; returns the `data` payload, or None on 404."""
    response = SESSION.get(f"{API_URL}{path}", params=params, timeout=25)
    if response.status_code == 404:
        return None
    if response.status_code == 202 or response.headers.get("x-amzn-waf-action"):
        raise RuntimeError(f"Transfermarkt API blocked the request for {path}")
    response.raise_for_status()
    body = response.json()
    if not isinstance(body, dict) or not body.get("success") or "data" not in body:
        raise RuntimeError(f"Transfermarkt API: unexpected payload for {path}")
    return body["data"]


def _api_batch(route: str, ids: Any) -> dict[str, dict]:
    """Fetch records from a batch route (/players, /clubs), indexed by id."""
    unique = [str(i) for i in dict.fromkeys(str(i) for i in ids if i not in (None, ""))]
    out: dict[str, dict] = {}
    for start in range(0, len(unique), 100):
        chunk = unique[start : start + 100]
        data = _api_get(route, [("ids[]", item) for item in chunk]) or []
        for entity in data:
            out[str(entity.get("id"))] = entity
    return out


# Run-scoped record cache: squad listings and searches already fetch the full
# /players records, so profile lookups for matched players cost zero requests.
_PLAYER_RECORDS: dict[str, dict] = {}


def _player_records(ids: Any) -> dict[str, dict]:
    fresh = _api_batch("/players", ids)
    _PLAYER_RECORDS.update(fresh)
    return fresh


def _player_record(player_id: Any) -> dict | None:
    pid = str(player_id)
    if pid not in _PLAYER_RECORDS:
        _player_records([pid])
    return _PLAYER_RECORDS.get(pid)


_CLUB_NAMES: dict[str, str] = {}


def _club_names(ids: Any) -> dict[str, str]:
    clubs = _api_batch("/clubs", ids)
    names = {cid: club.get("name") for cid, club in clubs.items()}
    _CLUB_NAMES.update(names)
    return names


def _club_name(club_id: Any) -> str | None:
    cid = str(club_id) if club_id not in (None, "") else ""
    if not cid:
        return None
    if cid in SPECIAL_CLUB_NAMES:
        return SPECIAL_CLUB_NAMES[cid]
    if cid not in _CLUB_NAMES:
        _club_names([cid])
    return _CLUB_NAMES.get(cid)


# ── Player record helpers ─────────────────────────────────────────────────────


def _current_assignment(player: dict) -> dict | None:
    """Club assignment of type "current" (national-team entries are separate)."""
    return next((a for a in player.get("clubAssignments") or [] if a.get("type") == "current"), None)


def _record_birth_year(player: dict) -> int | None:
    dob = (player.get("lifeDates") or {}).get("dateOfBirth") or ""
    match = re.match(r"(\d{4})", dob)
    return int(match.group(1)) if match else None


def _record_height_cm(player: dict) -> int | None:
    height = (player.get("attributes") or {}).get("height")
    return round(height * 100) if height else None


def _record_path(player: dict) -> str | None:
    relative = player.get("relativeUrl")
    if relative:
        return relative
    pid = player.get("id")
    return f"/profil/spieler/{pid}" if pid else None


def _mv_eur(money: dict | None) -> int | None:
    """Numeric EUR value; upstream uses 0 for "no valuation" (shown as "-")."""
    value = (money or {}).get("value")
    try:
        value = int(value)
    except (TypeError, ValueError):
        return None
    return value or None


def _mv_label(eur: int | None) -> str | None:
    return _format_market_value_pt(None, eur)


# ── Squad-based resolution ────────────────────────────────────────────────────
# The quick search fails for the two most common shapes in the dataset:
# abbreviated first names ("G. Gómez" returns zero hits) and very common single
# names ("Bastos" returns players from every league). Pulling the club's squad
# once and matching inside it removes both problems: the candidate set is ~30
# players and each row carries a birth date and height to break ties.


def _format_foot_pt(raw: str | None) -> str | None:
    """Store the dominant foot as Destro, Canhoto or Ambidestro."""
    if not raw:
        return None
    value = raw.strip().lower()
    if not value or value in {"nan", "unknown", "none", "n/a", "-", "—"}:
        return None
    if "amb" in value or value in {"both", "either", "ambos"}:
        return "Ambidestro"
    if "canh" in value or "esquer" in value or value in {"left", "l"}:
        return "Canhoto"
    if "destr" in value or "direit" in value or value in {"right", "r"}:
        return "Destro"
    return None


# Brazilian tiers are pulled as a directory so domestic clubs never fall through
# to the global search, which happily returns US Cremonese for "Remo" and the
# Portuguese Vitória SC for "Vitória".
BRAZIL_COMPETITIONS = ("BRA1", "BRA2")

# Names the scorer cannot separate on its own: two Botafogos and two Grêmios
# play in these tiers, and "Remo"/"Vitória" collide with the club's full name.
CLUB_DIRECTORY_OVERRIDES = {
    "botafogo": "botafogo fr",
    "gremio": "gremio fbpa",
    "remo": "clube do remo",
    "vitoria": "ec vitoria",
    "nautico": "nautico",
}

# Foreign clubs whose names look Brazilian to the scorer. The Italian Juventus
# is otherwise matched to EC Juventude.
CLUB_DIRECTORY_SKIP = {"juventus"}


def fetch_competition_clubs(code: str, season: int = DEFAULT_SEASON) -> list[dict[str, Any]]:
    data = _api_get(f"/competition/{code}/club", {"season": season}) or {}
    club_ids = [str(i) for i in data.get("clubIds") or []]
    names = _club_names(club_ids)
    return [{"id": club_id, "name": names[club_id]} for club_id in club_ids if names.get(club_id)]


def build_club_directory(
    club_cache: dict[str, Any],
    season: int = DEFAULT_SEASON,
    delay: float = 0.8,
) -> list[dict[str, Any]]:
    directory = club_cache.get("__directory__")
    if directory:
        return directory

    collected: list[dict[str, Any]] = []
    for code in BRAZIL_COMPETITIONS:
        try:
            collected.extend(fetch_competition_clubs(code, season))
            time.sleep(delay)
        except Exception:
            continue

    club_cache["__directory__"] = collected
    return collected


def match_club_in_directory(name: str, directory: list[dict[str, Any]]) -> dict[str, Any] | None:
    if not directory:
        return None

    normalized = _normalize_text(name)
    if normalized in CLUB_DIRECTORY_SKIP:
        return None

    # The directory only lists senior squads, so youth teams must go to search.
    if re.search(r"\bu-?\d{2}\b", normalized):
        return None

    override = CLUB_DIRECTORY_OVERRIDES.get(normalized)
    if override:
        for club in directory:
            if _normalize_text(club["name"]) == override:
                return club

    scored: list[tuple[float, dict[str, Any]]] = []
    for club in directory:
        score = max(float(_club_match_score(name, club["name"])), _name_similarity(name, club["name"]))
        scored.append((score, club))

    scored.sort(key=lambda item: item[0], reverse=True)
    best_score, best = scored[0]
    runner_up = scored[1][0] if len(scored) > 1 else 0.0
    if best_score < 55 or (best_score - runner_up) < 5:
        return None
    return best


def search_club(name: str) -> dict[str, Any] | None:
    """Resolve a club name to its Transfermarkt id via the quick search."""
    data = _api_get("/quick-search", {"term": name, "page": 1}) or {}
    club_ids = [str(i) for i in (data.get("result") or {}).get("clubIds") or []]
    names = _club_names(club_ids)

    candidates = [{"id": cid, "name": names[cid]} for cid in club_ids if names.get(cid)]
    if not candidates:
        return None

    wants_youth = bool(re.search(r"\bu-?\d{2}\b", _normalize_text(name)))
    scored: list[tuple[float, dict[str, Any]]] = []
    for candidate in candidates:
        score = float(_club_match_score(name, candidate["name"]))
        score = max(score, _name_similarity(name, candidate["name"]) * 0.8)
        is_youth = bool(re.search(r"\bu-?\d{2}\b", _normalize_text(candidate["name"])))
        if is_youth != wants_youth:
            score -= 45
        scored.append((score, candidate))

    scored.sort(key=lambda item: item[0], reverse=True)
    best_score, best = scored[0]
    return best if best_score >= 45 else None


def fetch_club_squad(club_id: str, season: int = DEFAULT_SEASON) -> list[dict[str, Any]]:
    """Return every player listed on a club's squad page for the season."""
    params = {"season": season} if season is not None else None
    data = _api_get(f"/club/{club_id}/squad", params) or {}
    members = data.get("squad") or []
    player_ids = [str(m["playerId"]) for m in members if m.get("playerId")]
    records = _player_records(player_ids)

    squad: list[dict[str, Any]] = []
    for player_id in player_ids:
        player = records.get(player_id)
        if not player:
            continue
        squad.append(
            {
                "id": player_id,
                "name": player.get("name") or "",
                "path": _record_path(player) or f"/profil/spieler/{player_id}",
                "birth_year": _record_birth_year(player),
                "height": _record_height_cm(player),
            }
        )
    return squad


def _name_similarity(query: str, candidate: str) -> float:
    """
    Score two names 0-100, tolerating abbreviated first names and extra or
    missing name parts. "G. Gómez" and "Gustavo Gómez" score as a full match
    because every query token is accounted for: the surname matches outright
    and the initial matches the first letter of a leftover candidate token.
    """
    q = _normalize_text(query)
    c = _normalize_text(candidate)
    if not q or not c:
        return 0.0
    if q == c:
        return 100.0

    q_tokens = q.split()
    c_tokens = c.split()
    q_words = [token for token in q_tokens if len(token) > 1]
    q_initials = [token for token in q_tokens if len(token) == 1]

    leftover = list(c_tokens)
    matched = 0
    for word in q_words:
        if word in leftover:
            leftover.remove(word)
            matched += 1

    for initial in q_initials:
        hit = next((token for token in leftover if token.startswith(initial)), None)
        if hit:
            leftover.remove(hit)
            matched += 1

    coverage_query = matched / len(q_tokens) if q_tokens else 0.0
    coverage_candidate = matched / len(c_tokens) if c_tokens else 0.0
    ratio = SequenceMatcher(None, q, c).ratio()

    if coverage_query >= 1.0:
        score = 90.0 + 6.0 * coverage_candidate
    elif coverage_candidate >= 1.0:
        score = 82.0 + 6.0 * coverage_query
    elif matched:
        score = 55.0 + 25.0 * max(coverage_query, coverage_candidate)
    else:
        score = 0.0

    score = max(score, ratio * 88.0)

    if len(q_tokens) > 1 and len(c_tokens) > 1 and q_tokens[-1] == c_tokens[-1] and len(q_tokens[-1]) > 3:
        score += 4.0

    return min(score, 100.0)


def match_player_in_squad(
    player: dict[str, Any],
    squad: list[dict[str, Any]],
    min_score: float = 76.0,
    min_margin: float = 4.0,
) -> dict[str, Any] | None:
    """Pick the squad entry for a player, using birth year and height as tie-breakers."""
    if not squad:
        return None

    scored: list[tuple[float, dict[str, Any]]] = []
    for entry in squad:
        score = _name_similarity(player["name"], entry["name"])
        if score <= 0:
            continue

        birth = player.get("birth_year")
        if birth and entry.get("birth_year"):
            delta = abs(int(birth) - int(entry["birth_year"]))
            if delta == 0:
                score += 7
            elif delta == 1:
                score += 2
            else:
                score -= 28

        height = player.get("height")
        if height and entry.get("height"):
            delta = abs(int(height) - int(entry["height"]))
            if delta <= 2:
                score += 4
            elif delta > 6:
                score -= 12

        scored.append((score, entry))

    if not scored:
        return None

    scored.sort(key=lambda item: item[0], reverse=True)
    best_score, best = scored[0]
    runner_up = scored[1][0] if len(scored) > 1 else 0.0

    if best_score < min_score or (best_score - runner_up) < min_margin:
        return None

    return {**best, "match_score": round(best_score, 1)}


def _search_players(name: str) -> list[dict[str, Any]]:
    data = _api_get("/quick-search", {"term": name, "page": 1}) or {}
    player_ids = [str(i) for i in (data.get("result") or {}).get("playerIds") or []]
    records = _player_records(player_ids)

    club_ids = {
        str(a["clubId"])
        for a in (_current_assignment(p) or {} for p in records.values())
        if a.get("clubId")
    }
    clubs = _club_names(club_ids)

    results: list[dict[str, Any]] = []
    for player_id in player_ids:
        player = records.get(player_id)
        if not player:
            continue
        assignment = _current_assignment(player) or {}
        club_id = str(assignment.get("clubId") or "")
        club = SPECIAL_CLUB_NAMES.get(club_id) or clubs.get(club_id) or ""
        eur = _mv_eur((player.get("marketValueDetails") or {}).get("current"))
        results.append(
            {
                "id": player_id,
                "name": player.get("name") or "",
                "club": club,
                "age": (player.get("lifeDates") or {}).get("age"),
                "market_value": _mv_label(eur),
                "market_value_eur": eur,
                "path": _record_path(player) or f"/profil/spieler/{player_id}",
            }
        )
    return results


def _name_query_variants(name: str) -> list[str]:
    """
    Query forms to try, most specific first. The site returns nothing for an
    abbreviated first name, so the surname alone is often the only form that
    produces hits for a player who has changed clubs.
    """
    variants = [name]
    tokens = [token for token in _normalize_text(name).split() if len(token) > 1]
    if tokens:
        joined = " ".join(tokens)
        if joined != _normalize_text(name):
            variants.append(joined)
        if len(tokens) > 1:
            variants.append(" ".join(tokens[-2:]))
        variants.append(tokens[-1])

    seen: set[str] = set()
    ordered: list[str] = []
    for variant in variants:
        key = _normalize_text(variant)
        if key and key not in seen:
            seen.add(key)
            ordered.append(variant)
    return ordered


def find_player_without_club(
    player: dict[str, Any],
    delay: float = 0.8,
    min_score: float = 82.0,
) -> dict[str, Any] | None:
    """
    Last resort for athletes who left the club recorded in our dataset: search
    by name variants and validate the hit against the age shown in the results,
    ignoring the club entirely.
    """
    birth_year = player.get("birth_year")
    if not birth_year:
        return None
    expected_age = date.today().year - int(birth_year)

    for variant in _name_query_variants(player["name"]):
        try:
            results = _search_players(variant)
            time.sleep(delay)
        except Exception:
            continue

        scored: list[tuple[float, dict[str, Any]]] = []
        for result in results:
            score = _name_similarity(player["name"], result.get("name", ""))
            age = result.get("age")
            if age is None:
                score -= 12
            elif abs(age - expected_age) <= 1:
                score += 10
            else:
                score -= 40
            scored.append((score, result))

        if not scored:
            continue

        scored.sort(key=lambda item: item[0], reverse=True)
        best_score, best = scored[0]
        runner_up = scored[1][0] if len(scored) > 1 else 0.0
        if best_score < min_score or (best_score - runner_up) < 4:
            continue

        try:
            profile = _scrape_profile(best["path"])
            time.sleep(delay)
        except Exception:
            continue

        profile["matched_name"] = best["name"]
        profile["match_score"] = round(best_score, 1)
        return profile

    return None


def _pick_search_result(name: str, club: str, results: list[dict[str, Any]]) -> dict[str, Any] | None:
    if not results:
        return None
    if len(results) == 1:
        return results[0]

    name_norm = _normalize_text(name)
    scored: list[tuple[int, dict[str, Any]]] = []
    for result in results:
        score = _club_match_score(club, result.get("club", ""))
        if _normalize_text(result.get("name", "")) == name_norm:
            score += 25
        elif name_norm in _normalize_text(result.get("name", "")):
            score += 10
        scored.append((score, result))
    scored.sort(key=lambda item: item[0], reverse=True)
    best_score, best = scored[0]
    return best if best_score >= 40 else None


def _loan_parent(player_id: Any, current_club_id: str | None) -> str | None:
    """
    Name of the club that owns a player currently out on loan, or None.

    The player record does not mark loans, so we look at the transfer history:
    the latest movement effective today being an ACTIVE_LOAN_TRANSFER into the
    current club means the source club is the parent. Scheduled future returns
    (already listed under "terminated") are ignored by the date filter.
    """
    if not current_club_id or current_club_id in SPECIAL_CLUB_NAMES:
        return None
    history = _api_get(f"/transfer/history/player/{player_id}")
    records = ((history or {}).get("history") or {}).get("terminated") or []
    if not records:
        return None

    today = date.today().isoformat()
    latest = max(
        (r for r in records if ((r.get("details") or {}).get("date") or "")[:10] <= today),
        key=lambda r: (r.get("details") or {}).get("date") or "",
        default=None,
    )
    if not latest:
        return None
    type_details = (latest.get("typeDetails") or {}).get("type") or ""
    destination = str((latest.get("transferDestination") or {}).get("clubId") or "")
    if "LOAN" not in type_details.upper() or "RETURN" in type_details.upper() or "END" in type_details.upper():
        return None
    if destination != str(current_club_id):
        return None
    return _club_name((latest.get("transferSource") or {}).get("clubId"))


def _scrape_profile(path: str) -> dict[str, Any]:
    """Profile fields for a player, given any .../spieler/<id> path (or bare id)."""
    match = re.search(r"/spieler/(\d+)", path) or re.search(r"/player/(\d+)", path)
    player_id = match.group(1) if match else str(path).strip().rstrip("/").rsplit("/", 1)[-1]
    player = _player_record(player_id)
    if not player:
        raise RuntimeError(f"Transfermarkt API: no record for player {player_id}")

    attributes = player.get("attributes") or {}
    assignment = _current_assignment(player) or {}
    club_id = str(assignment.get("clubId") or "") or None
    eur = _mv_eur((player.get("marketValueDetails") or {}).get("current"))
    contract_until = attributes.get("contractUntil") or None
    relative = _record_path(player) or f"/profil/spieler/{player_id}"

    return {
        "id": str(player.get("id") or player_id),
        "photo": player.get("portraitUrl"),
        "market_value": _mv_label(eur),
        "market_value_eur": eur,
        "contract_until": contract_until,
        "contract_remaining": _contract_remaining(contract_until),
        "on_loan_from": _loan_parent(player.get("id"), club_id),
        "club": _club_name(club_id),
        "profile_url": f"{BASE_URL}{relative}",
        "foot": _format_foot_pt((attributes.get("preferredFoot") or {}).get("name")),
        "height": _record_height_cm(player),
    }


def fetch_player_transfermarkt(name: str, club: str, cache: dict[str, Any], delay: float = 0.9) -> dict[str, Any] | None:
    cache_key = f"{_normalize_text(name)}::{_normalize_text(club)}"
    if cache_key in cache:
        return cache[cache_key]
    if _tm_offline():
        return None

    try:
        results = _search_players(name)
        time.sleep(delay)
        picked = _pick_search_result(name, club, results)
        if not picked:
            cache[cache_key] = None
            return None
        profile = _scrape_profile(picked["path"])
        if profile.get("club") and _club_match_score(club, profile["club"]) < 40:
            cache[cache_key] = None
            return None
        if not profile.get("market_value") and picked.get("market_value"):
            profile["market_value"] = picked["market_value"]
            profile["market_value_eur"] = picked.get("market_value_eur")
        cache[cache_key] = profile
        time.sleep(delay)
        return profile
    except Exception:
        cache[cache_key] = None
        return None


def resolve_club_squad(
    club: str,
    club_cache: dict[str, Any],
    season: int = DEFAULT_SEASON,
    delay: float = 0.9,
) -> list[dict[str, Any]]:
    """Fetch (and cache) a club's squad list, keyed by the club name we hold."""
    key = _normalize_text(club)
    cached = club_cache.get(key)
    if cached is not None:
        return cached.get("squad", [])
    if _tm_offline():
        return []

    try:
        directory = build_club_directory(club_cache, season=season, delay=delay)
        found = match_club_in_directory(club, directory)
        if not found:
            found = search_club(club)
            time.sleep(delay)
        if not found:
            club_cache[key] = {"id": None, "name": None, "squad": []}
            return []
        squad = fetch_club_squad(found["id"], season)
        time.sleep(delay)
        club_cache[key] = {"id": found["id"], "name": found["name"], "squad": squad}
        return squad
    except Exception:
        club_cache[key] = {"id": None, "name": None, "squad": []}
        return []


def fetch_player_via_squad(
    player: dict[str, Any],
    club_cache: dict[str, Any],
    season: int = DEFAULT_SEASON,
    delay: float = 0.9,
) -> dict[str, Any] | None:
    """Fallback lookup that searches inside the player's club squad."""
    if _tm_offline():
        return None
    squad = resolve_club_squad(player["club"], club_cache, season=season, delay=delay)
    match = match_player_in_squad(player, squad)
    if not match:
        return None
    try:
        profile = _scrape_profile(match["path"])
        time.sleep(delay)
        profile["matched_name"] = match["name"]
        profile["match_score"] = match["match_score"]
        return profile
    except Exception:
        return None


def enrich_players_with_transfermarkt(players: list[dict[str, Any]], delay: float = 0.9) -> list[dict[str, Any]]:
    cache = _load_cache()
    club_cache = load_club_cache()
    total = len(players)
    recovered = 0

    for index, player in enumerate(players, start=1):
        if player.get("transfermarkt"):
            continue

        tm = fetch_player_transfermarkt(player["name"], player["club"], cache, delay=delay)
        if not tm:
            tm = fetch_player_via_squad(player, club_cache, delay=delay)
            if tm:
                recovered += 1
                cache[f"{_normalize_text(player['name'])}::{_normalize_text(player['club'])}"] = tm

        player["transfermarkt"] = tm
        if index % 25 == 0:
            _save_cache(cache)
            save_club_cache(club_cache)
            print(f"    Transfermarkt: {index}/{total}")

    _save_cache(cache)
    save_club_cache(club_cache)
    if recovered:
        print(f"    Recuperados via elenco do clube: {recovered}")
    return players
