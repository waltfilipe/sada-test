import type { AspectItem, PositionFamily } from "@/lib/types";

export type StatSectionTone =
  | "defensivos"
  | "aereo"
  | "passes"
  | "dribles"
  | "finais"
  | "ofensividade"
  | "finalizacao"
  | "eficiencia";

export type StatSectionSpec = {
  title: string;
  labels: string[];
  tone: StatSectionTone;
};

const ZAG_STAT_SECTIONS: StatSectionSpec[] = [
  {
    title: "Defensivos",
    tone: "defensivos",
    labels: ["Duelos Defensivos", "Ações Defensivas e Recuperações"],
  },
  {
    title: "Disciplina e Erros",
    tone: "eficiencia",
    labels: ["Eficiência Defensiva", "Faltas por 90"],
  },
  {
    title: "Aéreo",
    tone: "aereo",
    labels: ["Aéreo"],
  },
  {
    title: "Passes",
    tone: "passes",
    labels: ["Passes Progressivos", "Passes para Terço Final", "Passes Longos", "Distribuição"],
  },
  {
    title: "Ações com bola",
    tone: "dribles",
    labels: ["Disputas com Bola", "Conduções Progressivas"],
  },
];

const LAT_STAT_SECTIONS: StatSectionSpec[] = [
  {
    title: "Defensivos",
    tone: "defensivos",
    labels: ["Duelos Defensivos", "Ações Defensivas e Recuperações"],
  },
  {
    title: "Disciplina e Erros",
    tone: "eficiencia",
    labels: ["Eficiência Defensiva", "Faltas por 90"],
  },
  {
    title: "Aéreo",
    tone: "aereo",
    labels: ["Duelos Aéreos"],
  },
  {
    title: "Passes",
    tone: "passes",
    labels: ["Passes Progressivos", "Passes para Terço Final", "Passes Longos", "Distribuição"],
  },
  {
    title: "Passes Finais",
    tone: "finais",
    labels: ["Passes Chave", "Assistências"],
  },
  {
    title: "Cruzamentos",
    tone: "finais",
    labels: ["Cruzamentos"],
  },
  {
    title: "Ações com bola",
    tone: "dribles",
    labels: ["Disputas com Bola", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final", "Conduções Progressivas"],
  },
  {
    title: "Ofensividade",
    tone: "ofensividade",
    labels: ["Ofensividade", "Finalizações"],
  },
];

const MC_STAT_SECTIONS: StatSectionSpec[] = [
  {
    title: "Defensivos",
    tone: "defensivos",
    labels: ["Duelos Defensivos", "Ações Defensivas e Recuperações"],
  },
  {
    title: "Disciplina e Erros",
    tone: "eficiencia",
    labels: ["Eficiência Defensiva", "Faltas por 90"],
  },
  {
    title: "Aéreo",
    tone: "aereo",
    labels: ["Duelos Aéreos"],
  },
  {
    title: "Passes",
    tone: "passes",
    labels: ["Passes Progressivos", "Passes para Terço Final", "Passes Longos", "Distribuição"],
  },
  {
    title: "Passes Finais",
    tone: "finais",
    labels: ["Passes Chave", "Assistências"],
  },
  {
    title: "Ações com bola",
    tone: "dribles",
    labels: ["Disputas com Bola", "Faltas Sofridas", "Conduções Progressivas", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final"],
  },
  {
    title: "Ofensividade",
    tone: "ofensividade",
    labels: ["Ofensividade", "Finalizações"],
  },
];

const EX_STAT_SECTIONS: StatSectionSpec[] = [
  {
    title: "Passes",
    tone: "passes",
    labels: ["Passes Progressivos", "Passes para Terço Final", "Passes Longos", "Distribuição"],
  },
  {
    title: "Passes Finais",
    tone: "finais",
    labels: ["Passes Chave", "Assistências"],
  },
  {
    title: "Cruzamentos",
    tone: "finais",
    labels: ["Cruzamentos"],
  },
  {
    title: "Ações com bola",
    tone: "dribles",
    labels: ["Disputas com Bola", "Conduções Progressivas", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final"],
  },
  {
    title: "Finalização",
    tone: "finalizacao",
    labels: ["Gols e xG", "Finalizações"],
  },
  {
    title: "Ofensividade",
    tone: "ofensividade",
    labels: ["Ações Terminais", "Verticalidade"],
  },
  {
    title: "Defensivos",
    tone: "defensivos",
    labels: ["Duelos Vencidos", "Ações Defensivas", "Recuperações"],
  },
  {
    title: "Aéreo",
    tone: "aereo",
    labels: ["Aéreo"],
  },
];

const AT_STAT_SECTIONS: StatSectionSpec[] = [
  {
    title: "Finalização",
    tone: "finalizacao",
    labels: ["Gols", "Gols e xG", "Finalizações", "Efetividade"],
  },
  {
    title: "Aéreo",
    tone: "aereo",
    labels: ["Aéreo"],
  },
  {
    title: "Passes",
    tone: "passes",
    labels: ["Passes Progressivos", "Passes para Terço Final", "Passes Longos", "Distribuição"],
  },
  {
    title: "Passes Finais",
    tone: "finais",
    labels: ["Cruzamentos", "Passes Chave", "Assistências"],
  },
  {
    title: "Ações com bola",
    tone: "dribles",
    labels: ["Disputas com Bola", "Conduções Progressivas", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final"],
  },
  {
    title: "Ofensividade",
    tone: "ofensividade",
    labels: ["Ações Terminais", "Verticalidade"],
  },
];

const PROGRESSION_LABEL = "Conduções Progressivas";
const BOX_CARRIES_LABEL = "Conduções para Área";
const OFFENSIVE_HALF_CARRIES_LABEL = "Conduções Progressivas ao Campo Ofensivo";
const FINAL_THIRD_CARRIES_LABEL = "Conduções Progressivas ao Terço Final";
/** Linhas extras do cartão "Progressão", na ordem em que aparecem (tiradas do mapa de ações). */
const PROGRESSION_EXTRAS = [OFFENSIVE_HALF_CARRIES_LABEL, FINAL_THIRD_CARRIES_LABEL, BOX_CARRIES_LABEL];

/**
 * Cartão "Progressão": com as leituras do mapa de ações (conduções progressivas ao campo
 * ofensivo em zagueiros, laterais e meio-campistas; ao terço final em laterais e
 * meio-campistas; "Conduções para Área" em meias ofensivos e atacantes), o item de
 * conduções progressivas vira grupo de várias linhas.
 */
export function withProgressionGroup(item: AspectItem | undefined, all: AspectItem[]): AspectItem | undefined {
  if (!item || item.label !== PROGRESSION_LABEL || item.sub_metrics?.length) return item;
  const extras = PROGRESSION_EXTRAS.map((label) => all.find((row) => row.label === label)).filter(
    (row): row is AspectItem => Boolean(row),
  );
  if (!extras.length) return item;
  return {
    ...item,
    kind: "metric_group",
    sub_metrics: [
      { label: PROGRESSION_LABEL, percentile: item.percentile ?? 0, display_value: item.display_value, projection: item.projection },
      ...extras.map((row) => ({ label: row.label, percentile: row.percentile ?? 0, display_value: row.display_value, projection: row.projection })),
    ],
  };
}

export function statSectionsForFamily(family: PositionFamily): StatSectionSpec[] {
  if (family === "laterais") return LAT_STAT_SECTIONS;
  if (family === "meio-campistas") return MC_STAT_SECTIONS;
  if (family === "extremos") return EX_STAT_SECTIONS;
  if (family === "atacantes") return AT_STAT_SECTIONS;
  if (family === "zagueiros") return ZAG_STAT_SECTIONS;
  return ZAG_STAT_SECTIONS;
}

export function statSectionTone(title: string): StatSectionTone {
  const all = [...ZAG_STAT_SECTIONS, ...LAT_STAT_SECTIONS, ...MC_STAT_SECTIONS, ...EX_STAT_SECTIONS, ...AT_STAT_SECTIONS];
  return all.find((section) => section.title === title)?.tone ?? "defensivos";
}
