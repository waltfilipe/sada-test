import type { PositionFamily } from "@/lib/types";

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
    labels: ["Disputas com Bola", "Conduções Progressivas", "Conduções para Área"],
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
    labels: ["Disputas com Bola", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final", "Conduções Progressivas", "Conduções para Área"],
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
    labels: ["Disputas com Bola", "Faltas Sofridas", "Conduções Progressivas", "Conduções para Área", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final"],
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
    labels: ["Disputas com Bola", "Conduções Progressivas", "Conduções para Área", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final"],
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
    labels: ["Disputas com Bola", "Conduções Progressivas", "Conduções para Área", "1v1 - Ofensivo", "1v1 Ofensivo no Terço Final"],
  },
  {
    title: "Ofensividade",
    tone: "ofensividade",
    labels: ["Ações Terminais", "Verticalidade"],
  },
];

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
