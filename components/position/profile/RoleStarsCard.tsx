"use client";

import { Tooltip } from "@/components/ui/Tooltip";
import { roleDesc, sortedRoles, type RoleStar } from "@/lib/roles";
import type { PlayerProfile } from "@/lib/types";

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
                      <p className="role-stars-tip-pct">
                        Encaixe melhor que {Math.round(role.pct)}% da posição{leagueName ? ` na ${leagueName}` : ""}.
                      </p>
                    </div>
                  }
                >
                  <div className={`role-stars-row${index === 0 ? " is-best" : ""}`}>
                    <span className="role-stars-name">
                      <b>{role.r}</b>
                      {index === 0 ? <em>Melhor encaixe</em> : null}
                    </span>
                    <RoleStars value={role.st} />
                  </div>
                </Tooltip>
              </li>
            ))}
          </ul>
          <p className="role-stars-foot">
            Comparado com a posição na liga, todas as temporadas. Passe o mouse para ver o que cada função pede.
          </p>
        </>
      ) : (
        <p className="role-stars-empty">Minutagem insuficiente para avaliar as funções.</p>
      )}
    </div>
  );
}
