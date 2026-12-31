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

export function RoleStars({ value, size = "md" }: { value: RoleStar; size?: "sm" | "md" }) {
  return (
    <span className={`role-stars is-${size}`} role="img" aria-label={`${value} de 5 estrelas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} className={`fa-solid fa-star${n <= value ? " is-on" : ""}`} aria-hidden="true" />
      ))}
    </span>
  );
}

/** Mini card genérico: o que a função valoriza (+) ou penaliza (−), igual para todos os atletas. */
function TraitChip({ trait, kind }: { trait: RoleTrait; kind: "up" | "down" }) {
  return (
    <span className={`role-trait is-${kind}`}>
      <span>{trait[1]}</span>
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
      <header className="role-read-head">
        <span>
          {best ? <em>Melhor encaixe</em> : null}
          <strong>{role.r}</strong>
        </span>
        <RoleStars value={role.st} size="sm" />
      </header>
      <p className="role-read-verdict">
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
                  content={<RoleReadTip role={role} pcts={pcts} leagueName={leagueName} best={index === 0} />}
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
                          <TraitChip key={trait[0]} trait={trait} kind="up" />
                        ))}
                        {ROLE_TRAITS[role.r]!.down.slice(0, DOWN_SHOWN).map((trait) => (
                          <TraitChip key={trait[0]} trait={trait} kind="down" />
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
