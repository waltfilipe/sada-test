"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ROLE_TRAITS, roleDesc, sortedRoles, type RoleStar, type RoleTrait } from "@/lib/roles";
import type { PlayerProfile } from "@/lib/types";

/** Percentis da ficha por rótulo (+ " (ef)" = eficiência), como o build_role_fit.py lê. */
function percentileMap(player: PlayerProfile): Map<string, number> {
  const out = new Map<string, number>();
  for (const [section, items] of Object.entries(player.aspects ?? {})) {
    for (const item of (items ?? []) as { label?: string; percentile?: number | null; efficiency_pct?: number | null; sub_metrics?: { label?: string; percentile?: number | null }[] }[]) {
      if (!item?.label || section === "perfil_construcao") continue;
      if (item.percentile != null) out.set(item.label, item.percentile);
      if (item.efficiency_pct != null) out.set(`${item.label} (ef)`, item.efficiency_pct);
      for (const sub of item.sub_metrics ?? []) {
        if (sub.label && sub.percentile != null && !out.has(sub.label)) out.set(sub.label, sub.percentile);
      }
    }
  }
  // abertura/altura saem da posição média por jogo: o build_role_fit.py grava no bloco
  for (const [label, pct] of Object.entries(player.role_fit?.pos ?? {})) {
    if (typeof pct === "number") out.set(label, pct);
  }
  return out;
}

