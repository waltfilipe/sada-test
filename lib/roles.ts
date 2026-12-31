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
