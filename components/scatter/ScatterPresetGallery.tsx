"use client";

import type { ScatterPreset } from "@/lib/scatterPresets";

type Props = {
  presets: ScatterPreset[];
  activeId: string | null;
  profiles: string[];
  profile: string | null;
  onProfile: (profile: string | null) => void;
  onPick: (preset: ScatterPreset) => void;
};

/** Barra auxiliar compacta: sugestões de gráfico + filtro de perfil. A pergunta aparece no hover. */
export function ScatterPresetGallery({ presets, activeId, profiles, profile, onProfile, onPick }: Props) {
  return (
    <section className="sc-suggest" aria-label="Sugestões de gráfico">
      <span className="sc-suggest-label">
        <i className="fa-regular fa-lightbulb" aria-hidden="true" /> Sugestões
      </span>

      <div className="sc-suggest-chips">
        {presets.map((preset) => {
          const fits = Boolean(profile && preset.profiles?.includes(profile));
          const active = activeId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`sc-suggest-chip${active ? " is-active" : ""}${fits ? " is-fit" : ""}`}
              aria-pressed={active}
              onClick={() => onPick(preset)}
              title={preset.question}
            >
              <i className={`fa-solid ${preset.icon}`} aria-hidden="true" />
              {preset.title}
              {fits ? <span className="sc-suggest-fit" aria-label={`Recomendado para ${profile}`} /> : null}
            </button>
          );
        })}
      </div>

      {profiles.length > 1 ? (
        <label className="sc-suggest-profile">
          <span>Perfil</span>
          <select value={profile ?? ""} onChange={(event) => onProfile(event.target.value || null)}>
            <option value="">Todos</option>
            {profiles.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </section>
  );
}
