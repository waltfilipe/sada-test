"use client";

import { useRef } from "react";
import type { ScatterPreset } from "@/lib/scatterPresets";

type Props = {
  presets: ScatterPreset[];
  activeId: string | null;
  profiles: string[];
  profile: string | null;
  onProfile: (profile: string | null) => void;
  onPick: (preset: ScatterPreset) => void;
  xLabelOf: (key: string) => string;
  yLabelOf: (key: string) => string;
  collapsed: boolean;
  onToggle: () => void;
};

function short(label: string): string {
  return label.split("/")[0]?.trim() || label;
}

export function ScatterPresetGallery({
  presets,
  activeId,
  profiles,
  profile,
  onProfile,
  onPick,
  xLabelOf,
  yLabelOf,
  collapsed,
  onToggle,
}: Props) {
  const railRef = useRef<HTMLDivElement>(null);
  const scrollBy = (dir: 1 | -1) => railRef.current?.scrollBy({ left: dir * 340, behavior: "smooth" });

  return (
    <section className={`sc-presets${collapsed ? " is-collapsed" : ""}`} aria-label="Gráficos prontos">
      <header className="sc-presets-head">
        <div className="sc-presets-title">
          <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" />
          <div>
            <h2>Gráficos prontos</h2>
            <p>Escolha uma pergunta de scout e o gráfico já vem montado.</p>
          </div>
        </div>

        {profiles.length > 1 ? (
          <div className="sc-profile-chips" role="group" aria-label="Filtrar por perfil">
            <span className="sc-profile-label">Perfil</span>
            <button
              type="button"
              className={`sc-profile-chip${profile == null ? " is-on" : ""}`}
              aria-pressed={profile == null}
              onClick={() => onProfile(null)}
            >
              Todos
            </button>
            {profiles.map((item) => (
              <button
                key={item}
                type="button"
                className={`sc-profile-chip${profile === item ? " is-on" : ""}`}
                aria-pressed={profile === item}
                onClick={() => onProfile(profile === item ? null : item)}
              >
                {item}
              </button>
            ))}
          </div>
        ) : null}

        <button
          type="button"
          className="sc-presets-toggle"
          onClick={onToggle}
          aria-expanded={!collapsed}
          title={collapsed ? "Mostrar gráficos prontos" : "Recolher gráficos prontos"}
        >
          <i className={`fa-solid fa-chevron-${collapsed ? "down" : "up"}`} aria-hidden="true" />
        </button>
      </header>

      {!collapsed ? (
        <div className="sc-presets-body">
          <button type="button" className="sc-presets-nav" onClick={() => scrollBy(-1)} aria-label="Gráficos anteriores">
            <i className="fa-solid fa-chevron-left" aria-hidden="true" />
          </button>
          <div className="sc-presets-rail" ref={railRef}>
            {presets.map((preset) => {
              const fits = Boolean(profile && preset.profiles?.includes(profile));
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`sc-preset${activeId === preset.id ? " is-active" : ""}${fits ? " is-fit" : ""}`}
                  aria-pressed={activeId === preset.id}
                  onClick={() => onPick(preset)}
                >
                  <span className="sc-preset-icon">
                    <i className={`fa-solid ${preset.icon}`} aria-hidden="true" />
                  </span>
                  <span className="sc-preset-text">
                    <strong>
                      {preset.title}
                      {fits ? <em className="sc-preset-badge">p/ {profile}</em> : null}
                    </strong>
                    <span className="sc-preset-q">{preset.question}</span>
                    <span className="sc-preset-axes">
                      <b>X</b> {short(xLabelOf(preset.x))} <b>Y</b> {short(yLabelOf(preset.y))}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <button type="button" className="sc-presets-nav" onClick={() => scrollBy(1)} aria-label="Próximos gráficos">
            <i className="fa-solid fa-chevron-right" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </section>
  );
}
