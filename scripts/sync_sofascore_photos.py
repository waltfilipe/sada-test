#!/usr/bin/env python3
"""Baixa a foto SofaScore de todo id carimbado nas linhas do site.

Fonte: CDN público https://img.sofascore.com/api/v1/player/{id}/image
(sem login). Saída: `photos/{id}.{webp|jpg|png}` (servido em /photos/...)
+ `photos/manifest.json` (photo_status, md5). Retomável: ids já baixados
são pulados (use --refresh para baixar de novo).

Silhueta genérica: o CDN devolve a mesma imagem para quem não tem foto.
Ela é detectada por hash repetido (mesmo md5 em >= PLACEHOLDER_MIN ids) e
marcada `photo_status: "placeholder"` — o arquivo é removido e o id fica
sem foto. A ligação foto → atleta é feita por `build_people.py` (âncoras
SofaScore da pessoa) e `apply_athlete_ids.py` (cartão canônico).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PHOTOS = ROOT / "photos"
MANIFEST = PHOTOS / "manifest.json"
IMAGE_URL = "https://img.sofascore.com/api/v1/player/{sid}/image"
HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"),
    "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    "Referer": "https://www.sofascore.com/",
}
EXT = {"image/webp": "webp", "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png"}
PLACEHOLDER_MIN = 5


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def stamped_ids() -> dict[str, str]:
    """id SofaScore -> nome, de todas as linhas (players.json) do site."""
    ids: dict[str, str] = {}
    for league_dir in sorted(DATA.iterdir()):
        if not (league_dir / "meta.json").exists():
            continue
        dirs = [league_dir]
        if (league_dir / "seasons").is_dir():
            dirs += sorted(p for p in (league_dir / "seasons").iterdir() if p.is_dir())
        for d in dirs:
            for row in load_json(d / "players.json", {}).get("players", []):
                sid = str(row.get("sofascore_id") or "")
                if sid.isdigit():
                    ids.setdefault(sid, row.get("name") or "")
    return ids


def existing_file(sid: str) -> Path | None:
    for ext in ("webp", "jpg", "png", "jpeg"):
        p = PHOTOS / f"{sid}.{ext}"
        if p.exists():
            return p
    return None


def fetch(session: requests.Session, sid: str) -> tuple[str, dict, bytes | None]:
    for attempt in range(3):
        try:
            r = session.get(IMAGE_URL.format(sid=sid), headers=HEADERS, timeout=20)
        except requests.RequestException as exc:
            err = str(exc)
            time.sleep(1.5 * (attempt + 1))
            continue
        if r.status_code == 200 and r.content:
            ctype = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
            ext = EXT.get(ctype)
            if not ext:
                return sid, {"photo_status": f"bad-type:{ctype}"}, None
            return sid, {"photo_status": "ok", "ext": ext,
                         "md5": hashlib.md5(r.content).hexdigest()}, r.content
        if r.status_code == 404:
            return sid, {"photo_status": "missing"}, None
        err = f"http {r.status_code}"
        time.sleep(2 * (attempt + 1))
    return sid, {"photo_status": f"error:{err}"}, None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--refresh", action="store_true", help="baixa de novo ids já presentes")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    PHOTOS.mkdir(exist_ok=True)
    manifest: dict = load_json(MANIFEST, {})
    ids = stamped_ids()
    todo = []
    for sid in sorted(ids):
        rec = manifest.get(sid) or {}
        if args.refresh:
            todo.append(sid)
        elif rec.get("photo_status") in ("placeholder", "missing"):
            continue
        elif existing_file(sid):
            if "md5" not in rec:  # arquivo antigo: completa o hash para o teste de silhueta
                f = existing_file(sid)
                manifest.setdefault(sid, {}).update(
                    {"md5": hashlib.md5(f.read_bytes()).hexdigest(), "file": f.name,
                     "photo_status": rec.get("photo_status") or "ok"})
        else:
            todo.append(sid)
    if args.limit:
        todo = todo[: args.limit]
    print(f"ids SofaScore nas linhas: {len(ids)} | a baixar: {len(todo)}", flush=True)

    done = 0
    with requests.Session() as session, ThreadPoolExecutor(args.workers) as pool:
        futures = [pool.submit(fetch, session, sid) for sid in todo]
        for fut in as_completed(futures):
            sid, info, content = fut.result()
            rec = manifest.setdefault(sid, {})
            rec.setdefault("name", ids.get(sid, ""))
            rec["photo_url"] = IMAGE_URL.format(sid=sid)
            if content is not None:
                old = existing_file(sid)
                if old and old.suffix[1:] != info["ext"]:
                    old.unlink()
                path = PHOTOS / f"{sid}.{info['ext']}"
                path.write_bytes(content)
                rec["file"] = path.name
                rec["md5"] = info["md5"]
            rec["photo_status"] = info["photo_status"]
            done += 1
            if done % 250 == 0:
                print(f"  {done}/{len(todo)}", flush=True)
                MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    # silhueta genérica: mesmo arquivo servido para muitos ids
    hashes = Counter(r.get("md5") for r in manifest.values() if r.get("md5"))
    generic = {h for h, n in hashes.items() if n >= PLACEHOLDER_MIN}
    removed = 0
    for sid, rec in manifest.items():
        if rec.get("md5") in generic:
            f = existing_file(sid)
            if f:
                f.unlink()
            rec.pop("file", None)
            rec["photo_status"] = "placeholder"
            removed += 1
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    status = Counter(r.get("photo_status") for sid, r in manifest.items() if sid in ids)
    print(f"silhuetas genéricas: {len(generic)} hash(es), {removed} ids sem foto real")
    print(f"status (ids do site): {dict(status)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
