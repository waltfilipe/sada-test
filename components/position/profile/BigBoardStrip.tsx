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
      <Tooltip content="Índice próprio de cada posição (medidas por 90 de gol, criação, passe, condução e defesa, mais GPS e constância), ajustado pela força da liga: 6,70 é o atleta médio da posição na Série A. Diferente da nota SADA, que mede estilo de jogo na própria liga.">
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
