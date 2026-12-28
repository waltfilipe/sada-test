#!/usr/bin/env python3
"""Renomeia o card "Eficiência Defensiva" para "Saldo Defensivo" nos dados já publicados.

- rótulo do card: "Eficiência Defensiva" -> "Saldo Defensivo";
- sub do índice: "Índice de Eficiência" -> "Índice do Saldo";
- tira "Ações sem Bola/90" do card (o volume já está nos cards de ações defensivas)
  e refaz o `pair_badge` como [erros, índice];
- qualquer outra ocorrência dos nomes antigos (chaves do modelo de projeção em
  `data/cross-season/models.json`, por exemplo) vira o nome novo.

Mantém o estilo de cada JSON. Idempotente.
Uso: python scripts/apply_saldo_defensivo.py [--data <pasta>] [--dry-run]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OLD_LABEL, NEW_LABEL = "Eficiência Defensiva", "Saldo Defensivo"
OLD_INDEX, NEW_INDEX = "Índice de Eficiência", "Índice do Saldo"
SEM_BOLA = "Ações sem Bola/90"


def _write_like(path: Path, payload, original: str) -> None:
    probe = original.lstrip("\ufeff")
    if probe[:2] in ("{\n", "[\n") or probe[:3] in ("{\r\n", "[\r\n"):
        second = probe.split("\n", 2)[1] if "\n" in probe else ""
        indent = len(second) - len(second.lstrip(" ")) or 2
        text = json.dumps(payload, ensure_ascii=False, indent=indent)
    else:
        text = json.dumps(payload, ensure_ascii=False, separators=(", ", ": ") if '": ' in probe[:400] else (",", ":"))
    if original.endswith("\n"):
        text += "\n"
    path.write_bytes(text.encode("utf-8"))


def _rename(text: str) -> str:
    return text.replace(OLD_LABEL, NEW_LABEL).replace(OLD_INDEX, NEW_INDEX)


def _fix_group(item: dict) -> None:
    subs = [s for s in item.get("sub_metrics") or [] if isinstance(s, dict) and s.get("label") != SEM_BOLA]
    item["sub_metrics"] = subs
    err = next((s for s in subs if s.get("label") == "Erros Totais"), None)
    idx = next((s for s in subs if s.get("label") == NEW_INDEX), None)
    if item.get("pair_badge") is not None:
        badge = []
        if err is not None and err.get("percentile") is not None:
            badge.append(err["percentile"])
        if idx is not None and idx.get("percentile") is not None:
            badge.append(idx["percentile"])
        item["pair_badge"] = badge


def _walk(node):
    if isinstance(node, dict):
        out = {_rename(k): _walk(v) for k, v in node.items()}
        if out.get("kind") == "def_efficiency_group" or out.get("label") == NEW_LABEL and "sub_metrics" in out:
            _fix_group(out)
        return out
    if isinstance(node, list):
        return [_walk(v) for v in node]
    if isinstance(node, str):
        return _rename(node)
    return node


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(ROOT / "data"))
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    changed = 0
    for path in Path(args.data).rglob("*.json"):
        if "raw" in path.parts:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        if OLD_LABEL not in text and OLD_INDEX not in text and SEM_BOLA not in text:
            continue
        doc = json.loads(text)
        new = _walk(doc)
        if new == doc:
            continue
        changed += 1
        if not args.dry_run:
            _write_like(path, new, text)
    print(f"{'(dry-run) ' if args.dry_run else ''}{changed} arquivos atualizados")


if __name__ == "__main__":
    main()
