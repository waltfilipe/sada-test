"use client";

import { Tooltip } from "@/components/ui/Tooltip";
import {
  barPosition,
  letterGradePillColor,
  passGradeGradientColor,
  passGradePct,
  percentBarPosition,
} from "@/lib/gradeColors";

type Props = {
  score: number | null | undefined;
  letter?: string | null;
  displayScore?: number | null;
  scale?: "grade" | "percent";
  /** Projeção: faixa de percentis 10–90% desenhada sobre a barra. */
  range?: { lo: number; hi: number } | null;
};

export function MetricGradientBar({ score, letter, displayScore, scale = "grade", range }: Props) {
  const pos = scale === "percent" ? percentBarPosition(score) : barPosition(score);
  const sectionColor = letterGradePillColor(letter, displayScore);
  const metricColor =
    score != null
      ? scale === "percent"
        ? passGradeGradientColor(score)
        : passGradeGradientColor(passGradePct(score))
      : sectionColor;

  const percentileTip = range
    ? `faixa central p${Math.round(range.lo)}–p${Math.round(range.hi)} (metade das vezes cai aqui)`
    : scale === "percent" && score != null
      ? `p${Math.round(score)}`
      : score != null
        ? score.toFixed(1)
        : "";

  const bar = (
    <div className={`metric-gradient-bar${score == null ? " metric-gradient-bar-empty" : ""}`}>
      <div className="metric-gradient-bar-track">
        <div className="metric-gradient-bar-spectrum" aria-hidden="true" />
        <div className="metric-gradient-bar-midline" aria-hidden="true" />
        {score != null && (
          <>
            <div
              className="metric-gradient-bar-fill"
              style={{
                width: `${pos}%`,
                background: `linear-gradient(90deg, ${sectionColor}33 0%, ${metricColor}88 100%)`,
              }}
            />
            {range ? (
              <span
                className="metric-gradient-bar-range"
                style={{
                  left: `${percentBarPosition(range.lo)}%`,
                  width: `${Math.max(2, percentBarPosition(range.hi) - percentBarPosition(range.lo))}%`,
                }}
                aria-hidden="true"
              />
            ) : null}
            <span className="metric-gradient-bar-marker" style={{ left: `${pos}%` }} />
          </>
        )}
      </div>
    </div>
  );

  if (!percentileTip) return bar;

  return (
    <Tooltip content={percentileTip} block>
      {bar}
    </Tooltip>
  );
}