export function RoleStars({ value, size = "md" }: { value: RoleStar; size?: "sm" | "md" }) {
  return (
    <span className={`role-stars is-${size}`} role="img" aria-label={`${value} de 5 estrelas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} className={`fa-solid fa-star${n <= value ? " is-on" : ""}`} aria-hidden="true" />
      ))}
    </span>
  );
}

/** Linha do tooltip: o atleta naquele item, lido pela função (pouco do que ela penaliza = bom). */
function TraitRead({ trait, kind, pct }: { trait: RoleTrait; kind: "up" | "down"; pct: number | undefined }) {
  const fit = pct == null ? null : kind === "up" ? pct : 100 - pct;
  const tone = fit == null ? "t-na" : fit >= 65 ? "t-good" : fit >= 35 ? "t-mid" : "t-low";
  return (
    <li className={`role-read-row ${tone}`}>
      <span className="role-read-label">{trait[1]}</span>
      <span className="role-read-bar" aria-hidden="true">
        {pct != null ? <span style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} /> : null}
        <i />
      </span>
      <b className="tabular">{pct != null ? Math.round(pct) : "—"}</b>
    </li>
  );
}

function roleVerdict(stars: number): string {
  if (stars >= 5) return "Encaixe de elite";
  if (stars >= 4) return "Encaixa muito bem";
  if (stars >= 3) return "Encaixe razoável";
  if (stars >= 2) return "Encaixe limitado";
  return "Pouco encaixe";
}

function RoleReadTip({
  role,
  pcts,
  leagueName,
  best,
}: {
  role: { r: string; st: RoleStar; pct: number };
  pcts: Map<string, number>;
  leagueName?: string;
  best: boolean;
}) {
  const traits = ROLE_TRAITS[role.r];
  const scored = traits
    ? [
        ...traits.up.map((t) => ({ t, fit: pcts.get(t[0]) })),
        ...traits.down.map((t) => ({ t, fit: pcts.has(t[0]) ? 100 - pcts.get(t[0])! : undefined })),
      ].filter((x): x is { t: RoleTrait; fit: number } => x.fit != null)
    : [];
  const strong = [...scored].sort((a, b) => b.fit - a.fit)[0];
  const weak = [...scored].sort((a, b) => a.fit - b.fit)[0];
  return (
    <div className="role-read">
      <p className="role-read-verdict">
        {best ? <em>Melhor encaixe</em> : null}
        <b>{roleVerdict(role.st)}</b> · melhor que {Math.min(99, Math.round(role.pct))}% da posição
        {leagueName ? ` na ${leagueName}` : ""}
      </p>
      <p className="role-read-desc">{roleDesc(role.r)}</p>
      {traits ? (
        <div className="role-read-cols">
          <div>
            <span className="role-read-title is-up">Valoriza</span>
            <ul>
              {traits.up.map((t) => (
                <TraitRead key={t[0]} trait={t} kind="up" pct={pcts.get(t[0])} />
              ))}
            </ul>
          </div>
          {traits.down.length ? (
            <div>
              <span className="role-read-title is-down">Penaliza · quanto menos, melhor</span>
              <ul>
                {traits.down.map((t) => (
                  <TraitRead key={t[0]} trait={t} kind="down" pct={pcts.get(t[0])} />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
      {strong && weak && strong !== weak ? (
        <p className="role-read-foot">
          <span className="is-up">
            <i className="fa-solid fa-arrow-up" aria-hidden="true" /> Ponto forte: {strong.t[1]}
          </span>
          <span className="is-down">
            <i className="fa-solid fa-arrow-down" aria-hidden="true" /> Pesa contra: {weak.t[1]}
          </span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Card que abre logo abaixo da linha da função ao passar o mouse (portal, para não ser
 * cortado pelo card nem empurrar as outras linhas). Sobe só se não couber embaixo.
 */
function RoleRow({
  role,
  best,
  pcts,
  leagueName,
}: {
  role: { r: string; st: RoleStar; pct: number };
  best: boolean;
  pcts: Map<string, number>;
  leagueName?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);

  const place = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const height = dropRef.current?.offsetHeight ?? 220;
    const width = Math.max(rect.width, 300);
    const left = Math.min(window.innerWidth - 10 - width, Math.max(10, rect.left));
    const up = rect.bottom + 6 + height > window.innerHeight - 8 && rect.top - 6 - height > 8;
    setPos({ left, width, up, top: up ? rect.top - 6 - height : rect.bottom + 6 });
  }, []);

  useEffect(() => {
    if (!open) return;
    place();
    const drop = dropRef.current;
    const observer = drop ? new ResizeObserver(place) : null;
    if (drop) observer?.observe(drop);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  return (
    <li>
      <div
        ref={rowRef}
        className={`role-stars-row${best ? " is-best" : ""}${open ? " is-open" : ""}`}
        tabIndex={0}
        aria-label={best ? "Melhor encaixe" : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        <div className="role-stars-head">
          <span className="role-stars-name">
            <b>{role.r}</b>
          </span>
          <RoleStars value={role.st} />
        </div>
      </div>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={dropRef}
              className={`role-drop${pos?.up ? " is-up" : ""}`}
              role="tooltip"
              style={pos ? { left: pos.left, top: pos.top, width: pos.width } : { visibility: "hidden", left: 0, top: 0 }}
            >
              <RoleReadTip role={role} pcts={pcts} leagueName={leagueName} best={best} />
            </div>,
            document.body,
          )
        : null}
    </li>
  );
}

/** Card "Funções": encaixe do atleta em cada função da posição (1–5 estrelas). */
export function RoleStarsCard({ player, leagueName }: { player: PlayerProfile; leagueName?: string }) {
  const roles = sortedRoles(player.role_fit);
  const pcts = useMemo(() => percentileMap(player), [player]);
  return (
    <div className="player-card role-stars-card">
      <div className="profile-card-head">
        <span className="section-label">Funções</span>
        <span className="profile-card-head-hint">Passe o mouse para ver a leitura</span>
      </div>
      {roles.length ? (
        <ul className="role-stars-list">
          {roles.map((role, index) => (
            <RoleRow key={role.r} role={role} best={index === 0} pcts={pcts} leagueName={leagueName} />
          ))}
        </ul>
      ) : (
        <p className="role-stars-empty">Minutagem insuficiente para avaliar as funções.</p>
      )}
    </div>
  );
}
