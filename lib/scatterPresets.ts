import type { PositionFamily } from "@/lib/types";

/**
 * Gráficos prontos do scatter, por posição e (opcionalmente) por perfil.
 * As chaves `x` / `y` são as mesmas do seletor de eixos (ver `familySectionStats`).
 * Um preset só aparece se as duas chaves existirem no pool da posição.
 */
export type ScatterPreset = {
  id: string;
  title: string;
  /** Pergunta de scout que o gráfico responde, em linguagem simples. */
  question: string;
  x: string;
  y: string;
  /** Perfis para os quais o gráfico é recomendado. Vazio = serve a todos. */
  profiles?: string[];
  icon: string;
  /** O que cada canto do gráfico significa neste cruzamento. */
  quads: { tr: string; tl: string; br: string; bl: string };
};

const GENERAL: ScatterPreset = {
  id: "participacao",
  title: "Participação no jogo",
  question: "Quem pega mais na bola e quem mais recebe passes?",
  x: "Distribuição",
  y: "Passes Recebidos",
  icon: "fa-people-arrows",
  quads: {
    tr: "Centro do jogo",
    tl: "Recebe sem distribuir",
    br: "Distribui sem receber",
    bl: "Pouco envolvido",
  },
};

export const SCATTER_PRESETS: Record<PositionFamily, ScatterPreset[]> = {
  extremos: [
    {
      id: "driblador-criador",
      title: "Dribla e cria",
      question: "Quem desequilibra no 1 contra 1 e ainda gera chances de gol?",
      x: "1v1 - Ofensivo",
      y: "xA",
      profiles: ["Driblador", "Meia Ponta"],
      icon: "fa-bolt",
      quads: { tr: "Desequilibra e cria", tl: "Cria sem driblar", br: "Dribla sem criar", bl: "Pouco impacto" },
    },
    {
      id: "criador-chances",
      title: "Criador de chances",
      question: "Quem entrega mais passes de finalização e perigo esperado?",
      x: "Passes Chave",
      y: "xA",
      profiles: ["Meia Ponta", "Híbrido"],
      icon: "fa-wand-magic-sparkles",
      quads: { tr: "Garçom completo", tl: "Perigo em poucos passes", br: "Passa muito, perigo baixo", bl: "Cria pouco" },
    },
    {
      id: "ameaca-gol",
      title: "Ameaça de gol",
      question: "Quem chega na área e acumula chances claras?",
      x: "Toques na Área",
      y: "xG",
      profiles: ["Ruptura"],
      icon: "fa-bullseye",
      quads: { tr: "Aparece e finaliza bem", tl: "Poucos toques, muito perigo", br: "Toca na área sem perigo", bl: "Longe do gol" },
    },
    {
      id: "condutor",
      title: "Leva a bola pra frente",
      question: "Quem progride carregando e passando?",
      x: "Conduções Progressivas",
      y: "Passes Progressivos",
      profiles: ["Driblador", "Híbrido"],
      icon: "fa-arrow-up-right-dots",
      quads: { tr: "Progressão total", tl: "Progride passando", br: "Progride conduzindo", bl: "Progride pouco" },
    },
    {
      id: "cruzador",
      title: "Jogo pelos lados",
      question: "Quem cruza e finaliza a jogada dentro da área?",
      x: "Cruzamentos",
      y: "Passes para Área",
      profiles: ["Ruptura", "Meia Ponta"],
      icon: "fa-share-nodes",
      quads: { tr: "Alimenta a área", tl: "Passa direto na área", br: "Cruza muito", bl: "Pouco jogo de ala" },
    },
    {
      id: "finaliza-perigo",
      title: "Chuta e gera perigo",
      question: "Quem finaliza bastante e de posições boas?",
      x: "Finalizações",
      y: "xG",
      profiles: ["Ruptura", "Híbrido"],
      icon: "fa-crosshairs",
      quads: { tr: "Finalizador de elite", tl: "Chuta pouco, chance boa", br: "Chuta muito, chance ruim", bl: "Finaliza pouco" },
    },
    {
      id: "ajuda-defesa",
      title: "Ajuda na marcação",
      question: "Quem também protege a bola e recupera para o time?",
      x: "Duelos Vencidos",
      y: "Recuperações",
      profiles: ["Híbrido"],
      icon: "fa-shield-halved",
      quads: { tr: "Defende de verdade", tl: "Recupera sem duelar", br: "Duela sem recuperar", bl: "Não defende" },
    },
    GENERAL,
  ],

  atacantes: [
    {
      id: "faro-gol",
      title: "Faro de gol",
      question: "Quem faz mais gols do que as chances que recebe indicam?",
      x: "xG",
      y: "Gols",
      profiles: ["Finalizador"],
      icon: "fa-futbol",
      quads: { tr: "Artilheiro clínico", tl: "Marca acima do esperado", br: "Perde as chances", bl: "Pouco gol" },
    },
    {
      id: "volume-qualidade",
      title: "Volume x qualidade",
      question: "Quem chuta muito e escolhe boas finalizações?",
      x: "Finalizações",
      y: "xG",
      profiles: ["Finalizador", "Híbrido"],
      icon: "fa-crosshairs",
      quads: { tr: "Finalizador completo", tl: "Seletivo", br: "Chuta de qualquer jeito", bl: "Finaliza pouco" },
    },
    {
      id: "presenca-area",
      title: "Presença na área",
      question: "Quem vive dentro da área e transforma isso em chute?",
      x: "Toques na Área",
      y: "Finalizações",
      profiles: ["Finalizador", "Alvo"],
      icon: "fa-bullseye",
      quads: { tr: "Rei da área", tl: "Chuta sem tocar", br: "Toca sem finalizar", bl: "Longe da área" },
    },
    {
      id: "pivo-aereo",
      title: "Pivô de referência",
      question: "Quem ganha pelo alto e serve de apoio ao time?",
      x: "Duelos Aéreos",
      y: "Passes Recebidos",
      profiles: ["Alvo"],
      icon: "fa-up-down",
      quads: { tr: "Pivô completo", tl: "Recebe, mas não vence no alto", br: "Forte no alto, isolado", bl: "Pouco envolvido" },
    },
    {
      id: "atacante-criador",
      title: "Atacante que cria",
      question: "Quem também municia os companheiros?",
      x: "Passes Chave",
      y: "xA",
      profiles: ["Móvel", "Híbrido"],
      icon: "fa-wand-magic-sparkles",
      quads: { tr: "Cria e finaliza", tl: "Poucos passes, muito perigo", br: "Passa sem perigo", bl: "Não cria" },
    },
    {
      id: "movel-dribles",
      title: "Dribla e conduz",
      question: "Quem ataca em movimento e leva a bola?",
      x: "1v1 - Ofensivo",
      y: "Conduções Progressivas",
      profiles: ["Móvel"],
      icon: "fa-bolt",
      quads: { tr: "Atacante de movimento", tl: "Conduz sem driblar", br: "Dribla sem conduzir", bl: "Joga parado" },
    },
    {
      id: "profundidade",
      title: "Ataca a profundidade",
      question: "Quem pede bola nas costas da defesa e chega na área?",
      x: "Verticalidade",
      y: "Toques na Área",
      profiles: ["Móvel", "Finalizador"],
      icon: "fa-arrows-up-to-line",
      quads: { tr: "Vertical e perigoso", tl: "Chega na área sem lançamento", br: "Recebe lançamentos, não chega", bl: "Pouco vertical" },
    },
    GENERAL,
  ],

  "meio-campistas": [
    {
      id: "construtor",
      title: "Construtor de jogo",
      question: "Quem leva o time pra frente com passes?",
      x: "Passes Progressivos",
      y: "Passes para Terço Final",
      profiles: ["Construtor"],
      icon: "fa-diagram-project",
      quads: { tr: "Cérebro do time", tl: "Chega ao terço final", br: "Progride, mas não finaliza a jogada", bl: "Passa pouco à frente" },
    },
    {
      id: "armador",
      title: "Armador de chances",
      question: "Quem cria chances claras para os atacantes?",
      x: "Passes Chave",
      y: "xA",
      profiles: ["Construtor", "Híbrido"],
      icon: "fa-wand-magic-sparkles",
      quads: { tr: "Armador de elite", tl: "Passe raro, mas letal", br: "Passa muito, perigo baixo", bl: "Cria pouco" },
    },
    {
      id: "muro-meio",
      title: "Muro no meio",
      question: "Quem protege a defesa ganhando duelos e retomando a bola?",
      x: "Duelos Defensivos",
      y: "Recuperações",
      profiles: ["Contenção"],
      icon: "fa-shield-halved",
      quads: { tr: "Volante dominante", tl: "Recupera sem duelar", br: "Duela, recupera pouco", bl: "Pouca marcação" },
    },
    {
      id: "interceptador",
      title: "Leitura de jogo",
      question: "Quem antecipa e corta passes e chutes?",
      x: "Interceptações",
      y: "Rebatidas",
      profiles: ["Contenção"],
      icon: "fa-eye",
      quads: { tr: "Faxineiro completo", tl: "Limpa de cabeça", br: "Lê o jogo", bl: "Pouca interferência" },
    },
    {
      id: "box-to-box",
      title: "Vai e volta",
      question: "Quem defende e também aparece na área adversária?",
      x: "Ações Defensivas e Recuperações",
      y: "Toques na Área",
      profiles: ["Box-to-box", "Híbrido"],
      icon: "fa-arrows-left-right",
      quads: { tr: "Box-to-box de verdade", tl: "Mais ofensivo", br: "Mais defensivo", bl: "Participa pouco" },
    },
    {
      id: "meio-chega",
      title: "Meio que chega e finaliza",
      question: "Quem chuta e gera perigo vindo de trás?",
      x: "Finalizações",
      y: "xG",
      profiles: ["Box-to-box", "Híbrido"],
      icon: "fa-crosshairs",
      quads: { tr: "Ameaça de gol", tl: "Chuta pouco, chance boa", br: "Chuta de longe", bl: "Não finaliza" },
    },
    {
      id: "conducao",
      title: "Carrega a bola",
      question: "Quem rompe linhas conduzindo e driblando?",
      x: "Conduções Progressivas",
      y: "1v1 - Ofensivo",
      profiles: ["Box-to-box", "Híbrido"],
      icon: "fa-arrow-up-right-dots",
      quads: { tr: "Rompe linhas", tl: "Dribla no lugar", br: "Conduz sem driblar", bl: "Joga simples" },
    },
    GENERAL,
  ],

  laterais: [
    {
      id: "lateral-ofensivo",
      title: "Apoio ao ataque",
      question: "Quem chega na área e leva a bola pra frente?",
      x: "Toques na Área",
      y: "Conduções Progressivas",
      profiles: ["Ofensivo"],
      icon: "fa-arrow-up-right-dots",
      quads: { tr: "Ala ofensivo", tl: "Conduz de longe", br: "Chega sem conduzir", bl: "Fica atrás" },
    },
    {
      id: "cruzamento",
      title: "Jogo de cruzamentos",
      question: "Quem cruza e entrega bola na área?",
      x: "Cruzamentos",
      y: "Passes para Área",
      profiles: ["Ofensivo"],
      icon: "fa-share-nodes",
      quads: { tr: "Fornecedor da área", tl: "Passa para a área", br: "Cruza muito", bl: "Pouco jogo de ala" },
    },
    {
      id: "lateral-criador",
      title: "Lateral criador",
      question: "Quem gera perigo para os companheiros?",
      x: "Passes Chave",
      y: "xA",
      profiles: ["Ofensivo", "Construtor"],
      icon: "fa-wand-magic-sparkles",
      quads: { tr: "Criador de elite", tl: "Pouco, mas letal", br: "Passa sem perigo", bl: "Cria pouco" },
    },
    {
      id: "lateral-construtor",
      title: "Construtor pelos lados",
      question: "Quem faz o time progredir com passes?",
      x: "Passes Progressivos",
      y: "Passes para Terço Final",
      profiles: ["Construtor"],
      icon: "fa-diagram-project",
      quads: { tr: "Armador pelo lado", tl: "Chega ao terço final", br: "Progride seguro", bl: "Passa pouco à frente" },
    },
    {
      id: "lateral-defensivo",
      title: "Defensor de lado",
      question: "Quem ganha duelos e corta jogadas?",
      x: "Duelos Defensivos",
      y: "Interceptações",
      profiles: ["Defensivo"],
      icon: "fa-shield-halved",
      quads: { tr: "Muralha", tl: "Antecipa bem", br: "Forte no duelo", bl: "Pouca ação defensiva" },
    },
    {
      id: "defende-cria",
      title: "Defende e cria",
      question: "Quem equilibra marcação e criação?",
      x: "Duelos Defensivos",
      y: "Passes Chave",
      profiles: ["Híbrido"],
      icon: "fa-scale-balanced",
      quads: { tr: "Lateral completo", tl: "Mais criador", br: "Mais marcador", bl: "Participa pouco" },
    },
    {
      id: "lateral-dribla",
      title: "Dribla pelo corredor",
      question: "Quem enfrenta o marcador e avança?",
      x: "1v1 - Ofensivo",
      y: "Conduções Progressivas",
      profiles: ["Ofensivo", "Híbrido"],
      icon: "fa-bolt",
      quads: { tr: "Desequilibra", tl: "Conduz sem driblar", br: "Dribla sem avançar", bl: "Joga simples" },
    },
    GENERAL,
  ],

  zagueiros: [
    {
      id: "defensor-area",
      title: "Dono da área",
      question: "Quem domina o jogo aéreo e corta com rebatidas?",
      x: "Aéreo",
      y: "Rebatidas",
      profiles: ["Defensor de Área"],
      icon: "fa-up-down",
      quads: { tr: "Dono da área", tl: "Rebate muito", br: "Forte no alto", bl: "Pouca presença" },
    },
    {
      id: "zag-construtor",
      title: "Sai jogando",
      question: "Quem inicia a construção com passes que quebram linhas?",
      x: "Passes Progressivos",
      y: "Passes para Terço Final",
      profiles: ["Construtor"],
      icon: "fa-diagram-project",
      quads: { tr: "Zagueiro-armador", tl: "Acha o terço final", br: "Progride com segurança", bl: "Passe simples" },
    },
    {
      id: "combativo",
      title: "Combativo",
      question: "Quem vai ao duelo e antecipa o ataque?",
      x: "Duelos Defensivos",
      y: "Interceptações",
      profiles: ["Combativo"],
      icon: "fa-fire",
      quads: { tr: "Zagueiro de elite", tl: "Antecipa bem", br: "Vai ao duelo", bl: "Pouca ação" },
    },
    {
      id: "zag-completo",
      title: "Defende e constrói",
      question: "Quem protege a área e ainda ajuda na saída de bola?",
      x: "Ações Defensivas e Recuperações",
      y: "Passes Progressivos",
      icon: "fa-scale-balanced",
      quads: { tr: "Zagueiro completo", tl: "Mais construtor", br: "Mais defensor", bl: "Participa pouco" },
    },
    {
      id: "zag-conduz",
      title: "Sai com a bola",
      question: "Quem conduz e passa para furar a primeira linha?",
      x: "Conduções Progressivas",
      y: "Passes Progressivos",
      profiles: ["Construtor"],
      icon: "fa-arrow-up-right-dots",
      quads: { tr: "Saída de elite", tl: "Progride passando", br: "Progride conduzindo", bl: "Saída básica" },
    },
    {
      id: "zag-limpa",
      title: "Limpa as jogadas",
      question: "Quem recupera e intercepta mais?",
      x: "Recuperações",
      y: "Interceptações",
      profiles: ["Combativo", "Defensor de Área"],
      icon: "fa-broom",
      quads: { tr: "Faxina total", tl: "Antecipa", br: "Recupera", bl: "Pouca interferência" },
    },
    GENERAL,
  ],
};

