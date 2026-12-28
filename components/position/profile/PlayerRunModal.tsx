"use client";

import { useState } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { MetricGradientBar } from "@/components/ui/MetricGradientBar";
import type { PlayerPhysicalRun, PlayerProfile } from "@/lib/types";
import { StatWindow } from "./ScoutStatsSections";

type MetricDef = {
  key: keyof PlayerPhysicalRun["percentiles"];
  label: string;
  unit: string;
  format: (run: PlayerPhysicalRun) => string;
};

const METRICS: MetricDef[] = [
  {
    key: "kilometers_p90",
    label: "Distância total",
    unit: "km / 90",
    format: (run) => fmt(run.kilometers_p90, 2),
  },
  {
    key: "top_speed",
    label: "Velocidade máxima",
    unit: "km/h",
    format: (run) => fmt(run.top_speed, 1),
  },
  {
    key: "sprints_p90",
    label: "Sprints",
    unit: "/ 90",
    format: (run) => fmt(run.sprints_p90, 1),
  },
  {
    key: "running_km_p90",
    label: "Corrida",
    unit: "km / 90",
    format: (run) => fmt(run.running_km_p90, 2),
  },
  {
    key: "high_speed_km_p90",
    label: "Alta intensidade",
    unit: "km / 90",
    format: (run) => fmt(run.high_speed_km_p90, 2),
  },
  {
    key: "sprinting_km_p90",
    label: "Sprint (distância)",
    unit: "km / 90",
    format: (run) => fmt(run.sprinting_km_p90, 2),
  },
];

function fmt(value: number, digits: number): string {
  return value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function comparisonTooltip(run: PlayerPhysicalRun, key: MetricDef["key"], pct: number): string {
  const rank = run.ranks[key];
  const pool = run.position_pool_size;
  const parts = [`Percentil ${Math.round(pct)}`];
  if (rank && pool) parts.push(`${rank}º de ${pool}`);
  if (run.position_pool) parts.push(run.position_pool);
  return parts.join(" · ");
}

type Props = {
  player: PlayerProfile;
  onClose: () => void;
};

export function PlayerRunModal({ player, onClose }: Props) {
  const run = player.physical_run;
  // Velocidade: a máxima da temporada (um pico) ou a média da máxima de cada jogo.
  const [speedMode, setSpeedMode] = useState<"max" | "avg">("max");
  if (!run) return null;
  const hasAvg = run.avg_top_speed != null;

  return (
    <StatWindow title="Dados físicos (GPS)" onClose={onClose}>
      <div className="run-modal">
        <header className="run-modal-head">
          <div>
            <p className="run-modal-player">{player.name}</p>
            <p className="run-modal-meta">
              {run.competition ?? "Série A"} · {run.matches} jogos · {run.minutes.toLocaleString("pt-BR")} min
            </p>
          </div>
          <p className="run-modal-pool">
            Referência: atletas na mesma posição ({run.position_pool})
            {run.position_pool_size ? ` · n=${run.position_pool_size}` : null}
          </p>
        </header>

        <div className="run-metrics-grid">
          {METRICS.map((metric) => {
            const isSpeed = metric.key === "top_speed";
            const avgMode = isSpeed && hasAvg && speedMode === "avg";
            const key: MetricDef["key"] = avgMode ? "avg_top_speed" : metric.key;
            const pct = run.percentiles[key];
            const tip = pct != null ? comparisonTooltip(run, key, pct) : null;
            return (
              <article key={metric.key} className="run-metric-card">
                <div className="run-metric-head">
                  <span className="run-metric-label">
                    {avgMode ? "Velocidade máxima média" : metric.label}
                    {isSpeed && hasAvg ? (
                      <span className="run-speed-toggle" role="group" aria-label="Velocidade máxima ou média">
                        <button
                          type="button"
                          className={speedMode === "max" ? "is-on" : ""}
                          aria-pressed={speedMode === "max"}
                          onClick={() => setSpeedMode("max")}
                          title="Maior velocidade da temporada"
                        >
                          Máxima
                        </button>
                        <button
                          type="button"
                          className={speedMode === "avg" ? "is-on" : ""}
                          aria-pressed={speedMode === "avg"}
                          onClick={() => setSpeedMode("avg")}
                          title={`Média da máxima de cada jogo · ${run.avg_top_matches} jogos com 45+ min`}
                        >
                          Média
                        </button>
                      </span>
                    ) : null}
                  </span>
                  <span className="run-metric-value tabular">
                    {avgMode ? fmt(run.avg_top_speed!, 1) : metric.format(run)}
                    <span className="run-metric-unit">{metric.unit}</span>
                    {isSpeed && hasAvg && !avgMode ? (
                      <span className="run-metric-avg" title={`Média da máxima de cada jogo · ${run.avg_top_matches} jogos com 45+ min`}>
                        · média {fmt(run.avg_top_speed!, 1)}
                      </span>
                    ) : null}
                  </span>
                </div>
                {pct != null && tip ? (
                  <Tooltip content={tip} block>
                    <div className="run-metric-bar-tip" aria-label={tip}>
                      <MetricGradientBar score={pct} scale="percent" />
                    </div>
                  </Tooltip>
                ) : (
                  <p className="run-metric-foot run-metric-foot-muted">
                    Amostra insuficiente na posição para percentil (mín. 270 min na coleta).
                  </p>
                )}
              </article>
            );
          })}
        </div>

        <p className="run-modal-source">Dados de corrida da partida · valores por 90 min quando aplicável</p>
      </div>
    </StatWindow>
  );
}
