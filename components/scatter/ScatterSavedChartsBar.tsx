"use client";

import { useMemo, useState } from "react";
import { ScatterExportButton } from "@/components/scatter/ScatterExportButton";
import { buildScatterChartView } from "@/lib/scatterChartBuild";
import { useLeague } from "@/components/LeagueProvider";
import {
  isDuplicateScatterSave,
  scatterSavedLimit,
  type SavedScatterChart,
} from "@/lib/scatterSavedCharts";
import type { PlayerProfile, PositionFamily } from "@/lib/types";
type Props = {
  family: PositionFamily;
  players: PlayerProfile[];
  savedCharts: SavedScatterChart[];
  xKey: string;
  yKey: string;
  athleteIds: [string, string, string];
  /** Anos marcados em "Somar temporadas" — o modal de export só oferece esses. */
  pickedSeasons: string[];
  onSave: () => void;
  onRemove: (id: string) => void;
};

function slotSummary(chart: SavedScatterChart, players: PlayerProfile[], family: PositionFamily, href: (path: string) => string) {
  const built = buildScatterChartView(chart, players, family, href);
  const count = built.highlightCount;
  return {
    title: `${built.xLabel} × ${built.yLabel}`,
    meta: count ? `${count} atleta${count === 1 ? "" : "s"} em destaque` : "Sem destaque",
  };
}

export function ScatterSavedChartsBar({
  family,
  players,
  savedCharts,
  xKey,
  yKey,
  athleteIds,
  pickedSeasons,
  onSave,
  onRemove,
}: Props) {
  const { href } = useLeague();
  const limit = scatterSavedLimit();
  const atLimit = savedCharts.length >= limit;
  const isDuplicate = isDuplicateScatterSave(savedCharts, xKey, yKey, athleteIds);
  const canSave = !atLimit && !isDuplicate;

  const [expanded, setExpanded] = useState(false);
  const slots = useMemo(
    () => savedCharts.map((chart) => ({ chart, ...slotSummary(chart, players, family, href) })),
    [savedCharts, players, family, href],
  );

  let saveHint = "Salva eixos e atletas em destaque (até 3).";
  if (atLimit) saveHint = "Remova um gráfico salvo para liberar um slot.";
  else if (isDuplicate) saveHint = "Este gráfico já está salvo.";

  const actions = (
    <>
      <button type="button" className="btn btn-ghost btn-sm" disabled={!canSave} onClick={onSave} title={saveHint}>
        <i className="fa-solid fa-bookmark" aria-hidden="true" /> Salvar gráfico
      </button>
      <ScatterExportButton
        family={family}
        players={players}
        savedCharts={savedCharts}
        pickedSeasons={pickedSeasons}
      />
    </>
  );

  // Modo compacto: barra de uma linha (salvar/exportar + contagem). A lista de
  // gráficos salvos só aparece quando existe algo salvo ou o usuário expande.
  if (!expanded) {
    return (
      <div className="scatter-saved-bar scatter-saved-bar--compact" aria-label="Gráficos salvos">
        <div className="scatter-saved-actions">{actions}</div>
        <button
          type="button"
          className="scatter-saved-toggle"
          onClick={() => setExpanded(true)}
          disabled={!savedCharts.length}
          title={savedCharts.length ? "Ver gráficos salvos" : saveHint}
        >
          {savedCharts.length}/{limit} salvos
          {savedCharts.length ? <i className="fa-solid fa-chevron-down" aria-hidden="true" /> : null}
        </button>
      </div>
    );
  }

  return (
    <section className="scatter-saved-bar" aria-label="Gráficos salvos">
      <div className="scatter-saved-bar-head">
        <div>
          <p className="sc-eyebrow">Exportação</p>
          <h2 className="scatter-saved-title">Gráficos salvos</h2>
        </div>
        <div className="scatter-saved-actions">
          {actions}
          <button
            type="button"
            className="btn btn-ghost btn-sm scatter-saved-collapse"
            onClick={() => setExpanded(false)}
            aria-label="Recolher gráficos salvos"
          >
            <i className="fa-solid fa-chevron-up" aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="scatter-saved-hint">{saveHint}</p>
      <ol className="scatter-saved-slots">
        {slots.map((slot, index) => (
          <li key={slot.chart.id} className="is-filled">
            <div className="scatter-saved-slot-copy">
              <span className="scatter-saved-slot-index">{index + 1}</span>
              <div>
                <strong>{slot.title}</strong>
                <em>{slot.meta}</em>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm scatter-saved-remove"
              onClick={() => onRemove(slot.chart.id)}
              aria-label={`Remover gráfico ${index + 1}`}
            >
              <i className="fa-solid fa-trash-can" aria-hidden="true" />
            </button>
          </li>
        ))}
        {!slots.length ? <li className="is-empty"><span className="scatter-saved-empty">Nenhum gráfico salvo ainda</span></li> : null}
      </ol>
    </section>
  );
}
