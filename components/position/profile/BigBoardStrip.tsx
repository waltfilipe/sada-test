"use client";

import { Tooltip } from "@/components/ui/Tooltip";
import type { BigBoardRank } from "@/lib/types";

const place = (value: number) => `${value.toLocaleString("pt-BR")}º`;

/** Colocação do atleta no Big Board, na liga e na posição. */
export function BigBoardStrip({ rank, league, position }: { rank: BigBoardRank; league: string; position: string }) {
  const level = rank.level.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const items = [
    { label: `Big Board ${rank.board}`, value: rank.overall, hint: "Entre todas as ligas do board" },
    { label: league, value: rank.league, hint: "Entre todos os atletas da liga" },
    { label: `${position} no board`, value: rank.position, hint: "Na posição, entre todas as ligas do board" },
    { label: `${position} na liga`, value: rank.position_league, hint: "Na posição, dentro da liga" },
  ];
  return (
    <div className="hero-board player-card" role="group" aria-label="Colocação no Big Board">
      <Tooltip content="Nota ajustada pela força da liga, na régua da Série A: 6,70 é o atleta médio da posição na Série A. Considera 2024 a 2026.">
        <span className="hero-board-item">
          <span className="hero-board-label">Nível Série A</span>
          <strong className="tabular">{level}</strong>
        </span>
      </Tooltip>
      {items.map((item) => (
        <Tooltip key={item.label} content={item.hint}>
          <span className="hero-board-item">
            <span className="hero-board-label">{item.label}</span>
            <span className="tabular">
              <strong>{place(item.value[0])}</strong> de {item.value[1].toLocaleString("pt-BR")}
            </span>
          </span>
        </Tooltip>
      ))}
    </div>
  );
}
