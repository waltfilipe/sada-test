"use client";

import { useEffect, useRef, useState } from "react";
import type { ScatterPreset } from "@/lib/scatterPresets";

type Props = {
  presets: ScatterPreset[];
  activeId: string | null;
  profile: string | null;
  onPick: (preset: ScatterPreset) => void;
};

/** Menu "Gráficos prontos": um botão compacto na barra superior; a lista abre sob demanda. */
export function ScatterPresetGallery({ presets, activeId, profile, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const active = presets.find((preset) => preset.id === activeId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="sc-preset-menu" ref={wrapRef}>
      <button
        type="button"
        className={`sc-preset-trigger${active ? " is-active" : ""}${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <i className={`fa-solid ${active?.icon ?? "fa-wand-magic-sparkles"}`} aria-hidden="true" />
        <span>{active ? active.title : "Gráficos prontos"}</span>
        <i className={`fa-solid fa-chevron-${open ? "up" : "down"} sc-preset-caret`} aria-hidden="true" />
      </button>

      {open ? (
        <div className="sc-preset-pop" role="menu">
          <p className="sc-preset-pop-head">
            Escolha uma pergunta de scout
            {profile ? <span> · recomendados para {profile} primeiro</span> : null}
          </p>
          <ul>
            {presets.map((preset) => {
              const fits = Boolean(profile && preset.profiles?.includes(profile));
              const isActive = preset.id === activeId;
              return (
                <li key={preset.id}>
                  <button
                    type="button"
                    role="menuitem"
                    className={`sc-preset-item${isActive ? " is-active" : ""}`}
                    onClick={() => {
                      onPick(preset);
                      setOpen(false);
                    }}
                  >
                    <span className="sc-preset-item-icon">
                      <i className={`fa-solid ${preset.icon}`} aria-hidden="true" />
                    </span>
                    <span className="sc-preset-item-text">
                      <strong>
                        {preset.title}
                        {fits ? <em>recomendado</em> : null}
                      </strong>
                      <small>{preset.question}</small>
                    </span>
                    {isActive ? <i className="fa-solid fa-check sc-preset-item-check" aria-hidden="true" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
