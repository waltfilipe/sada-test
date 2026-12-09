"""Posição do atleta em cada partida (SofaScore lineups + average-positions).

Titular: formação do time + ordem no XI (o SofaScore lista goleiro e depois cada
linha da defesa para o ataque, da direita para a esquerda). Reserva: herda a
função de quem saiu (substitutions do average-positions); sem esse vínculo, a do
titular do mesmo time com posição média mais próxima.

Coordenadas SofaScore: x = 0 (próprio gol) → 100 (gol adversário);
y = 0 (lado direito) → 100 (lado esquerdo).
"""

from __future__ import annotations

ROLE_LABELS: dict[str, str] = {
    "GK": "Goleiro",
    "RB": "Lateral-direito",
    "LB": "Lateral-esquerdo",
    "RWB": "Ala direito",
    "LWB": "Ala esquerdo",
    "CB_R": "Zagueiro pela direita",
    "CB_C": "Zagueiro central",
    "CB_L": "Zagueiro pela esquerda",
    "DM": "Volante",
    "CM": "Meio-campista",
    "RM": "Meia pela direita",
    "LM": "Meia pela esquerda",
    "AM": "Meia ofensivo",
    "RW": "Ponta-direita",
    "LW": "Ponta-esquerda",
    "ST": "Centroavante",
}


def _defense(n: int) -> list[str]:
    return {
        2: ["CB_R", "CB_L"],
        3: ["CB_R", "CB_C", "CB_L"],
        4: ["RB", "CB_R", "CB_L", "LB"],
        5: ["RWB", "CB_R", "CB_C", "CB_L", "LWB"],
    }.get(n, ["CB_C"] * n)


def _attack(n: int) -> list[str]:
    return {1: ["ST"], 2: ["ST", "ST"], 3: ["RW", "ST", "LW"]}.get(n, ["ST"] * n)


def _middle(n: int, depth: str, back3: bool) -> list[str]:
    """depth: 'only' (uma linha de meio), 'deep', 'mid', 'high'."""
    if n == 5:
        return ["RWB", "CM", "DM", "CM", "LWB"]
    if n == 4:
        if back3 and depth in ("only", "deep"):
            return ["RWB", "CM", "CM", "LWB"]
        return ["RM", "CM", "CM", "LM"]
    if depth == "high":
        return {1: ["AM"], 2: ["AM", "AM"], 3: ["RW", "AM", "LW"]}.get(n, ["AM"] * n)
    if depth == "mid":
        return {1: ["CM"], 2: ["CM", "CM"], 3: ["CM", "CM", "CM"]}.get(n, ["CM"] * n)
    # deep / only
    return {1: ["DM"], 2: ["DM", "DM"], 3: ["CM", "DM", "CM"]}.get(n, ["CM"] * n)


def formation_roles(formation: str | None) -> list[str] | None:
    """'4-2-3-1' → funções dos 10 de linha, na ordem do XI do SofaScore."""
    try:
        lines = [int(part) for part in str(formation or "").split("-") if part]
    except ValueError:
        return None
    if len(lines) < 2 or sum(lines) != 10:
        return None
    back3 = lines[0] == 3
    roles: list[str] = _defense(lines[0])
    middles = lines[1:-1]
    for i, n in enumerate(middles):
        if len(middles) == 1:
            depth = "only"
        elif i == 0:
            depth = "deep"
        elif i == len(middles) - 1:
            depth = "high"
        else:
            depth = "mid"
        roles += _middle(n, depth, back3)
    roles += _attack(lines[-1])
    return roles


def team_roles(team: dict) -> dict[int, str]:
    """ss player id → função no jogo, para um lado (home/away) de partidas.jsonl."""
    out: dict[int, str] = {}
    slots = formation_roles(team.get("formation"))
    starters = []
    for p in team.get("players") or []:
        s = p.get("s")
        if s is None:
            continue
        if s == 0 or p.get("p") == "G":
            role = "GK"
        elif slots and 1 <= s <= 10:
            role = slots[s - 1]
        else:
            role = {"D": "CB_C", "M": "CM", "F": "ST"}.get(str(p.get("p")), "CM")
        out[int(p["id"])] = role
        if "x" in p and "y" in p:
            starters.append((float(p["x"]), float(p["y"]), role))
    # reserva herda a função de quem saiu (em cadeia: reserva de reserva)
    pending = [p for p in team.get("players") or [] if int(p["id"]) not in out and p.get("for")]
    for _ in range(3):
        for p in pending:
            pid, out_id = int(p["id"]), int(p["for"])
            if pid not in out and out_id in out:
                out[pid] = out[out_id]
    for p in team.get("players") or []:
        pid = int(p["id"])
        if pid in out:
            continue
        if p.get("p") == "G":
            out[pid] = "GK"
            continue
        if "x" in p and starters:
            x, y = float(p["x"]), float(p["y"])
            field = [s for s in starters if s[2] != "GK"] or starters
            out[pid] = min(field, key=lambda s: (s[0] - x) ** 2 + (s[1] - y) ** 2)[2]
        else:
            out[pid] = {"D": "CB_C", "M": "CM", "F": "ST"}.get(str(p.get("p")), "CM")
    return out


_SIDE_LABEL = {"R": "pela direita", "C": "central", "L": "pela esquerda"}


def slot_info(formation: str | None, slot: int | None) -> dict | None:
    """Vaga no esquema: função + lado quando a função se repete (2 volantes, 3 meias...).

    '4-2-3-1', 5 → {'code': 'DM', 'side': 'R', 'label': 'Volante pela direita'}.
    O SofaScore ordena cada linha da direita para a esquerda.
    """
    if slot is None:
        return None
    if slot == 0:
        return {"code": "GK", "side": None, "label": ROLE_LABELS["GK"]}
    roles = formation_roles(formation)
    if not roles or not 1 <= slot <= len(roles):
        return None
    code = roles[slot - 1]
    same = [i for i, r in enumerate(roles) if r == code]
    side = None
    if len(same) == 2:
        side = "R" if same.index(slot - 1) == 0 else "L"
    elif len(same) == 3:
        side = ("R", "C", "L")[same.index(slot - 1)]
    base = "Atacante" if code == "ST" and len(same) > 1 else ROLE_LABELS.get(code, code)
    label = f"{base} {_SIDE_LABEL[side]}" if side else base
    return {"code": code, "side": side, "label": label}


def team_slots(team: dict) -> dict[int, int]:
    """ss player id → vaga no XI (0 = goleiro, 1..10 na ordem do SofaScore).

    Reserva herda a vaga de quem saiu (em cadeia); sem esse vínculo fica sem vaga.
    """
    out: dict[int, int] = {}
    for p in team.get("players") or []:
        s = p.get("s")
        if s is not None:
            out[int(p["id"])] = int(s)
    pending = [p for p in team.get("players") or [] if int(p["id"]) not in out and p.get("for")]
    for _ in range(3):
        for p in pending:
            pid, out_id = int(p["id"]), int(p["for"])
            if pid not in out and out_id in out:
                out[pid] = out[out_id]
    return out
