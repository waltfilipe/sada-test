/**
 * Funções por posição (estrelas 1–5) — bloco `role_fit` gravado por
 * `scripts/build_role_fit.py`. Aqui só a apresentação: ordem, descrição e cor.
 * Mudou a definição de uma função? Edite o script (métricas) e a descrição abaixo juntos.
 */
export type RoleStar = 1 | 2 | 3 | 4 | 5;

export type RoleFitEntry = { r: string; st: RoleStar; pct: number };

export type RoleFitBlock = { fam: string; roles: RoleFitEntry[]; best: string };

/** O que cada função pede (tooltip na ficha e legenda no PDF). */
export const ROLE_INFO: Record<string, { desc: string; en: string; descEn: string }> = {
  "Zagueiro de saída": {
    desc: "Constrói curto e longo e conduz: passes progressivos, volume de passe e lançamentos.",
    en: "Ball-playing centre-back",
    descEn: "Builds short and long and carries: progressive passes, pass volume and long balls.",
  },
  Stopper: {
    desc: "Defende para a frente: duelos defensivos, recuperações e estilo agressivo.",
    en: "Stopper",
    descEn: "Defends forward: defensive duels, recoveries and an aggressive style.",
  },
  "Zagueiro posicional": {
    desc: "Protege a área: jogo aéreo, rebatidas e defesa por cobertura.",
    en: "Positional centre-back",
    descEn: "Protects the box: aerial play, clearances and covering defence.",
  },
  "Zagueiro posicional de saída": {
    desc: "Centro da linha de 3: aéreo forte e passe longo, com rebatidas.",
    en: "Positional ball-playing centre-back",
    descEn: "Centre of a back three: strong in the air and with long passing.",
  },
  "Zagueiro aberto": {
    desc: "Lado da linha de 3: conduz, progride com passe e ganha duelos.",
    en: "Wide centre-back",
    descEn: "Side of a back three: carries, progresses with passes and wins duels.",
  },
  "Lateral base": {
    desc: "Defende a área e lança: rebatidas, interceptações e passe longo, sem chegada à frente.",
    en: "Defensive full-back",
    descEn: "Defends the box and plays long: clearances, interceptions and long passing, little forward play.",
  },
  "Lateral de corredor": {
    desc: "Sobe e volta: conduções progressivas, duelos defensivos e chegada ao campo ofensivo.",
    en: "Wide full-back",
    descEn: "Up and down the flank: progressive carries, defensive duels and arrival in the attacking half.",
  },
  "Lateral por dentro": {
    desc: "Construtor puro: volume de passe curto, passes progressivos, poucos cruzamentos.",
    en: "Inverted full-back",
    descEn: "Pure builder: short pass volume, progressive passes and few crosses.",
  },
  Ala: {
    desc: "Joga aberto e cruza: cruzamentos, passes ao terço final e progressão.",
    en: "Wing-back",
    descEn: "Plays wide and crosses: crosses, passes into the final third and progression.",
  },
  "Lateral apoiador": {
    desc: "Ofensivo: 1v1, ações ofensivas e toques na área, pouco volume defensivo.",
    en: "Attacking full-back",
    descEn: "Attacking: 1v1s, offensive actions and box touches, low defensive volume.",
  },
  "Half-back": {
    desc: "Recua entre os zagueiros: jogo aéreo e passe longo.",
    en: "Half-back",
    descEn: "Drops between the centre-backs: aerial play and long passing.",
  },
  "Médio destruidor": {
    desc: "Recupera a bola: duelos defensivos e interceptações.",
    en: "Ball-winning midfielder",
    descEn: "Wins the ball back: defensive duels and interceptions.",
  },
  "Médio protetor": {
    desc: "Protege a área: rebatidas e aéreo, pouca construção e pouca chegada.",
    en: "Holding midfielder",
    descEn: "Shields the box: clearances and aerial play, little building or forward play.",
  },
  "Armador recuado": {
    desc: "Organiza de trás: alto volume de passe e passes progressivos, poucas ações ofensivas.",
    en: "Deep-lying playmaker",
    descEn: "Dictates from deep: high pass volume and progressive passes, few offensive actions.",
  },
  "Box-to-box": {
    desc: "Área a área: duelos defensivos, ações ofensivas e toques na área.",
    en: "Box-to-box",
    descEn: "Box to box: defensive duels, offensive actions and box touches.",
  },
  "Médio ofensivo": {
    desc: "Cria por dentro: passes-chave, passes criativos e 1v1.",
    en: "Attacking midfielder",
    descEn: "Creates centrally: key passes, creative passes and 1v1s.",
  },
  "Médio aberto": {
    desc: "Joga pelo lado: cruzamentos e ações ofensivas, menos defensivo.",
    en: "Wide midfielder",
    descEn: "Plays wide: crosses and offensive actions, less defensive.",
  },
  "Extremo aberto": {
    desc: "Pela linha: cruzamentos, drible e conduções progressivas.",
    en: "Touchline winger",
    descEn: "Hugs the line: crosses, dribbles and progressive carries.",
  },
  "Extremo central de habilidade": {
    desc: "Por dentro com a bola: drible e criação (passes-chave e criativos).",
    en: "Inside creative winger",
    descEn: "Inside on the ball: dribbling and creation (key and creative passes).",
  },
  "Extremo central de finalização": {
    desc: "Por dentro para finalizar: xG, drible e conduções para a área.",
    en: "Inside forward",
    descEn: "Inside to shoot: xG, dribbling and carries into the box.",
  },
  "Camisa 10": {
    desc: "Organizador: muito passe, passes-chave, pouca finalização e pouca condução.",
    en: "Number 10",
    descEn: "Playmaker: high pass volume and key passes, few shots and carries.",
  },
  "Meia-atacante": {
    desc: "Cria e finaliza: passes-chave, xG e finalizações, pouco drible.",
    en: "Attacking midfielder (goal threat)",
    descEn: "Creates and scores: key passes, xG and shots, little dribbling.",
  },
  "Falso 9": {
    desc: "Recua para criar: passes-chave, passes criativos e recebidos, pouca finalização.",
    en: "False 9",
    descEn: "Drops to create: key, creative and received passes, few shots.",
  },
  "Segundo atacante": {
    desc: "Finaliza e cria perto da área: finalizações, passes-chave e 1v1.",
    en: "Second striker",
    descEn: "Shoots and creates near the box: shots, key passes and 1v1s.",
  },
  "Atacante de sustentação": {
    desc: "Pivô: duelos aéreos e disputas com bola, segura para o time, pouca finalização.",
    en: "Target forward",
    descEn: "Hold-up: aerial duels and contested balls, low shot volume.",
  },
  "Atacante de ruptura": {
    desc: "Ataca o espaço: conduções progressivas, recebe lançamentos e dribla.",
    en: "Channel runner",
    descEn: "Attacks space: progressive carries, receives long balls and dribbles.",
  },
  "Camisa 9": {
    desc: "Homem de área: aéreo, efetividade e toques na área.",
    en: "Number 9",
    descEn: "Box striker: aerial play, finishing efficiency and box touches.",
  },
};

