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
    title: "Saldo Defensivo",
    tone: "eficiencia",
    labels: ["Saldo Defensivo"],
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
    title: "Saldo Defensivo",
    tone: "eficiencia",
    labels: ["Saldo Defensivo"],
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
    title: "Saldo Defensivo",
    tone: "eficiencia",
    labels: ["Saldo Defensivo"],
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
    labels: ["Disputas com Bola", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final", "Conduções Progressivas"],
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
    labels: ["Disputas com Bola", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final", "Conduções Progressivas"],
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
    labels: ["Gols e xG", "Finalizações", "Efetividade"],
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
    labels: ["Disputas com Bola", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final", "Conduções Progressivas"],
  },
  {
    title: "Ofensividade",
    tone: "ofensividade",
    labels: ["Ações Terminais", "Verticalidade"],
  },
];

const PROGRESSION_LABEL = "Conduções Progressivas";
/**
 * Stats "premium" (coordenadas SofaScore: mapa de ações, shotmap e ligações entre ações —
 * apply_action_aspects.py, apply_shot_aspects.py, build_action_links.py). Ficam fora de
 * "Estatísticas e Selos" e vão para uma aba própria (a definir); os dados seguem nas linhas.
 */
export const PREMIUM_STAT_LABELS = new Set([
  "Conduções para Área",
  "Conduções Progressivas ao Campo Ofensivo",
  "Conduções Progressivas ao Terço Final",
  "1v1 Ofensivo no Terço Final",
  "Gols − xG (sem pênaltis)",
  "xG/90 com o jogo 0 a 0",
  "Gols decisivos",
  "Gols que valeram pontos",
  "Conduções que viraram finalização",
  "Recuperações que viraram progressão",
]);

/** Aspectos sem os stats premium (itens e linhas extras). */
export function withoutPremiumStats(items: AspectItem[]): AspectItem[] {
  return items
    .filter((item) => !PREMIUM_STAT_LABELS.has(item.label))
    .map((item) =>
      item.extra_metrics?.some((row) => PREMIUM_STAT_LABELS.has(row.label))
        ? { ...item, extra_metrics: item.extra_metrics.filter((row) => !PREMIUM_STAT_LABELS.has(row.label)) }
        : item,
    );
}

const DUELS_WITH_BALL_LABEL = "Disputas com Bola";
export const FOULS_DRAWN_LABEL = "Faltas Sofridas";

/**
 * "Faltas Sofridas" entra no cartão "Disputas com Bola" como linha extra (`extra_metrics`):
 * aparece junto, mas não conta para o selo nem para a nota — o selo das disputas segue
 * só com o volume /90 e a eficiência.
 */
function withFoulsDrawn(item: AspectItem, all: AspectItem[]): AspectItem {
  const fouls = all.find((row) => row.label === FOULS_DRAWN_LABEL);
  if (!fouls || item.extra_metrics?.some((row) => row.label === FOULS_DRAWN_LABEL)) return item;
  return {
    ...item,
    extra_metrics: [
      ...(item.extra_metrics ?? []),
      { label: FOULS_DRAWN_LABEL, percentile: fouls.percentile ?? 0, display_value: fouls.display_value, projection: fouls.projection },
    ],
  };
}

const SALDO_LABEL = "Saldo Defensivo";
export const FOULS_COMMITTED_LABEL = "Faltas por 90";

/**
 * Cartão "Saldo Defensivo": as faltas cometidas entram logo abaixo de "Erros Totais".
 * Só exibição — o selo (pair_badge) e a nota seguem com erros + índice do saldo. A barra
 * vai invertida (menos faltas = barra maior), na mesma leitura dos erros.
 */
function withFoulsCommitted(item: AspectItem, all: AspectItem[]): AspectItem {
  const fouls = all.find((row) => row.label === FOULS_COMMITTED_LABEL);
  const subs = item.sub_metrics ?? [];
  if (!fouls || subs.some((row) => row.label === FOULS_COMMITTED_LABEL)) return item;
  const row = {
    label: FOULS_COMMITTED_LABEL,
    percentile: fouls.percentile != null ? 100 - fouls.percentile : 0,
    display_value: fouls.display_value,
  };
  const at = subs.findIndex((sub) => sub.label === "Erros Totais");
  const next = [...subs];
  next.splice(at >= 0 ? at + 1 : next.length, 0, row);
  return { ...item, sub_metrics: next };
}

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
  if (item?.label === DUELS_WITH_BALL_LABEL) return withFoulsDrawn(item, all);
  if (item?.label === SALDO_LABEL && item.kind === "def_efficiency_group") return withFoulsCommitted(item, all);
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
