"""
Atualiza valor de mercado, contrato, clube e empréstimo do Transfermarkt em todas as linhas
da temporada corrente (raiz de cada liga: players.json, family-*.json e profiles/), sem rebuild.

Lê a API interna do Transfermarkt (tmapi, a mesma do engine/transfermarkt.py) em lotes de 100
atletas por chamada — alguns milhares de atletas custam poucas dezenas de requisições. Só o
empréstimo pede uma chamada por atleta, e só quando o clube mudou desde a última leitura.

Campos atualizados no bloco `transfermarkt`: market_value, market_value_eur, contract_until,
contract_remaining, club, on_loan_from. O resto (id, foto, url, pé, altura, casamento) fica.
Temporadas arquivadas (`seasons/`) não mudam: o valor delas é o da época.
O `data/transfermarkt-cache.json` recebe os mesmos valores, para um rebuild não voltar atrás.

Uso:
  python scripts/refresh_tm_values.py --dry-run     # conta o que mudaria, não grava
  python scripts/refresh_tm_values.py               # grava
  python scripts/refresh_tm_values.py --limit 200   # teste com os primeiros 200 ids

Se a API bloquear (WAF) ou mudar o formato, o script para sem gravar nada (saída 2).
Agendado em .github/workflows/refresh-transfermarkt.yml (semanal).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from engine.transfermarkt import (  # noqa: E402
    _api_batch,
    _club_name,
    _club_names,
    _contract_remaining,
    _current_assignment,
    _loan_parent,
    _mv_eur,
)

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
CACHE = DATA / "transfermarkt-cache.json"
BATCH = 100
DELAY = 1.0
FIELDS = ("market_value", "market_value_eur", "contract_until", "contract_remaining", "club", "on_loan_from")


def row_files() -> list[Path]:
    """Arquivos de linhas da temporada corrente (nunca dentro de seasons/)."""
    out: list[Path] = []
    for base in [DATA, *sorted(p for p in DATA.iterdir() if p.is_dir())]:
        if base != DATA and not (base / "players.json").exists() and not list(base.glob("family-*.json")):
            continue
        for name in ["players.json", *sorted(p.name for p in base.glob("family-*.json"))]:
            if (base / name).exists():
                out.append(base / name)
        if (base / "profiles").is_dir():
            out.extend(sorted((base / "profiles").glob("*.json")))
    return out


def rows_of(payload) -> list[dict]:
    if isinstance(payload, dict) and isinstance(payload.get("players"), list):
        return [r for r in payload["players"] if isinstance(r, dict)]
    if isinstance(payload, dict) and "transfermarkt" in payload:
        return [payload]
    return []


def tm_id(block) -> str | None:
    if not isinstance(block, dict):
        return None
    value = str(block.get("id") or "").strip()
    return value if value.isdigit() else None


def value_label(eur: int | None) -> str | None:
    """Mesmo formato das linhas: "€ 1.50 mi" / "€ 300 mil"."""
    if not eur:
        return None
    if eur >= 1_000_000:
        return f"€ {eur / 1_000_000:.2f} mi"
    return f"€ {round(eur / 1000)} mil"


def dump_like(path: Path, data, original: str) -> None:
    indent = 2 if original[:2] in ("{\n", "[\n") else None
    path.write_text(json.dumps(data, ensure_ascii=False, indent=indent), encoding="utf-8")


def fetch_fresh(ids: list[str], old_club: dict[str, str | None]) -> dict[str, dict]:
    """Valores atuais por tm_id. Erro de API = exceção (nada é gravado)."""
    records: dict[str, dict] = {}
    for start in range(0, len(ids), BATCH):
        records.update(_api_batch("/players", ids[start : start + BATCH]))
        time.sleep(DELAY)
        done = min(start + BATCH, len(ids))
        if done % 1000 == 0 or done == len(ids):
            print(f"  {done}/{len(ids)} atletas lidos", flush=True)
    club_ids = {
        str((_current_assignment(r) or {}).get("clubId") or "")
        for r in records.values()
    } - {""}
    for start in range(0, len(club_ids), BATCH):
        _club_names(sorted(club_ids)[start : start + BATCH])
        time.sleep(DELAY)

    fresh: dict[str, dict] = {}
    loans = 0
    for pid, record in records.items():
        club_id = str((_current_assignment(record) or {}).get("clubId") or "") or None
        club = _club_name(club_id)
        until = (record.get("attributes") or {}).get("contractUntil") or None
        eur = _mv_eur((record.get("marketValueDetails") or {}).get("current"))
        entry = {
            "market_value": value_label(eur),
            "market_value_eur": eur,
            "contract_until": until,
            "contract_remaining": _contract_remaining(until),
            "club": club,
        }
        # empréstimo: uma chamada por atleta, só quando o clube mudou
        if club != old_club.get(pid):
            entry["on_loan_from"] = _loan_parent(record.get("id"), club_id)
            loans += 1
            time.sleep(DELAY)
        fresh[pid] = entry
    print(f"  {len(fresh)} registros · {loans} trocas de clube (empréstimo relido)", flush=True)
    return fresh


def apply(block: dict, entry: dict) -> bool:
    changed = False
    for key in FIELDS:
        if key not in entry:
            continue
        # a API devolve 0/None quando não há avaliação: não apaga um valor que já existia
        if key in ("market_value", "market_value_eur") and entry["market_value_eur"] is None and block.get(key):
            continue
        if block.get(key) != entry[key]:
            block[key] = entry[key]
            changed = True
    return changed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--show", type=int, default=0, help="mostra N mudanças (antes → depois)")
    args = parser.parse_args()

    files = row_files()
    loaded: list[tuple[Path, str, object]] = []
    old_club: dict[str, str | None] = {}
    for path in files:
        text = path.read_text(encoding="utf-8")
        payload = json.loads(text)
        for row in rows_of(payload):
            pid = tm_id(row.get("transfermarkt"))
            if pid:
                old_club.setdefault(pid, row["transfermarkt"].get("club"))
        loaded.append((path, text, payload))
    ids = sorted(old_club)
    if args.limit:
        ids = ids[: args.limit]
    print(f"{len(files)} arquivos · {len(old_club)} atletas com tm_id · lendo {len(ids)}", flush=True)

    try:
        fresh = fetch_fresh(ids, old_club)
    except Exception as error:  # bloqueio do WAF, formato novo, rede
        print(f"ERRO na API do Transfermarkt: {error} — nada foi gravado", file=sys.stderr)
        return 2
    if ids and len(fresh) < 0.5 * len(ids):
        print(f"ERRO: só {len(fresh)} de {len(ids)} registros voltaram — nada foi gravado", file=sys.stderr)
        return 2

    changed_ids: set[str] = set()
    changed_files = 0
    for path, text, payload in loaded:
        touched = False
        for row in rows_of(payload):
            pid = tm_id(row.get("transfermarkt"))
            before = dict(row["transfermarkt"]) if args.show and pid in fresh and pid not in changed_ids else None
            if pid in fresh and apply(row["transfermarkt"], fresh[pid]):
                touched = True
                if before is not None and args.show > 0:
                    args.show -= 1
                    diff = {k: (before.get(k), row["transfermarkt"].get(k)) for k in FIELDS if before.get(k) != row["transfermarkt"].get(k)}
                    print(f"  {row.get('name')} ({pid}): {diff}")
                changed_ids.add(pid)
        if touched:
            changed_files += 1
            if not args.dry_run:
                dump_like(path, payload, text)

    cache_changed = 0
    if CACHE.exists():
        text = CACHE.read_text(encoding="utf-8")
        cache = json.loads(text)
        for block in cache.values():
            pid = tm_id(block)
            if pid in fresh and apply(block, fresh[pid]):
                cache_changed += 1
        if cache_changed and not args.dry_run:
            dump_like(CACHE, cache, text)

    verb = "mudariam" if args.dry_run else "atualizados"
    print(f"{len(changed_ids)} atletas {verb} · {changed_files} arquivos · {cache_changed} entradas do cache")
    return 0


if __name__ == "__main__":
    sys.exit(main())