export function roleLabel(role: string, lang: "pt" | "en" = "pt"): string {
  return lang === "en" ? (ROLE_INFO[role]?.en ?? role) : role;
}

export function roleDesc(role: string, lang: "pt" | "en" = "pt"): string {
  const info = ROLE_INFO[role];
  if (!info) return "";
  return lang === "en" ? info.descEn : info.desc;
}

/** Funções ordenadas por encaixe (melhor primeiro). */
export function sortedRoles(block: RoleFitBlock | null | undefined): RoleFitEntry[] {
  if (!block?.roles?.length) return [];
  return [...block.roles].sort((a, b) => b.pct - a.pct);
}

export function bestRole(block: RoleFitBlock | null | undefined): RoleFitEntry | null {
  return sortedRoles(block)[0] ?? null;
}

/** Métrica de uma função: chave = rótulo do aspecto (" (ef)" = eficiência), nome curto. Espelha FAMILIES do build_role_fit.py. */
export type RoleTrait = readonly [key: string, label: string];

export const ROLE_TRAITS: Record<string, { up: readonly RoleTrait[]; down: readonly RoleTrait[] }> = {
  "Zagueiro de saída": { up: [["Passes Progressivos", "Passe progressivo"], ["Passes", "Volume de passe"], ["Passes Longos", "Passe longo"], ["Conduções Progressivas", "Condução progressiva"]], down: [] },
  "Stopper": { up: [["Duelos Defensivos", "Duelos defensivos"], ["Recuperações", "Recuperações"], ["Estilo de defesa", "Defesa agressiva"], ["Interceptações", "Interceptações"]], down: [] },
  "Zagueiro posicional": { up: [["Aéreo", "Jogo aéreo"], ["Rebatidas", "Rebatidas"], ["Aéreo (ef)", "Acerto aéreo"]], down: [["Estilo de defesa", "Defesa agressiva"]] },
  "Zagueiro posicional de saída": { up: [["Aéreo", "Jogo aéreo"], ["Passes Longos", "Passe longo"], ["Aéreo (ef)", "Acerto aéreo"], ["Rebatidas", "Rebatidas"]], down: [["Estilo de defesa", "Defesa agressiva"]] },
  "Zagueiro aberto": { up: [["Conduções Progressivas", "Condução progressiva"], ["Passes Progressivos", "Passe progressivo"], ["Duelos Defensivos", "Duelos defensivos"], ["Recuperações", "Recuperações"]], down: [] },
  "Lateral base": { up: [["Rebatidas", "Rebatidas"], ["Interceptações", "Interceptações"], ["Passes Longos", "Passe longo"], ["Tendência de Passe", "Passe direto"]], down: [["Altura", "Joga adiantado"], ["Ações Ofensivas", "Ações ofensivas"], ["Conduções Progressivas ao Terço Final", "Condução ao terço final"]] },
  "Lateral de corredor": { up: [["Conduções Progressivas", "Condução progressiva"], ["Duelos Defensivos", "Duelos defensivos"], ["Conduções Progressivas ao Campo Ofensivo", "Condução ao campo ofensivo"], ["Altura", "Joga adiantado"]], down: [] },
  "Lateral por dentro": { up: [["Passes", "Volume de passe"], ["Passes Progressivos", "Passe progressivo"], ["Passes Recebidos", "Passes recebidos"], ["Passes para Terço Final", "Passe ao terço final"]], down: [["Cruzamentos", "Cruzamentos"], ["Tendência de Passe", "Passe direto"], ["Abertura", "Joga aberto"]] },
  "Ala": { up: [["Cruzamentos", "Cruzamentos"], ["CPPA", "Cruzamento para a área"], ["Passes para Terço Final", "Passe ao terço final"], ["Abertura", "Joga aberto"]], down: [] },
  "Lateral apoiador": { up: [["1v1 - Ofensivo", "Drible 1v1"], ["Ações Ofensivas", "Ações ofensivas"], ["Toques na Área", "Toques na área"], ["1v1 Ofensivo no Terço Final", "1v1 no terço final"]], down: [["Ações Defensivas e Recuperações", "Volume defensivo"]] },
  "Half-back": { up: [["Duelos Aéreos", "Duelos aéreos"], ["Passes Longos", "Passe longo"], ["Passes Progressivos", "Passe progressivo"], ["Tendência de Passe", "Passe direto"]], down: [["Ações Ofensivas", "Ações ofensivas"]] },
  "Médio destruidor": { up: [["Duelos Defensivos", "Duelos defensivos"], ["Interceptações", "Interceptações"], ["Recuperações", "Recuperações"], ["Estilo de defesa", "Defesa agressiva"]], down: [] },
  "Médio protetor": { up: [["Rebatidas", "Rebatidas"], ["Duelos Aéreos", "Duelos aéreos"]], down: [["Ações Ofensivas", "Ações ofensivas"], ["Passes Longos", "Passe longo"], ["Toques na Área", "Toques na área"]] },
  "Armador recuado": { up: [["Passes", "Volume de passe"], ["Passes Progressivos", "Passe progressivo"], ["Passes Recebidos", "Passes recebidos"], ["Passes Longos", "Passe longo"]], down: [["Ações Ofensivas", "Ações ofensivas"], ["Toques na Área", "Toques na área"]] },
  "Box-to-box": { up: [["Duelos Defensivos", "Duelos defensivos"], ["Ações Ofensivas", "Ações ofensivas"], ["Toques na Área", "Toques na área"], ["Recuperações", "Recuperações"]], down: [] },
  "Médio ofensivo": { up: [["Passes Chave", "Passes-chave"], ["Passes Criativos", "Passes criativos"], ["1v1 - Ofensivo", "Drible 1v1"], ["Passes para Terço Final", "Passe ao terço final"]], down: [["Abertura", "Joga aberto"]] },
  "Médio aberto": { up: [["Cruzamentos", "Cruzamentos"], ["Ações Ofensivas", "Ações ofensivas"], ["Abertura", "Joga aberto"], ["Passes para Terço Final", "Passe ao terço final"]], down: [["Duelos Defensivos", "Duelos defensivos"], ["Interceptações", "Interceptações"]] },
  "Extremo aberto": { up: [["Cruzamentos", "Cruzamentos"], ["1v1 - Ofensivo", "Drible 1v1"], ["Conduções Progressivas", "Condução progressiva"], ["Abertura", "Joga aberto"]], down: [] },
  "Extremo central de habilidade": { up: [["1v1 - Ofensivo", "Drible 1v1"], ["Passes Criativos", "Passes criativos"], ["Passes Chave", "Passes-chave"], ["Disputas com Bola", "Disputas com bola"]], down: [["Abertura", "Joga aberto"], ["Passes", "Volume de passe"]] },
  "Extremo central de finalização": { up: [["xG", "xG"], ["1v1 - Ofensivo", "Drible 1v1"], ["Conduções para Área", "Condução para a área"], ["Finalizações", "Finalizações"]], down: [["Passes Chave", "Passes-chave"], ["Abertura", "Joga aberto"]] },
  "Camisa 10": { up: [["Passes", "Volume de passe"], ["Passes Chave", "Passes-chave"], ["Passes Criativos", "Passes criativos"], ["Passes Recebidos", "Passes recebidos"]], down: [["Finalizações", "Finalizações"], ["Conduções Progressivas", "Condução progressiva"], ["1v1 - Ofensivo", "Drible 1v1"]] },
  "Meia-atacante": { up: [["Passes Chave", "Passes-chave"], ["xG", "xG"], ["Finalizações", "Finalizações"], ["Pré Assistências e xA", "Pré-assistências e xA"]], down: [["1v1 - Ofensivo", "Drible 1v1"], ["Abertura", "Joga aberto"], ["Conduções para Área", "Condução para a área"]] },
  "Falso 9": { up: [["Passes Chave", "Passes-chave"], ["Passes Criativos", "Passes criativos"], ["Passes Recebidos", "Passes recebidos"], ["Pré Assistências e xA", "Pré-assistências e xA"]], down: [["Finalizações", "Finalizações"], ["xG", "xG"], ["Toques na Área", "Toques na área"]] },
  "Segundo atacante": { up: [["Finalizações", "Finalizações"], ["Passes Chave", "Passes-chave"], ["1v1 - Ofensivo", "Drible 1v1"], ["Passes Recebidos", "Passes recebidos"]], down: [["Recepção de Passes Longos", "Recebe em profundidade"], ["Conduções Progressivas", "Condução progressiva"], ["Duelos Aéreos", "Duelos aéreos"]] },
  "Atacante de sustentação": { up: [["Duelos Aéreos", "Duelos aéreos"], ["Disputas com Bola", "Disputas com bola"], ["Passes Recebidos", "Passes recebidos"], ["Aéreo (ef)", "Acerto aéreo"]], down: [["Finalizações", "Finalizações"], ["Conduções Progressivas", "Condução progressiva"], ["1v1 - Ofensivo", "Drible 1v1"]] },
  "Atacante de ruptura": { up: [["Conduções Progressivas", "Condução progressiva"], ["Recepção de Passes Longos", "Recebe em profundidade"], ["1v1 - Ofensivo", "Drible 1v1"], ["Conduções para Área", "Condução para a área"]], down: [["Passes Recebidos", "Passes recebidos"], ["Duelos Aéreos", "Duelos aéreos"]] },
  "Camisa 9": { up: [["Duelos Aéreos", "Duelos aéreos"], ["Efetividade", "Efetividade"], ["Toques na Área", "Toques na área"], ["Gols", "Gols"]], down: [["Conduções Progressivas", "Condução progressiva"]] },
};

