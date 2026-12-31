"use client";

import { useMemo } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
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
  return out;
}

const UP_SHOWN = 2;
const DOWN_SHOWN = 1;

function TraitChip({ trait, kind, pct }: { trait: RoleTrait; kind: "up" | "down"; pct: number | undefined }) {
  // Encaixe do atleta naquele item para a função: muito do que ela valoriza, pouco do que penaliza.
  const fit = pct == null ? null : kind === "up" ? pct : 100 - pct;
  const tone = fit == null ? "t-na" : fit >= 65 ? "t-good" : fit >= 35 ? "t-mid" : "t-low";
  return (
    <span
      className={`role-trait is-${kind} ${tone}`}
      title={
        pct == null
          ? trait[1]
          : `${kind === "up" ? "Valoriza" : "Penaliza"} ${trait[1].toLowerCase()} · atleta no percentil ${Math.round(pct)}`
      }
    >
      <span>{trait[1]}</span>
      {pct != null ? <b className="tabular">{Math.round(pct)}</b> : null}
    </span>
  );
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

/** Card "Funções": encaixe do atleta em cada função da posição (1–5 estrelas). */
export function RoleStarsCard({ player, leagueName }: { player: PlayerProfile; leagueName?: string }) {
  const roles = sortedRoles(player.role_fit);
  const pcts = useMemo(() => percentileMap(player), [player]);
  return (
    <div className="player-card role-stars-card">
      <div className="profile-card-head">
        <span className="section-label">Funções</span>
        <span className="profile-card-head-hint">Encaixe por função</span>
      </div>
      {roles.length ? (
        <>
          <ul className="role-stars-list">
            {roles.map((role, index) => (
              <li key={role.r}>
                <Tooltip
                  block
                  content={
                    <div className="role-stars-tip">
                      <strong>{role.r}</strong>
                      <p>{roleDesc(role.r)}</p>
                      {ROLE_TRAITS[role.r] ? (
                        <p className="role-stars-tip-traits">
                          <span className="is-up">Valoriza: {ROLE_TRAITS[role.r]!.up.map((t) => t[1].toLowerCase()).join(", ")}.</span>
                          {ROLE_TRAITS[role.r]!.down.length ? (
                            <span className="is-down"> Penaliza: {ROLE_TRAITS[role.r]!.down.map((t) => t[1].toLowerCase()).join(", ")}.</span>
                          ) : null}
                        </p>
                      ) : null}
                      <p className="role-stars-tip-pct">
                        Encaixe melhor que {Math.round(role.pct)}% da posição{leagueName ? ` na ${leagueName}` : ""}.
                      </p>
                    </div>
                  }
                >
                  <div className={`role-stars-row${index === 0 ? " is-best" : ""}`} aria-label={index === 0 ? "Melhor encaixe" : undefined}>
                    <div className="role-stars-head">
                      <span className="role-stars-name">
                        <b>{role.r}</b>
                        
                      </span>
                      <RoleStars value={role.st} />
                    </div>
                    {ROLE_TRAITS[role.r] ? (
                      <div className="role-traits">
                        {ROLE_TRAITS[role.r]!.up.slice(0, UP_SHOWN).map((trait) => (
                          <TraitChip key={trait[0]} trait={trait} kind="up" pct={pcts.get(trait[0])} />
                        ))}
                        {ROLE_TRAITS[role.r]!.down.slice(0, DOWN_SHOWN).map((trait) => (
                          <TraitChip key={trait[0]} trait={trait} kind="down" pct={pcts.get(trait[0])} />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </Tooltip>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="role-stars-empty">Minutagem insuficiente para avaliar as funções.</p>
      )}
    </div>
  );
}