/** Presets válidos para o pool atual: todas as chaves precisam existir nos eixos. */
export function availablePresets(family: PositionFamily, validKeys: Set<string>): ScatterPreset[] {
  return (SCATTER_PRESETS[family] ?? []).filter((preset) => validKeys.has(preset.x) && validKeys.has(preset.y));
}

/** Gráficos recomendados para um perfil vêm primeiro; o resto mantém a ordem. */
export function sortPresetsForProfile(presets: ScatterPreset[], profile: string | null): ScatterPreset[] {
  if (!profile) return presets;
  const fits = (preset: ScatterPreset) => Boolean(preset.profiles?.includes(profile));
  return [...presets.filter(fits), ...presets.filter((preset) => !fits(preset))];
}

/** Explicação em português simples de cada stat, usada no seletor de eixos. */
export const STAT_HINTS: Record<string, string> = {
  "1v1 - Ofensivo": "Dribles e duelos 1 contra 1 vencidos com a bola",
  "Disputas com Bola": "Disputas pela posse vencidas quando está com a bola",
  "Conduções Progressivas": "Vezes que leva a bola para frente em direção ao gol",
  "Conduções para Área": "Conduções que começam fora e terminam dentro da área adversária",
  "Conduções Progressivas ao Campo Ofensivo": "Conduções progressivas (15 m no próprio campo, 10 m cruzando o meio, 5 m no ataque) que saem do próprio campo e terminam no campo adversário, por 90 min",
  "Conduções Progressivas ao Terço Final": "Conduções progressivas (15/10/5 m por zona) que terminam no terço final vindas de fora dele, por 90 min",
  "1v1 Ofensivo no Terço Final": "Dribles tentados no último terço do campo (e % de certos)",
  "Passes Progressivos": "Passes que avançam o time em direção ao gol",
  "Passes para Terço Final": "Passes certos que chegam ao último terço do campo",
  "Passes Longos": "Passes longos certos",
  Distribuição: "Total de passes tentados",
  "Passes Recebidos": "Quantas vezes recebe a bola de companheiros",
  "Passes Chave": "Passes que resultam direto em finalização",
  "Passes para Área": "Passes certos para dentro da área",
  "Pré Assistências": "Passe anterior à assistência (total da temporada)",
  xA: "Assistências esperadas: qualidade das chances que cria (total da temporada)",
  Assistências: "Assistências na temporada",
  Cruzamentos: "Cruzamentos certos",
  "Toques na Área": "Toques na bola dentro da área adversária",
  Finalizações: "Finalizações tentadas",
  Gols: "Gols na temporada",
  "Gols e xG": "Gols na temporada",
  xG: "Gols esperados: qualidade das chances que finaliza (total da temporada)",
  Efetividade: "Finalizações certas por passe recebido",
  "Gols / toques na área": "Quantos gols saem a cada toque na área",
  "Ações Terminais": "Ações ofensivas que terminam a jogada",
  Ofensividade: "Ações ofensivas com a bola",
  Verticalidade: "Recepções de passes longos, ataque à profundidade",
  "Duelos Defensivos": "Duelos defensivos vencidos",
  "Duelos Vencidos": "Duelos vencidos no momento defensivo",
  "Duelos Aéreos": "Duelos aéreos vencidos",
  Aéreo: "Duelos aéreos vencidos",
  "Ações Defensivas e Recuperações": "Rebatidas, interceptações, bloqueios e recuperações somados",
  "Ações Defensivas Totais": "Duelos, rebatidas, interceptações e bloqueios somados",
  Rebatidas: "Cortes e rebatidas da área",
  Interceptações: "Passes adversários interceptados",
  Recuperações: "Bolas recuperadas",
  "Erros Totais": "Erros que levaram a chute ou gol (menos é melhor)",
  "Faltas por 90": "Faltas cometidas (menos é melhor)",
  "Faltas Sofridas": "Faltas recebidas dos adversários",
  "Ações sem Bola/90": "Ações do atleta sem a posse de bola",
};

/** Totais de temporada: o eixo mostra o acumulado, não o ritmo por 90 minutos. */
const TOTAL_KEYS = new Set(["Gols", "Gols e xG", "xG", "xA", "Assistências", "Pré Assistências", "Erros Totais"]);

export function isSeasonTotal(key: string): boolean {
  return TOTAL_KEYS.has(key);
}

export function statHint(key: string): string | undefined {
  return STAT_HINTS[key];
}