const TRAIT_EN: Record<string, string> = {
  "Passe progressivo": "Progressive passes",
  "Volume de passe": "Passing volume",
  "Passe longo": "Long passes",
  "Condução progressiva": "Progressive carries",
  "Acerto no progressivo": "Progressive pass accuracy",
  "Acerto no longo": "Long pass accuracy",
  "Passe ao terço final": "Final-third passes",
  "Duelos defensivos": "Defensive duels",
  "Recuperações": "Recoveries",
  "Defesa agressiva": "Aggressive defending",
  "Interceptações": "Interceptions",
  "Acerto nos duelos": "Duel success",
  "Jogo aéreo": "Aerial play",
  "Rebatidas": "Clearances",
  "Acerto aéreo": "Aerial success",
  "Bloqueios": "Blocks",
  "Poucos erros": "Few errors",
  "Passe direto": "Direct passing",
  "Duelos aéreos": "Aerial duels",
  "Joga adiantado": "Plays high",
  "Ações ofensivas": "Attacking actions",
  "Condução ao terço final": "Carries into final third",
  "Condução ao campo ofensivo": "Carries into opp. half",
  "Passes recebidos": "Passes received",
  "Cruzamentos": "Crosses",
  "Acerto com bola": "Ball-duel success",
  "Joga aberto": "Plays wide",
  "Toques na área": "Box touches",
  "Cruzamento para a área": "Crosses into the box",
  "Acerto no cruzamento": "Cross accuracy",
  "Passes-chave": "Key passes",
  "Drible 1v1": "1v1 dribbles",
  "1v1 no terço final": "Final-third 1v1",
  "Finalizações": "Shots",
  "Volume defensivo": "Defensive volume",
  "Passes criativos": "Creative passes",
  "Pré-assistências e xA": "Pre-assists and xA",
  "Disputas com bola": "Ball duels",
  "xG": "xG",
  "Condução para a área": "Carries into the box",
  "Acerto no drible": "Dribble success",
  "Recebe em profundidade": "Receives in behind",
  "Efetividade": "Finishing efficiency",
  "Gols": "Goals",
  "% de toques na área": "% box touches"
};

export function traitLabel(label: string, lang: "pt" | "en" = "pt"): string {
  return lang === "en" ? (TRAIT_EN[label] ?? label) : label;
}
