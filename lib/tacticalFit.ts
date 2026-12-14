import type { ReportLang } from "@/lib/reportI18n";

/** Encaixe tático do PDF: esquemas e funções indicados a partir do perfil e dos percentis do atleta.
 *
 *  Modelo em duas camadas:
 *  1) funções (roles) com os nomes das funções com bola do Football Manager 27 (PT traduzido,
 *     `fm` = nome oficial em inglês) — pontuadas por afinidade de perfil,
 *     percentis por bloco, percentis por aspecto (chave PT estável) e GPS;
 *  2) cada slot de cada esquema lista as funções que cabem nele — o card mostra a função
 *     em que o atleta renderia melhor NAQUELE desenho (o nome muda por esquema).
 *
 *  Funções com `gate` são adaptações de posição (lateral → zagueiro de lado, extremo → ala,
 *  volante → zagueiro...): só entram quando os dados/altura sustentam, e aparecem no máximo
 *  uma vez entre os esquemas e uma entre as funções. `move` é o movimento típico da função
 *  (delta no campinho, lado direito, y negativo = para frente) — vira seta no card.
 *  Cada slot tem também um tipo de vaga (`oop`) e o card indica a função SEM bola do FM27
 *  (OOP_ROLES) de maior leitura — pressão, cobertura, proteção ou "saída" para o contra-ataque. */

export type Trait = "defensivos" | "aereo" | "passes" | "dribles" | "finais" | "ofensividade" | "finalizacao" | "eficiencia";
export type XY = [number, number];
type Pair = { pt: string; en: string };
type FormationKey = "4-3-3" | "4-2-3-1" | "4-4-2" | "3-5-2" | "3-4-3" | "4-1-2-1-2" | "3-4-2-1";
type PhysKey = "speed" | "rep" | "vol";
type Weights = Partial<Record<Trait, number>>;
type PhysWeights = Partial<Record<PhysKey, number>>;
/** [trecho do aspecto PT (sem acento), peso] */
type MetricWeight = [string, number];

type GateCtx = {
  t: (trait: Trait) => number;
  m: (pattern: string) => number | null;
  share: (profile: string) => number;
  height: number | null;
  phys: PhysWeights;
};

/** Pontos 0–100 (x: esquerda→direita, y: ataque em cima). O primeiro é o goleiro. */
const BACK4: XY[] = [[13, 73], [37, 78], [63, 78], [87, 73]];
const BACK3: XY[] = [[25, 77], [50, 80], [75, 77]];
const GK: XY = [50, 93];
export const FORMATIONS: Record<FormationKey, XY[]> = {
  "4-3-3": [GK, ...BACK4, [50, 60], [30, 47], [70, 47], [15, 22], [50, 14], [85, 22]],
  "4-2-3-1": [GK, ...BACK4, [37, 60], [63, 60], [15, 36], [50, 38], [85, 36], [50, 15]],
  "4-4-2": [GK, ...BACK4, [13, 52], [38, 55], [62, 55], [87, 52], [38, 17], [62, 17]],
  "3-5-2": [GK, ...BACK3, [10, 50], [90, 50], [50, 60], [32, 46], [68, 46], [38, 17], [62, 17]],
  "3-4-3": [GK, ...BACK3, [10, 52], [90, 52], [38, 54], [62, 54], [17, 22], [50, 14], [83, 22]],
  "4-1-2-1-2": [GK, ...BACK4, [50, 62], [28, 49], [72, 49], [50, 35], [38, 15], [62, 15]],
  "3-4-2-1": [GK, ...BACK3, [10, 53], [90, 53], [38, 56], [62, 56], [30, 33], [70, 33], [50, 14]],
};

type RoleDef = {
  key: string;
  /** Nome oficial da função com bola no FM27 (inglês). */
  fm: string;
  name: Pair;
  blurb: Pair;
  /** Arquétipo do site que reforça esta função (rótulo PT). */
  profile?: string;
  traits: Weights;
  metrics?: MetricWeight[];
  phys?: PhysWeights;
  /** Movimento típico (delta no campinho). */
  move?: XY;
  /** Rótulo curto do movimento, para a legenda da seta. */
  moveLabel?: Pair;
  /** Adaptação de posição: só entra quando o critério passa. */
  gate?: (c: GateCtx) => boolean;
  /** Por que a adaptação faz sentido (vai para a síntese e o card). */
  reason?: Pair;
};

type SchemeDef = {
  formation: FormationKey;
  /** Rótulo do slot dentro do desenho ("Pivô único", "Interior do losango"...). */
  tag: Pair;
  /** Funções que esse slot oferece — o card usa a de maior encaixe do atleta. */
  roles: string[];
  /** Tipo de vaga para a função sem bola (FM27). */
  oop: OopKind;
  at: XY;
  why: Pair;
  need: Weights;
  phys?: PhysWeights;
};

type FamilyDef = { roles: RoleDef[]; schemes: SchemeDef[]; mirror: boolean };

/** Vagas do FM27 para a fase sem bola. */
type OopKind = "cb" | "wcb" | "fb" | "wb" | "dm" | "cm" | "am" | "w" | "wm" | "st";
type OopDef = {
  key: string;
  kinds: OopKind[];
  fm: string;
  name: Pair;
  blurb: Pair;
  traits: Weights;
  metrics?: MetricWeight[];
  phys?: PhysWeights;
};

const p = (pt: string, en: string): Pair => ({ pt, en });

const FAMILIES: Record<string, FamilyDef> = {
  zagueiros: {
    mirror: true,
    roles: [
      {
        key: "construtor",
        fm: "Ball-Playing Centre-Back",
        profile: "Construtor",
        name: p("Zagueiro construtor", "Ball-Playing Centre-Back"),
        blurb: p("Defende normal, mas busca o passe que quebra linhas para o meio e o ataque", "Defends normally but looks for line-breaking passes into midfield and attack"),
        traits: { passes: 0.5, defensivos: 0.2, dribles: 0.3 },
        metrics: [["passes progressivos", 0.4], ["passes para terco final", 0.3], ["progress", 0.3]],
        move: [0, -15],
        moveLabel: p("Avança conduzindo", "Steps in with the ball"),
      },
      {
        key: "zagueiro",
        fm: "Centre-Back",
        profile: "Combativo",
        name: p("Zagueiro", "Centre-Back"),
        blurb: p("Passe simples e seguro: mantém a estrutura sem arriscar", "Simple, safe passing: keeps the shape without big risks"),
        traits: { defensivos: 0.5, passes: 0.25, aereo: 0.25 },
        metrics: [["eficiencia defensiva", 0.4], ["acoes defensivas", 0.3], ["distribuicao", 0.3]],
      },
      {
        key: "area",
        fm: "No-Nonsense Centre-Back",
        profile: "Defensor de Área",
        name: p("Zagueiro de segurança", "No-Nonsense Centre-Back"),
        blurb: p("Afasta o perigo primeiro e evita o passe arriscado na saída", "Clears danger first and avoids risky passing out of the back"),
        traits: { aereo: 0.5, defensivos: 0.5 },
        metrics: [["aereo", 0.45], ["eficiencia defensiva", 0.3], ["acoes defensivas", 0.25]],
      },
      {
        key: "avancado",
        fm: "Advanced Centre-Back",
        profile: "Construtor",
        name: p("Zagueiro que avança", "Advanced Centre-Back"),
        blurb: p("Sai da linha de defesa para o meio e vira mais uma opção de passe", "Steps out of the back line into midfield as an extra passing option"),
        traits: { passes: 0.4, defensivos: 0.3, dribles: 0.3 },
        metrics: [["passes longos", 0.3], ["progress", 0.4], ["passes progressivos", 0.3]],
        move: [0, -16],
        moveLabel: p("Pisa no meio-campo", "Steps into midfield"),
      },
      {
        key: "lado",
        fm: "Wide Centre-Back",
        profile: "Combativo",
        name: p("Zagueiro de lado", "Wide Centre-Back"),
        blurb: p("Lateral do trio: abre para dar ângulo à saída e cobre o corredor", "Outer man of the three: spreads wide to open build-up angles"),
        traits: { defensivos: 0.45, dribles: 0.25, passes: 0.3 },
        metrics: [["duelos defensivos", 0.4], ["progress", 0.3], ["acoes defensivas", 0.3]],
        phys: { speed: 0.3, rep: 0.2 },
        move: [9, -12],
        moveLabel: p("Abre para a saída", "Spreads wide in build-up"),
      },
      {
        key: "ultrapassa",
        fm: "Overlapping Centre-Back",
        profile: "Combativo",
        name: p("Zagueiro que ultrapassa", "Overlapping Centre-Back"),
        blurb: p("Lateral do trio que passa por fora do ala e chega ao último terço", "Outer man of the three who runs wide past the wing-back"),
        traits: { dribles: 0.4, ofensividade: 0.3, defensivos: 0.3 },
        metrics: [["progress", 0.4], ["cruzamentos", 0.3], ["1v1", 0.3]],
        phys: { speed: 0.3, rep: 0.3 },
        move: [12, -24],
        moveLabel: p("Passa por fora do ala", "Overlaps the wing-back"),
      },
      {
        key: "volante_zag",
        fm: "Defensive Midfielder",
        name: p("Volante", "Defensive Midfielder"),
        blurb: p("Adianta-se para o meio: leva a qualidade de passe para a frente da zaga", "Steps up into midfield: takes his passing range in front of the defence"),
        traits: { passes: 0.5, defensivos: 0.3, dribles: 0.2 },
        metrics: [["passes progressivos", 0.35], ["passes longos", 0.3], ["progress", 0.35]],
        move: [0, -12],
        moveLabel: p("Pisa no meio com bola", "Steps into midfield on the ball"),
        gate: (c) => c.t("passes") >= 68 && c.t("dribles") >= 55 && c.share("Construtor") >= 35,
        reason: p("passe e condução acima da posição sustentam a função à frente da zaga", "passing and carrying above the position support the role in front of the defence"),
      },
    ],
    schemes: [
      {
        formation: "4-3-3",
        tag: p("Lado da zaga", "Side of the back four"),
        roles: ["construtor", "zagueiro", "area", "avancado"],
        oop: "cb",
        at: [63, 78],
        why: p("Linha alta e saída curta: pede passe vertical e cobertura", "High line and short build-up: needs vertical passing and cover"),
        need: { passes: 0.45, defensivos: 0.35, dribles: 0.2 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Zaga atrás do duplo pivô", "Back line behind the double pivot"),
        roles: ["area", "zagueiro", "construtor"],
        oop: "cb",
        at: [63, 78],
        why: p("Bloco médio compacto: protege a área e vence no alto", "Compact mid-block: protects the box and wins in the air"),
        need: { defensivos: 0.5, aereo: 0.5 },
      },
      {
        formation: "4-4-2",
        tag: p("Dupla de zaga", "Centre-back pair"),
        roles: ["zagueiro", "area"],
        oop: "cb",
        at: [62, 78],
        why: p("Duas linhas de quatro: antecipa e duela perto da área", "Two banks of four: anticipates and duels near the box"),
        need: { defensivos: 0.6, aereo: 0.4 },
      },
      {
        formation: "3-5-2",
        tag: p("Homem central do trio", "Central man of the back three"),
        roles: ["avancado", "construtor", "area"],
        oop: "cb",
        at: [50, 80],
        why: p("Central dos três: organiza a saída e cobre os companheiros", "Middle of three: organises build-up and covers team-mates"),
        need: { passes: 0.45, defensivos: 0.35, dribles: 0.2 },
      },
      {
        formation: "3-5-2",
        tag: p("Zagueiro de lado do trio", "Wide centre-back of the three"),
        roles: ["lado", "ultrapassa"],
        oop: "wcb",
        at: [75, 77],
        why: p("Cobre o corredor, sai para o duelo e apoia o ala", "Covers the channel, steps out to duel and supports the wing-back"),
        need: { defensivos: 0.5, dribles: 0.2, passes: 0.3 },
        phys: { speed: 0.2, rep: 0.2 },
      },
      {
        formation: "3-4-3",
        tag: p("Zagueiro de lado do trio", "Wide centre-back of the three"),
        roles: ["lado", "ultrapassa"],
        oop: "wcb",
        at: [75, 77],
        why: p("Sai para duelar e acompanha o extremo adversário", "Steps out to duel and tracks the opposing wide man"),
        need: { defensivos: 0.5, dribles: 0.2, passes: 0.3 },
        phys: { speed: 0.2, rep: 0.2 },
      },
      {
        formation: "3-4-2-1",
        tag: p("Zagueiro de lado do trio", "Wide centre-back of the three"),
        roles: ["lado", "ultrapassa"],
        oop: "wcb",
        at: [75, 77],
        why: p("Cobre o corredor e inicia a saída pelo lado", "Covers the channel and starts the build-up wide"),
        need: { defensivos: 0.45, dribles: 0.2, passes: 0.35 },
        phys: { speed: 0.2, rep: 0.2 },
      },
      {
        formation: "4-1-2-1-2",
        tag: p("Zaga do losango", "Back line in the diamond"),
        roles: ["area", "zagueiro", "construtor"],
        oop: "cb",
        at: [63, 78],
        why: p("Sem amplitude própria: a zaga precisa vencer 1v1 e o jogo aéreo", "With no natural width the back line must win duels and aerials"),
        need: { defensivos: 0.5, aereo: 0.5 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Adaptação · duplo pivô", "Adaptation · double pivot"),
        roles: ["volante_zag"],
        oop: "dm",
        at: [63, 60],
        why: p("Volante que vem da zaga: dá o primeiro passe e protege a linha de quatro", "A midfielder from the back line: plays the first pass and screens the back four"),
        need: { passes: 0.55, defensivos: 0.45 },
      },
      {
        formation: "4-3-3",
        tag: p("Adaptação · pivô único", "Adaptation · single pivot"),
        roles: ["volante_zag"],
        oop: "dm",
        at: [50, 60],
        why: p("Pivô de origem defensiva: cobre a zaga e distribui de frente para o jogo", "A defensive-origin pivot: covers the back line and distributes facing play"),
        need: { passes: 0.5, defensivos: 0.5 },
      },
    ],
  },
  laterais: {
    mirror: true,
    roles: [
      {
        key: "ala",
        fm: "Advanced Wing-Back",
        profile: "Ofensivo",
        name: p("Ala avançado", "Advanced Wing-Back"),
        blurb: p("Joga muito alto e aberto, quase como ponta", "Plays very high and wide, almost as a winger"),
        traits: { finais: 0.3, ofensividade: 0.3, dribles: 0.25, defensivos: 0.15 },
        metrics: [["cruzamentos", 0.4], ["1v1", 0.3], ["progress", 0.3]],
        phys: { rep: 0.4, vol: 0.3 },
        move: [0, -30],
        moveLabel: p("Joga na linha do ataque", "Plays up in the front line"),
      },
      {
        key: "apoio",
        fm: "Wing-Back",
        profile: "Híbrido",
        name: p("Ala", "Wing-Back"),
        blurb: p("Sobe para apoiar e cruzar, depois recompõe", "Pushes up to support and cross, then recovers"),
        traits: { defensivos: 0.3, finais: 0.3, ofensividade: 0.2, passes: 0.2 },
        metrics: [["cruzamentos", 0.35], ["acoes defensivas", 0.35], ["passes progressivos", 0.3]],
        phys: { rep: 0.2, vol: 0.2 },
        move: [2, -24],
        moveLabel: p("Sobe para cruzar", "Pushes up to cross"),
      },
      {
        key: "marcacao",
        fm: "Full-Back",
        profile: "Defensivo",
        name: p("Lateral", "Full-Back"),
        blurb: p("Dá amplitude e apoia por trás, sem disparar ao ataque", "Keeps width and supports from behind rather than bombing forward"),
        traits: { defensivos: 0.65, passes: 0.2, dribles: 0.15 },
        metrics: [["duelos defensivos", 0.4], ["acoes defensivas", 0.4], ["eficiencia defensiva", 0.2]],
      },
      {
        key: "dentro_fb",
        fm: "Inside Full-Back",
        profile: "Defensivo",
        name: p("Lateral por dentro", "Inside Full-Back"),
        blurb: p("Fecha ao lado dos zagueiros na saída e forma a linha de três", "Tucks in beside the centre-backs in build-up to form a back three"),
        traits: { defensivos: 0.5, passes: 0.4, aereo: 0.1 },
        metrics: [["duelos defensivos", 0.35], ["distribuicao", 0.35], ["eficiencia defensiva", 0.3]],
        move: [-14, 3],
        moveLabel: p("Fecha como terceiro zagueiro", "Tucks in as a third centre-back"),
      },
      {
        key: "invertido",
        fm: "Inside Wing-Back",
        profile: "Construtor",
        name: p("Ala por dentro", "Inside Wing-Back"),
        blurb: p("Entra no meio-campo com bola: mais um passador e proteção contra o contra-ataque", "Moves into midfield: an extra passer and cover against counters"),
        traits: { passes: 0.55, dribles: 0.2, defensivos: 0.25 },
        metrics: [["passes progressivos", 0.35], ["distribuicao", 0.35], ["disputas com bola", 0.3]],
        move: [-24, -14],
        moveLabel: p("Entra como volante", "Steps in as a midfielder"),
      },
      {
        key: "armador_wb",
        fm: "Playmaking Wing-Back",
        profile: "Construtor",
        name: p("Ala armador", "Playmaking Wing-Back"),
        blurb: p("Vem de fora para dentro e dita o jogo como criador", "Drifts inside from wide to dictate play as a creator"),
        traits: { passes: 0.4, finais: 0.4, dribles: 0.2 },
        metrics: [["passes chave", 0.35], ["passes progressivos", 0.35], ["pre assist", 0.3]],
        move: [-18, -16],
        moveLabel: p("Vem por dentro para criar", "Comes inside to create"),
      },
      {
        key: "zag_lado",
        fm: "Wide Centre-Back",
        profile: "Defensivo",
        name: p("Zagueiro de lado", "Wide Centre-Back"),
        blurb: p("Fecha a linha de três pelo lado: marca o corredor e cobre o ala", "Closes the back three on the side: marks the channel and covers the wing-back"),
        traits: { defensivos: 0.75, passes: 0.25 },
        metrics: [["duelos defensivos", 0.35], ["aereo", 0.35], ["eficiencia defensiva", 0.3]],
        phys: { speed: 0.2 },
        move: [10, -10],
        moveLabel: p("Sai para o corredor", "Steps out to the channel"),
        gate: (c) => c.t("defensivos") >= 62 && (c.share("Defensivo") >= 30 || (c.m("aereo") ?? 0) >= 55) && (c.height == null || c.height >= 176),
        reason: p("a força defensiva e o duelo permitem fechar a linha de três pelo lado", "his defending and duelling let him close the back three on the side"),
      },
      {
        key: "ponta",
        fm: "Winger",
        profile: "Ofensivo",
        name: p("Ponta", "Winger"),
        blurb: p("Adiantado para a linha de ataque: leva o drible e o cruzamento para mais perto da área", "Pushed up into the front line: takes his dribbling and crossing closer to goal"),
        traits: { dribles: 0.4, finais: 0.35, ofensividade: 0.25 },
        metrics: [["1v1", 0.4], ["cruzamentos", 0.3], ["progress", 0.3]],
        phys: { speed: 0.3 },
        move: [2, -12],
        moveLabel: p("Ataca a linha de fundo", "Attacks the byline"),
        gate: (c) => c.t("dribles") >= 62 && (c.t("finais") >= 58 || c.t("ofensividade") >= 58),
        reason: p("drible e chegada ao terço final de ponta", "winger-level dribbling and final-third presence"),
      },
    ],
    schemes: [
      {
        formation: "4-3-3",
        tag: p("Lateral do corredor", "Flank full-back"),
        roles: ["apoio", "invertido", "ala", "armador_wb", "dentro_fb"],
        oop: "fb",
        at: [87, 73],
        why: p("Com o trio de meio cobrindo, pode ultrapassar ou fechar por dentro", "With the midfield three covering, he can overlap or tuck inside"),
        need: { ofensividade: 0.3, finais: 0.3, dribles: 0.2, defensivos: 0.2 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Lateral do corredor", "Flank full-back"),
        roles: ["invertido", "apoio", "marcacao", "dentro_fb", "armador_wb"],
        oop: "fb",
        at: [87, 73],
        why: p("Com o duplo pivô, pode virar meia na saída e liberar o ponta", "With the double pivot he can become a midfielder in build-up and free the winger"),
        need: { passes: 0.45, defensivos: 0.3, dribles: 0.25 },
      },
      {
        formation: "4-4-2",
        tag: p("Lateral de linha de quatro", "Full-back in a flat four"),
        roles: ["marcacao", "apoio", "dentro_fb"],
        oop: "fb",
        at: [87, 73],
        why: p("Cobre o corredor e fecha o meia aberto adversário", "Covers the flank and shuts down the opposing wide midfielder"),
        need: { defensivos: 0.6, passes: 0.2, ofensividade: 0.2 },
      },
      {
        formation: "3-5-2",
        tag: p("Ala", "Wing-back"),
        roles: ["ala", "apoio", "armador_wb"],
        oop: "wb",
        at: [90, 50],
        why: p("Defende como lateral e ataca como ponta: pede motor e cruzamento", "Defends like a full-back, attacks like a winger: needs engine and crossing"),
        need: { finais: 0.3, ofensividade: 0.25, defensivos: 0.3, dribles: 0.15 },
        phys: { rep: 0.35, vol: 0.3 },
      },
      {
        formation: "3-4-3",
        tag: p("Ala", "Wing-back"),
        roles: ["ala", "apoio", "armador_wb"],
        oop: "wb",
        at: [90, 52],
        why: p("Único dono do corredor com três zagueiros atrás", "Sole owner of the flank with three centre-backs behind"),
        need: { finais: 0.3, ofensividade: 0.25, defensivos: 0.3, dribles: 0.15 },
        phys: { rep: 0.35, vol: 0.3 },
      },
      {
        formation: "3-4-2-1",
        tag: p("Ala", "Wing-back"),
        roles: ["ala", "apoio", "armador_wb"],
        oop: "wb",
        at: [90, 53],
        why: p("Amplitude do time: corre o corredor para alimentar os dois meias", "The team's width: runs the flank to feed the two playmakers"),
        need: { finais: 0.35, ofensividade: 0.25, defensivos: 0.25, dribles: 0.15 },
        phys: { rep: 0.4, vol: 0.3 },
      },
      {
        formation: "4-1-2-1-2",
        tag: p("Único corredor do time", "The team's only width"),
        roles: ["ala", "apoio", "armador_wb"],
        oop: "fb",
        at: [87, 73],
        why: p("Sem pontas, o lateral é a amplitude: pede motor e cruzamento", "With no wingers the full-back is the width: needs engine and crossing"),
        need: { finais: 0.3, ofensividade: 0.25, defensivos: 0.25, dribles: 0.2 },
        phys: { vol: 0.4, rep: 0.3 },
      },
      {
        formation: "3-5-2",
        tag: p("Adaptação · zaga de três", "Adaptation · back three"),
        roles: ["zag_lado"],
        oop: "wcb",
        at: [75, 77],
        why: p("Zagueiro pelo lado do trio: usa a marcação de lateral num corredor mais curto", "Wide centre-back of the three: uses full-back marking over a shorter channel"),
        need: { defensivos: 0.7, passes: 0.3 },
      },
      {
        formation: "3-4-3",
        tag: p("Adaptação · zaga de três", "Adaptation · back three"),
        roles: ["zag_lado"],
        oop: "wcb",
        at: [75, 77],
        why: p("Fecha a linha de três e cobre as subidas do ala", "Closes the back three and covers the wing-back's runs"),
        need: { defensivos: 0.7, passes: 0.3 },
      },
      {
        formation: "4-3-3",
        tag: p("Adaptação · ponta", "Adaptation · winger"),
        roles: ["ponta"],
        oop: "w",
        at: [85, 22],
        why: p("Adiantado para o trio de ataque: drible e cruzamento perto da área", "Pushed into the front three: dribbling and crossing near the box"),
        need: { dribles: 0.45, finais: 0.35, ofensividade: 0.2 },
        phys: { speed: 0.2 },
      },
      {
        formation: "4-4-2",
        tag: p("Adaptação · meia aberto", "Adaptation · wide midfielder"),
        roles: ["ponta"],
        oop: "wm",
        at: [87, 52],
        why: p("Uma linha à frente: ataca o corredor e ainda volta para compor", "One line further up: attacks the flank and still tracks back"),
        need: { dribles: 0.35, finais: 0.3, defensivos: 0.2, ofensividade: 0.15 },
      },
    ],
  },
  "meio-campistas": {
    mirror: false,
    roles: [
      {
        key: "contencao",
        fm: "Defensive Midfielder",
        profile: "Contenção",
        name: p("Volante", "Defensive Midfielder"),
        blurb: p("Fixa-se à frente da zaga, joga simples e guarda o contra-ataque", "Sits in front of the defence, keeps it simple and guards against counters"),
        traits: { defensivos: 0.65, passes: 0.35 },
        metrics: [["acoes defensivas", 0.45], ["eficiencia defensiva", 0.3], ["distribuicao", 0.25]],
        move: [15, 5],
        moveLabel: p("Cobre o lado da bola", "Covers the ball side"),
      },
      {
        key: "saida3",
        fm: "Half Back",
        profile: "Construtor",
        name: p("Volante entre zagueiros", "Half Back"),
        blurb: p("Baixa entre os zagueiros na saída e forma linha de três com bola", "Drops between the centre-backs in build-up to form a back three"),
        traits: { passes: 0.55, defensivos: 0.45 },
        metrics: [["passes longos", 0.35], ["distribuicao", 0.35], ["acoes defensivas", 0.3]],
        move: [0, 16],
        moveLabel: p("Baixa entre os zagueiros", "Drops between the centre-backs"),
      },
      {
        key: "regista",
        fm: "Deep-Lying Playmaker",
        profile: "Construtor",
        name: p("Armador recuado", "Deep-Lying Playmaker"),
        blurb: p("Joga baixo e começa as jogadas com passe curto e lançamento", "Sits deep and starts attacks with short and long passes"),
        traits: { passes: 0.65, finais: 0.15, defensivos: 0.2 },
        metrics: [["passes longos", 0.4], ["distribuicao", 0.35], ["passes progressivos", 0.25]],
        move: [-16, 4],
        moveLabel: p("Abre para receber da zaga", "Drifts wide to receive from the back"),
      },
      {
        key: "segundo",
        fm: "Central Midfielder",
        profile: "Híbrido",
        name: p("Meio-campista", "Central Midfielder"),
        blurb: p("Completo: passa, apoia o ataque e volta para compor", "All-round: passes, supports attacks and gets back"),
        traits: { defensivos: 0.35, passes: 0.25, dribles: 0.2, ofensividade: 0.2 },
        metrics: [["progress", 0.35], ["acoes defensivas", 0.35], ["disputas com bola", 0.3]],
        move: [0, -18],
        moveLabel: p("Sai da base para chegar", "Breaks forward from the base"),
      },
      {
        key: "b2b",
        fm: "Box-To-Box Midfielder",
        profile: "Box-to-box",
        name: p("Box-to-box", "Box-To-Box Midfielder"),
        blurb: p("Sobe e desce o campo: chega ao ataque e volta para recuperar", "Runs up and down: joins attacks and recovers"),
        traits: { defensivos: 0.3, ofensividade: 0.25, dribles: 0.2, passes: 0.15, finais: 0.1 },
        metrics: [["finalizacoes", 0.3], ["acoes defensivas", 0.35], ["progress", 0.35]],
        phys: { vol: 0.4, rep: 0.3 },
        move: [0, -26],
        moveLabel: p("Pisa na área", "Arrives in the box"),
      },
      {
        key: "b2bpm",
        fm: "Box-To-Box Playmaker",
        profile: "Construtor",
        name: p("Box-to-box armador", "Box-To-Box Playmaker"),
        blurb: p("Parte da base, sobe para criar e volta para a cobertura", "Starts deep, moves up to create, then gets back"),
        traits: { passes: 0.35, ofensividade: 0.25, defensivos: 0.2, dribles: 0.2 },
        metrics: [["passes progressivos", 0.35], ["progress", 0.35], ["passes chave", 0.3]],
        phys: { vol: 0.3 },
        move: [0, -22],
        moveLabel: p("Sobe da base para criar", "Moves up from deep to create"),
      },
      {
        key: "mezzala",
        fm: "Channel Midfielder",
        profile: "Híbrido",
        name: p("Meia de corredor", "Channel Midfielder"),
        blurb: p("Ataca o corredor entre lateral e zagueiro para receber", "Runs into the channels and half-spaces to receive"),
        traits: { dribles: 0.3, finais: 0.3, passes: 0.25, ofensividade: 0.15 },
        metrics: [["1v1", 0.35], ["passes chave", 0.35], ["progress", 0.3]],
        move: [9, -19],
        moveLabel: p("Ataca o half-space", "Attacks the half-space"),
      },
      {
        key: "mp",
        fm: "Midfield Playmaker",
        profile: "Construtor",
        name: p("Armador de meio-campo", "Midfield Playmaker"),
        blurb: p("Recua para buscar, gira e dá o passe para a frente: o elo criativo", "Drops to collect, turns and plays forward: the creative link"),
        traits: { passes: 0.5, dribles: 0.3, finais: 0.2 },
        metrics: [["passes progressivos", 0.35], ["distribuicao", 0.35], ["disputas com bola", 0.3]],
        move: [0, 9],
        moveLabel: p("Recua para receber e girar", "Drops to receive and turn"),
      },
      {
        key: "armador",
        fm: "Advanced Playmaker",
        profile: "Construtor",
        name: p("Armador avançado", "Advanced Playmaker"),
        blurb: p("Acha espaço entre linhas e dá o último passe para quem infiltra", "Finds space between the lines and plays the final pass for runners"),
        traits: { finais: 0.5, passes: 0.35, dribles: 0.15 },
        metrics: [["passes chave", 0.4], ["pre assist", 0.35], ["passes criativos", 0.25]],
      },
      {
        key: "meia_ataque",
        fm: "Attacking Midfielder",
        profile: "Híbrido",
        name: p("Meia-atacante", "Attacking Midfielder"),
        blurb: p("Entre linhas: cria e chega à área para finalizar", "Between the lines: creates and arrives in the box to shoot"),
        traits: { ofensividade: 0.4, finais: 0.25, dribles: 0.2, passes: 0.15 },
        metrics: [["finalizacoes", 0.45], ["ofensividade", 0.3], ["1v1", 0.25]],
        move: [0, -16],
        moveLabel: p("Infiltra na área", "Runs into the box"),
      },
      {
        key: "livre",
        fm: "Free Role",
        profile: "Construtor",
        name: p("Função livre", "Free Role"),
        blurb: p("Circula onde houver espaço para criar, sem posição fixa", "Roams wherever space appears to create, without a fixed position"),
        traits: { finais: 0.35, dribles: 0.35, passes: 0.3 },
        metrics: [["passes chave", 0.35], ["1v1", 0.35], ["progress", 0.3]],
        move: [-14, -6],
        moveLabel: p("Circula atrás do espaço", "Roams into space"),
      },
      {
        key: "zag_mc",
        fm: "Centre-Back",
        profile: "Contenção",
        name: p("Zagueiro", "Centre-Back"),
        blurb: p("Recua para a linha defensiva: leva o duelo, o jogo aéreo e o passe do meio para a zaga", "Drops into the back line: brings his duelling, aerial game and midfield passing"),
        traits: { defensivos: 0.6, passes: 0.25, aereo: 0.15 },
        metrics: [["aereo", 0.35], ["duelos defensivos", 0.35], ["eficiencia defensiva", 0.3]],
        move: [0, -14],
        moveLabel: p("Sai jogando para o meio", "Steps into midfield on the ball"),
        gate: (c) => {
          const air = c.m("aereo") ?? 0;
          const duels = c.m("duelos defensivos") ?? 0;
          const tall = c.height != null && c.height > 0 ? c.height >= 183 : air >= 75;
          return tall && air >= 60 && (c.t("defensivos") >= 55 || duels >= 65);
        },
        reason: p("estatura, jogo aéreo e duelo de zagueiro", "centre-back height, aerial game and duelling"),
      },
    ],
    schemes: [
      {
        formation: "4-3-3",
        tag: p("Pivô único", "Single pivot"),
        roles: ["contencao", "saida3", "regista"],
        oop: "dm",
        at: [50, 60],
        why: p("Protege a zaga sozinho: recupera, cobre e dá o primeiro passe", "Shields the back line alone: recovers, covers and plays the first pass"),
        need: { defensivos: 0.55, passes: 0.45 },
      },
      {
        formation: "4-3-3",
        tag: p("Interior", "Inside midfielder"),
        roles: ["mezzala", "b2b", "segundo", "mp"],
        oop: "cm",
        at: [70, 47],
        why: p("Pisa na área e fecha o meio nas duas fases", "Gets into the box and shuts the middle in both phases"),
        need: { dribles: 0.25, ofensividade: 0.3, defensivos: 0.25, finais: 0.2 },
        phys: { vol: 0.4, rep: 0.2 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Duplo pivô", "Double pivot"),
        roles: ["contencao", "regista", "b2b", "b2bpm", "saida3"],
        oop: "dm",
        at: [63, 60],
        why: p("Dupla à frente da zaga: um segura, o outro distribui", "Pair in front of the defence: one holds, the other distributes"),
        need: { defensivos: 0.5, passes: 0.5 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Meia entre linhas (10)", "Number 10 between the lines"),
        roles: ["armador", "meia_ataque", "livre"],
        oop: "am",
        at: [50, 38],
        why: p("Atrás do 9: cria, associa e finaliza", "Behind the 9: creates, combines and finishes"),
        need: { finais: 0.45, passes: 0.25, dribles: 0.3 },
      },
      {
        formation: "4-4-2",
        tag: p("Dupla de meio", "Central pair"),
        roles: ["segundo", "b2b", "mp", "mezzala"],
        oop: "cm",
        at: [62, 55],
        why: p("Só dois no meio: precisa chegar à área e voltar", "Only two in the middle: must arrive in the box and get back"),
        need: { defensivos: 0.35, passes: 0.25, ofensividade: 0.2, dribles: 0.2 },
        phys: { vol: 0.4 },
      },
      {
        formation: "4-1-2-1-2",
        tag: p("Pivô do losango", "Anchor of the diamond"),
        roles: ["contencao", "saida3", "regista"],
        oop: "dm",
        at: [50, 62],
        why: p("Âncora do losango: equilibra quatro jogadores à frente", "Anchor of the diamond: balances four players ahead"),
        need: { defensivos: 0.55, passes: 0.45 },
      },
      {
        formation: "4-1-2-1-2",
        tag: p("Interior do losango", "Diamond interior"),
        roles: ["b2b", "mezzala", "segundo", "mp"],
        oop: "cm",
        at: [72, 49],
        why: p("Cobre o corredor sem pontas: pede fôlego e passe", "Covers the flank with no wingers: needs stamina and passing"),
        need: { defensivos: 0.3, passes: 0.3, ofensividade: 0.2, dribles: 0.2 },
        phys: { vol: 0.45 },
      },
      {
        formation: "3-5-2",
        tag: p("Base do trio", "Base of the midfield three"),
        roles: ["regista", "contencao", "b2bpm"],
        oop: "dm",
        at: [50, 60],
        why: p("Dita o ritmo com três zagueiros atrás e alas abertos", "Sets the tempo with three centre-backs behind and wing-backs wide"),
        need: { passes: 0.55, finais: 0.2, defensivos: 0.25 },
      },
      {
        formation: "3-5-2",
        tag: p("Interior do trio", "Inside man of the three"),
        roles: ["mezzala", "b2b", "segundo", "mp"],
        oop: "cm",
        at: [68, 46],
        why: p("Ataca o half-space e fecha o meio na perda", "Attacks the half-space and shuts the middle on the turnover"),
        need: { dribles: 0.3, finais: 0.2, ofensividade: 0.25, defensivos: 0.25 },
        phys: { vol: 0.35 },
      },
      {
        formation: "3-4-2-1",
        tag: p("Meia-atacante da dupla", "One of two behind the striker"),
        roles: ["armador", "meia_ataque", "livre"],
        oop: "am",
        at: [70, 33],
        why: p("Um dos dois meias atrás do centroavante: cria e infiltra", "One of two behind the striker: creates and makes runs"),
        need: { finais: 0.4, ofensividade: 0.3, passes: 0.3 },
      },
      {
        formation: "3-4-2-1",
        tag: p("Duplo pivô", "Double pivot"),
        roles: ["segundo", "b2b", "contencao", "b2bpm"],
        oop: "cm",
        at: [62, 56],
        why: p("Dois no meio sustentam três zagueiros e dois meias", "Two in the middle support three centre-backs and two playmakers"),
        need: { defensivos: 0.45, passes: 0.35, ofensividade: 0.2 },
        phys: { vol: 0.4 },
      },
      {
        formation: "3-4-3",
        tag: p("Duplo pivô", "Double pivot"),
        roles: ["segundo", "b2b", "contencao", "b2bpm"],
        oop: "cm",
        at: [62, 54],
        why: p("Dois no meio protegem o trio de zaga e alimentam o ataque", "Two in the middle protect the back three and feed the attack"),
        need: { defensivos: 0.45, passes: 0.35, ofensividade: 0.2 },
        phys: { vol: 0.4 },
      },
      {
        formation: "3-5-2",
        tag: p("Adaptação · centro da zaga de três", "Adaptation · centre of the back three"),
        roles: ["zag_mc"],
        oop: "cb",
        at: [50, 80],
        why: p("Central do trio: protegido pelos dois lados, sai jogando como volante", "Middle of the three: protected on both sides, carries out like a midfielder"),
        need: { defensivos: 0.55, passes: 0.3, aereo: 0.15 },
      },
      {
        formation: "4-3-3",
        tag: p("Adaptação · zaga de quatro", "Adaptation · back four"),
        roles: ["zag_mc"],
        oop: "cb",
        at: [63, 78],
        why: p("Zagueiro com passe de meio-campista: qualifica a saída curta", "A centre-back with midfield passing: improves the short build-up"),
        need: { defensivos: 0.6, passes: 0.25, aereo: 0.15 },
      },
    ],
  },
  extremos: {
    mirror: true,
    roles: [
      {
        key: "driblador",
        fm: "Winger",
        profile: "Driblador",
        name: p("Ponta", "Winger"),
        blurb: p("Fica aberto, vence o marcador e cruza para a área", "Stays wide, beats his man and crosses into the box"),
        traits: { dribles: 0.5, finais: 0.3, passes: 0.1, ofensividade: 0.1 },
        metrics: [["1v1", 0.45], ["cruzamentos", 0.3], ["disputas com bola", 0.25]],
        move: [3, -12],
        moveLabel: p("Vai ao fundo", "Goes to the byline"),
      },
      {
        key: "ruptura",
        fm: "Inside Forward",
        profile: "Ruptura",
        name: p("Ponta invertido", "Inside Forward"),
        blurb: p("Parte aberto e corta para dentro para finalizar ou tabelar", "Starts wide and cuts inside to shoot or combine"),
        traits: { finalizacao: 0.35, dribles: 0.25, ofensividade: 0.25, finais: 0.15 },
        metrics: [["gols e xg", 0.35], ["conducoes para area", 0.25], ["verticalidade", 0.2], ["1v1", 0.2]],
        phys: { speed: 0.35, rep: 0.25 },
        move: [-19, -8],
        moveLabel: p("Corta para dentro", "Cuts inside"),
      },
      {
        key: "iw",
        fm: "Inside Winger",
        profile: "Meia Ponta",
        name: p("Ponta por dentro", "Inside Winger"),
        blurb: p("Entra no half-space quando o lateral passa por fora e liga o jogo", "Moves into the half-space when the full-back overlaps, linking play"),
        traits: { passes: 0.35, finais: 0.35, dribles: 0.3 },
        metrics: [["passes chave", 0.35], ["disputas com bola", 0.3], ["progress", 0.35]],
        move: [-14, -4],
        moveLabel: p("Pisa no half-space", "Steps into the half-space"),
      },
      {
        key: "meia_ponta",
        fm: "Playmaking Winger",
        profile: "Meia Ponta",
        name: p("Ponta armador", "Playmaking Winger"),
        blurb: p("Parte aberto e vem para dentro para criar, mais que para driblar", "Starts wide and moves inside to create rather than dribble"),
        traits: { finais: 0.4, passes: 0.25, dribles: 0.2, finalizacao: 0.15 },
        metrics: [["passes chave", 0.4], ["pre assist", 0.35], ["passes criativos", 0.25]],
        move: [-22, 6],
        moveLabel: p("Vem para dentro criar", "Comes inside to create"),
      },
      {
        key: "wf",
        fm: "Wide Forward",
        profile: "Ruptura",
        name: p("Atacante aberto", "Wide Forward"),
        blurb: p("Estica a defesa por fora e ataca a área para finalizar", "Stretches the defence from wide and runs into the box to score"),
        traits: { finalizacao: 0.45, ofensividade: 0.3, dribles: 0.25 },
        metrics: [["gols e xg", 0.45], ["finalizacoes", 0.3], ["conducoes para area", 0.25]],
        phys: { speed: 0.3 },
        move: [-8, -14],
        moveLabel: p("Ataca a área pelo segundo pau", "Attacks the far post"),
      },
      {
        key: "operario",
        fm: "Wide Midfielder",
        profile: "Híbrido",
        name: p("Meia aberto", "Wide Midfielder"),
        blurb: p("Um pouco mais recuado que o ponta: dá amplitude e cruza", "Slightly deeper than a winger: gives width and delivers crosses"),
        traits: { defensivos: 0.35, finais: 0.25, dribles: 0.25, ofensividade: 0.15 },
        metrics: [["recuperac", 0.4], ["acoes defensivas", 0.35], ["cruzamentos", 0.25]],
        phys: { vol: 0.35, rep: 0.3 },
        move: [0, 16],
        moveLabel: p("Recompõe a linha de meio", "Tracks back into midfield"),
      },
      {
        key: "am10",
        fm: "Advanced Playmaker",
        profile: "Meia Ponta",
        name: p("Armador avançado", "Advanced Playmaker"),
        blurb: p("Acha espaço entre linhas e dá o último passe para quem infiltra", "Finds space between the lines and plays the final pass for runners"),
        traits: { finais: 0.45, passes: 0.3, dribles: 0.25 },
        metrics: [["passes chave", 0.4], ["pre assist", 0.35], ["passes criativos", 0.25]],
      },
      {
        key: "segundo_atq",
        fm: "Second Striker",
        profile: "Ruptura",
        name: p("Segundo atacante", "Second Striker"),
        blurb: p("Ataca a partir da meia, passando à frente do centroavante para finalizar", "Attacks from the AM slot, running beyond the striker to score"),
        traits: { finalizacao: 0.35, finais: 0.3, dribles: 0.2, ofensividade: 0.15 },
        metrics: [["gols e xg", 0.4], ["passes chave", 0.3], ["disputas com bola", 0.3]],
        move: [-8, -10],
        moveLabel: p("Passa à frente do 9", "Runs beyond the striker"),
      },
      {
        key: "ala_ex",
        fm: "Wing-Back",
        name: p("Ala", "Wing-Back"),
        blurb: p("Recua para o corredor inteiro: defende como lateral e mantém o 1v1 e o cruzamento", "Drops to own the whole flank: defends like a full-back, keeps the 1v1 and the cross"),
        traits: { defensivos: 0.4, finais: 0.25, dribles: 0.2, ofensividade: 0.15 },
        metrics: [["recuperac", 0.35], ["acoes defensivas", 0.35], ["cruzamentos", 0.3]],
        phys: { rep: 0.3, vol: 0.3 },
        move: [0, -26],
        moveLabel: p("Corre o corredor inteiro", "Runs the whole flank"),
        gate: (c) => c.t("defensivos") >= 58 && (c.phys.vol == null || c.phys.vol >= 45),
        reason: p("volume defensivo raro para um extremo", "defensive volume that is rare for a winger"),
      },
    ],
    schemes: [
      {
        formation: "4-3-3",
        tag: p("Ponta do trio de ataque", "Winger of the front three"),
        roles: ["ruptura", "driblador", "meia_ponta", "iw", "wf"],
        oop: "w",
        at: [85, 22],
        why: p("Abre o campo ou corta por dentro; o lateral ultrapassa por fora", "Stretches play or cuts inside while the full-back overlaps"),
        need: { dribles: 0.3, finalizacao: 0.25, ofensividade: 0.25, finais: 0.2 },
        phys: { speed: 0.3 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Extremo do trio de meias", "Wide man of the three"),
        roles: ["meia_ponta", "driblador", "ruptura", "iw", "wf"],
        oop: "w",
        at: [85, 36],
        why: p("Parte de fora e decide por dentro; volta para compor o bloco", "Starts wide, decides inside; tracks back into the block"),
        need: { dribles: 0.3, finais: 0.3, defensivos: 0.15, ofensividade: 0.25 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Camisa 10", "Number 10"),
        roles: ["am10", "segundo_atq"],
        oop: "am",
        at: [50, 38],
        why: p("Entre linhas, atrás do 9: cria, associa e finaliza", "Between the lines behind the 9: creates, combines and finishes"),
        need: { finais: 0.4, passes: 0.25, finalizacao: 0.2, dribles: 0.15 },
      },
      {
        formation: "3-4-3",
        tag: p("Ponta aberto", "Wide winger"),
        roles: ["driblador", "ruptura", "wf", "iw"],
        oop: "w",
        at: [83, 22],
        why: p("Com alas atrás, joga na linha e decide no 1v1", "With wing-backs behind, hugs the line and decides in 1v1"),
        need: { dribles: 0.5, finais: 0.3, ofensividade: 0.2 },
        phys: { speed: 0.3 },
      },
      {
        formation: "3-4-2-1",
        tag: p("Meia-atacante", "Attacking midfielder"),
        roles: ["am10", "segundo_atq"],
        oop: "am",
        at: [70, 33],
        why: p("Um dos dois meias atrás do centroavante: cria e infiltra", "One of two behind the striker: creates and makes runs"),
        need: { finais: 0.35, finalizacao: 0.25, passes: 0.2, dribles: 0.2 },
      },
      {
        formation: "4-4-2",
        tag: p("Meia aberto", "Wide midfielder"),
        roles: ["operario", "driblador", "meia_ponta", "ruptura"],
        oop: "wm",
        at: [87, 52],
        why: p("Abre o campo, dribla e cruza; volta para compor a linha de quatro", "Stretches play, dribbles and crosses; tracks back into the line of four"),
        need: { dribles: 0.35, finais: 0.3, defensivos: 0.2, ofensividade: 0.15 },
        phys: { rep: 0.2, vol: 0.3 },
      },
      {
        formation: "3-5-2",
        tag: p("Segundo atacante da dupla", "Second striker of the pair"),
        roles: ["segundo_atq", "wf"],
        oop: "st",
        at: [62, 17],
        why: p("Dupla à frente: associa com o 9 e acelera nas costas da linha", "Front pair: links with the 9 and accelerates in behind"),
        need: { finalizacao: 0.3, ofensividade: 0.3, dribles: 0.25, finais: 0.15 },
        phys: { speed: 0.35 },
      },
      {
        formation: "4-1-2-1-2",
        tag: p("Atacante do losango", "Striker in the diamond"),
        roles: ["segundo_atq", "am10"],
        oop: "st",
        at: [38, 15],
        why: p("Sem pontas, parte de dentro e ataca o corredor", "With no wingers, starts inside and attacks the channel"),
        need: { finalizacao: 0.3, dribles: 0.3, finais: 0.25, ofensividade: 0.15 },
      },
      {
        formation: "3-5-2",
        tag: p("Adaptação · ala", "Adaptation · wing-back"),
        roles: ["ala_ex"],
        oop: "wb",
        at: [90, 50],
        why: p("Ala de origem ofensiva: amplitude, 1v1 e o retorno que os dados mostram", "An attacking-origin wing-back: width, 1v1 and the work rate the data shows"),
        need: { defensivos: 0.4, finais: 0.3, dribles: 0.3 },
        phys: { rep: 0.3, vol: 0.3 },
      },
      {
        formation: "3-4-3",
        tag: p("Adaptação · ala", "Adaptation · wing-back"),
        roles: ["ala_ex"],
        oop: "wb",
        at: [90, 52],
        why: p("Dono do corredor com três zagueiros cobrindo atrás", "Owns the flank with three centre-backs covering behind"),
        need: { defensivos: 0.4, finais: 0.3, dribles: 0.3 },
        phys: { rep: 0.3, vol: 0.3 },
      },
    ],
  },
  atacantes: {
    mirror: false,
    roles: [
      {
        key: "area",
        fm: "Poacher",
        profile: "Finalizador",
        name: p("Matador de área", "Poacher"),
        blurb: p("Vive no ombro do último zagueiro, esperando a chance na área", "Lives on the shoulder of the last defender, waiting for chances in the box"),
        traits: { finalizacao: 0.75, aereo: 0.15, dribles: 0.1 },
        metrics: [["gols e xg", 0.5], ["finalizacoes", 0.35], ["efetividade", 0.15]],
        move: [-9, -5],
        moveLabel: p("Ataca o primeiro pau", "Attacks the near post"),
      },
      {
        key: "cf",
        fm: "Centre Forward",
        profile: "Finalizador",
        name: p("Centroavante", "Centre Forward"),
        blurb: p("Camisa 9 clássico: comanda o ataque, segura a bola e ataca a área", "Classic number nine: leads the line, holds the ball and attacks the box"),
        traits: { finalizacao: 0.4, aereo: 0.25, dribles: 0.2, finais: 0.15 },
        metrics: [["gols e xg", 0.4], ["aereo", 0.3], ["disputas com bola", 0.3]],
      },
      {
        key: "referencia",
        fm: "Target Forward",
        profile: "Alvo",
        name: p("Pivô de referência", "Target Forward"),
        blurb: p("Referência física: ganha no alto, segura a bola e faz o time jogar", "Strong focal point: wins headers, holds the ball and brings others in"),
        traits: { aereo: 0.5, finalizacao: 0.35, finais: 0.15 },
        metrics: [["aereo", 0.55], ["gols e xg", 0.3], ["passes chave", 0.15]],
        move: [0, 11],
        moveLabel: p("Vem de costas para o pivô", "Comes short to hold the ball up"),
      },
      {
        key: "dlf",
        fm: "Deep-Lying Forward",
        profile: "Móvel",
        name: p("Atacante recuado", "Deep-Lying Forward"),
        blurb: p("Recua até o meio para ligar o jogo e trazer quem chega de trás", "Drops into midfield to link play and bring runners in"),
        traits: { finais: 0.45, dribles: 0.3, finalizacao: 0.25 },
        metrics: [["passes chave", 0.4], ["disputas com bola", 0.35], ["pre assist", 0.25]],
        move: [0, 14],
        moveLabel: p("Recua para ligar o jogo", "Drops to link play"),
      },
      {
        key: "falso9",
        fm: "False Nine",
        profile: "Móvel",
        name: p("Falso 9", "False Nine"),
        blurb: p("Recua até a zona do meia e arrasta os zagueiros para fora de posição", "Drops into the attacking midfield area, dragging centre-backs out"),
        traits: { finais: 0.35, dribles: 0.4, finalizacao: 0.25 },
        metrics: [["1v1", 0.35], ["passes chave", 0.3], ["gols e xg", 0.35]],
        move: [0, 20],
        moveLabel: p("Recua para atrair o zagueiro", "Drops to drag the centre-back"),
      },
      {
        key: "profundidade",
        fm: "Channel Forward",
        profile: "Móvel",
        name: p("Atacante de corredor", "Channel Forward"),
        blurb: p("Corre sem parar no espaço entre lateral e zagueiro", "Runs constantly into the channels between full-back and centre-back"),
        traits: { finalizacao: 0.4, dribles: 0.35, finais: 0.15, aereo: 0.1 },
        metrics: [["gols e xg", 0.35], ["1v1", 0.3], ["conducoes para area", 0.35]],
        phys: { speed: 0.4, rep: 0.2 },
        move: [12, -8],
        moveLabel: p("Ataca o corredor", "Attacks the channel"),
      },
      {
        key: "aberto",
        fm: "Wide Forward",
        name: p("Atacante aberto", "Wide Forward"),
        blurb: p("Parte da ponta para esticar a defesa e atacar a área", "Starts wide to stretch the defence and attack the box"),
        traits: { dribles: 0.45, finalizacao: 0.3, finais: 0.25 },
        metrics: [["1v1", 0.4], ["progress", 0.3], ["gols e xg", 0.3]],
        phys: { speed: 0.3 },
        move: [-18, -6],
        moveLabel: p("Diagonal para finalizar", "Diagonal run to finish"),
        gate: (c) => c.t("dribles") >= 65 && (c.phys.speed == null || c.phys.speed >= 50),
        reason: p("drible e condução de ponta", "winger-level dribbling and carrying"),
      },
    ],
    schemes: [
      {
        formation: "4-3-3",
        tag: p("Centroavante do trio", "Centre-forward of the three"),
        roles: ["area", "cf", "profundidade", "falso9", "dlf"],
        oop: "st",
        at: [50, 14],
        why: p("Fixa a área e finaliza o que os pontas criam", "Pins the box and finishes what the wingers create"),
        need: { finalizacao: 0.55, aereo: 0.15, dribles: 0.15, finais: 0.15 },
      },
      {
        formation: "4-2-3-1",
        tag: p("Camisa 9 solitário", "Lone number 9"),
        roles: ["referencia", "cf", "area", "dlf"],
        oop: "st",
        at: [50, 15],
        why: p("Sozinho na frente: segura a bola, ganha no alto e pressiona a saída", "Alone up front: holds the ball up, wins in the air and presses the build-up"),
        need: { aereo: 0.35, finalizacao: 0.35, finais: 0.15, dribles: 0.15 },
      },
      {
        formation: "4-4-2",
        tag: p("Dupla de ataque", "Strike pair"),
        roles: ["area", "profundidade", "dlf", "cf", "falso9"],
        oop: "st",
        at: [62, 17],
        why: p("Dupla: um fixa a zaga, o outro circula — vive da finalização", "A pair: one pins the defence, the other roams — lives on finishing"),
        need: { finalizacao: 0.55, aereo: 0.2, dribles: 0.15, finais: 0.1 },
      },
      {
        formation: "4-1-2-1-2",
        tag: p("Atacante do losango", "Striker in the diamond"),
        roles: ["falso9", "profundidade", "dlf"],
        oop: "st",
        at: [38, 15],
        why: p("Com o 10 atrás, recua, associa e ataca o espaço", "With a 10 behind, drops, links up and attacks space"),
        need: { finais: 0.3, dribles: 0.35, finalizacao: 0.35 },
      },
      {
        formation: "3-5-2",
        tag: p("Dupla de ataque", "Strike pair"),
        roles: ["falso9", "referencia", "area", "dlf"],
        oop: "st",
        at: [62, 17],
        why: p("Com alas dando amplitude: dois na frente dividem área e ligação", "With wing-backs providing width the pair split box presence and link-up"),
        need: { finalizacao: 0.45, aereo: 0.2, finais: 0.2, dribles: 0.15 },
      },
      {
        formation: "3-4-2-1",
        tag: p("Referência dos meias", "Reference for the playmakers"),
        roles: ["referencia", "cf", "area"],
        oop: "st",
        at: [50, 14],
        why: p("Pivô para os meias atacarem o espaço", "A pivot for the playmakers to run off"),
        need: { aereo: 0.35, finalizacao: 0.35, finais: 0.2, dribles: 0.1 },
      },
      {
        formation: "3-4-3",
        tag: p("Centroavante com dois pontas", "Centre-forward with two wingers"),
        roles: ["area", "cf", "profundidade"],
        oop: "st",
        at: [50, 14],
        why: p("Referência central com dois pontas abertos cruzando", "Central reference with two wide wingers delivering crosses"),
        need: { finalizacao: 0.55, aereo: 0.2, finais: 0.1, dribles: 0.15 },
      },
      {
        formation: "4-3-3",
        tag: p("Adaptação · ponta", "Adaptation · winger"),
        roles: ["aberto"],
        oop: "w",
        at: [85, 22],
        why: p("Parte da ponta e ataca a área em diagonal, com o 9 fixando a zaga", "Starts wide and attacks the box on the diagonal while the 9 pins the defence"),
        need: { dribles: 0.45, finalizacao: 0.35, finais: 0.2 },
        phys: { speed: 0.2 },
      },
    ],
  },
};

/** Funções sem bola do FM27, por tipo de vaga. A primeira de cada tipo é a equilibrada (padrão sem dados).
 *  Peso negativo = inverso (100 − percentil): funções de "saída" pedem pouco volume defensivo. */
const OOP_ROLES: OopDef[] = [
  // Zagueiros (linha de quatro e centro da linha de três)
  { key: "cb", kinds: ["cb"], fm: "Centre-Back", name: p("Zagueiro", "Centre-Back"), blurb: p("Segura a linha e ganha a bola limpo", "Holds the line and wins the ball cleanly"), traits: { defensivos: 0.5, aereo: 0.3, passes: 0.2 }, metrics: [["eficiencia defensiva", 0.5], ["acoes defensivas", 0.5]] },
  { key: "cb_cov", kinds: ["cb"], fm: "Covering Centre-Back", name: p("Zagueiro de cobertura", "Covering Centre-Back"), blurb: p("Recua para cobrir o espaço atrás do companheiro", "Drops off to cover the space behind his partner"), traits: { defensivos: 0.3 }, metrics: [["eficiencia defensiva", 0.5], ["duelos defensivos", -0.2]], phys: { speed: 0.6 } },
  { key: "cb_stop", kinds: ["cb"], fm: "Stopping Centre-Back", name: p("Zagueiro de combate", "Stopping Centre-Back"), blurb: p("Sai cedo no atacante antes que ele gire", "Steps out early to meet the attacker before he turns"), traits: { defensivos: 0.4 }, metrics: [["duelos defensivos", 0.5], ["acoes defensivas", 0.3], ["aereo", 0.2]], phys: { rep: 0.2 } },
  // Zagueiro de lado do trio
  { key: "wcb", kinds: ["wcb"], fm: "Wide Centre-Back", name: p("Zagueiro de lado", "Wide Centre-Back"), blurb: p("Guarda o half-space e o corredor", "Guards the half-space and the channel"), traits: { defensivos: 0.5, passes: 0.2, aereo: 0.3 }, metrics: [["eficiencia defensiva", 0.5], ["acoes defensivas", 0.5]] },
  { key: "wcb_cov", kinds: ["wcb"], fm: "Covering Wide Centre-Back", name: p("Zagueiro de lado de cobertura", "Covering Wide Centre-Back"), blurb: p("Recua para cobrir o corredor atrás do ala", "Drops to cover the channel behind the wing-back"), traits: { defensivos: 0.3 }, metrics: [["eficiencia defensiva", 0.5], ["duelos defensivos", -0.2]], phys: { speed: 0.6 } },
  { key: "wcb_stop", kinds: ["wcb"], fm: "Stopping Wide Centre-Back", name: p("Zagueiro de lado de combate", "Stopping Wide Centre-Back"), blurb: p("Sai cedo para enfrentar o ponta", "Steps out early to engage wingers"), traits: { defensivos: 0.4 }, metrics: [["duelos defensivos", 0.5], ["acoes defensivas", 0.3], ["1v1", 0.2]], phys: { rep: 0.2, speed: 0.2 } },
  // Laterais (linha de quatro)
  { key: "fb", kinds: ["fb"], fm: "Full-Back", name: p("Lateral", "Full-Back"), blurb: p("Marca o ponta, segura a linha e ajuda os zagueiros", "Marks his winger, holds the line and helps the centre-backs"), traits: { defensivos: 0.6, ofensividade: 0.2, finais: 0.2 }, metrics: [["acoes defensivas", 0.5], ["eficiencia defensiva", 0.5]] },
  { key: "fb_hold", kinds: ["fb"], fm: "Holding Full-Back", name: p("Lateral fixo", "Holding Full-Back"), blurb: p("Fica mais baixo enquanto o time pressiona e protege as costas", "Stays deeper while the team presses, protecting the space behind"), traits: { defensivos: 0.5, ofensividade: -0.3, aereo: 0.2 }, metrics: [["eficiencia defensiva", 0.6], ["duelos defensivos", 0.4]] },
  { key: "fb_press", kinds: ["fb"], fm: "Pressing Full-Back", name: p("Lateral de pressão", "Pressing Full-Back"), blurb: p("Sobe para pressionar o ponta adversário no alto", "Steps up to press opposing wide players high up"), traits: { defensivos: 0.4, ofensividade: 0.2 }, metrics: [["duelos defensivos", 0.4], ["acoes defensivas", 0.4]], phys: { rep: 0.4, speed: 0.2 } },
  // Alas (linha de três atrás)
  { key: "wb", kinds: ["wb"], fm: "Wing-Back", name: p("Ala", "Wing-Back"), blurb: p("Forma a linha de cinco quando precisa e pressiona perto da bola", "Drops into a back five when needed and presses when the ball is close"), traits: { defensivos: 0.4, ofensividade: 0.3, finais: 0.3 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]], phys: { vol: 0.2 } },
  { key: "wb_hold", kinds: ["wb"], fm: "Holding Wing-Back", name: p("Ala fixo", "Holding Wing-Back"), blurb: p("Fica com a linha defensiva e forma a linha de cinco", "Stays with the defensive line, forming a back five"), traits: { defensivos: 0.6, ofensividade: -0.2 }, metrics: [["eficiencia defensiva", 0.5], ["duelos defensivos", 0.5]] },
  { key: "wb_press", kinds: ["wb"], fm: "Pressing Wing-Back", name: p("Ala de pressão", "Pressing Wing-Back"), blurb: p("Sobe para pressionar o lateral ou o ponta adversário", "Engages the opposing full-back or winger high up the pitch"), traits: { defensivos: 0.4, ofensividade: 0.2 }, metrics: [["duelos defensivos", 0.4], ["acoes defensivas", 0.4]], phys: { rep: 0.4, vol: 0.2 } },
  // Volante
  { key: "dm", kinds: ["dm"], fm: "Defensive Midfielder", name: p("Volante", "Defensive Midfielder"), blurb: p("Ganha a bola sem sair muito tempo da sua zona", "Wins the ball without leaving his zone for long"), traits: { defensivos: 0.6, passes: 0.4 }, metrics: [["acoes defensivas", 0.5], ["eficiencia defensiva", 0.5]] },
  { key: "dm_drop", kinds: ["dm"], fm: "Dropping Defensive Midfielder", name: p("Volante que afunda", "Dropping Defensive Midfielder"), blurb: p("Afunda na linha de defesa e vira mais um zagueiro", "Falls into the back line, acting as an extra centre-back"), traits: { defensivos: 0.5, ofensividade: -0.2 }, metrics: [["aereo", 0.4], ["eficiencia defensiva", 0.3], ["duelos defensivos", 0.3]] },
  { key: "dm_press", kinds: ["dm"], fm: "Pressing Defensive Midfielder", name: p("Volante de pressão", "Pressing Defensive Midfielder"), blurb: p("Sobe para pressionar o meio adversário e roubar no alto", "Moves up to press opposing midfielders and win the ball high"), traits: { defensivos: 0.5 }, metrics: [["duelos defensivos", 0.5], ["acoes defensivas", 0.5]], phys: { rep: 0.4, vol: 0.2 } },
  { key: "dm_screen", kinds: ["dm"], fm: "Screening Defensive Midfielder", name: p("Volante de proteção", "Screening Defensive Midfielder"), blurb: p("Protege a frente da zaga e corta o passe para o centroavante", "Guards the space in front of the centre-backs, cutting passes into the striker"), traits: { defensivos: 0.4, passes: 0.2 }, metrics: [["eficiencia defensiva", 0.5], ["acoes defensivas", 0.3], ["duelos defensivos", -0.2]] },
  { key: "dm_wide", kinds: ["dm"], fm: "Wide Covering Defensive Midfielder", name: p("Volante de cobertura lateral", "Wide Covering Defensive Midfielder"), blurb: p("Desloca para o lado quando o lateral sai de posição", "Shifts wide to cover when a full-back is pulled out of position"), traits: { defensivos: 0.5 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]], phys: { vol: 0.4, speed: 0.2 } },
  // Meio-campista
  { key: "cm", kinds: ["cm"], fm: "Central Midfielder", name: p("Meio-campista", "Central Midfielder"), blurb: p("Guarda a zona, acompanha quem infiltra e sobe com a bola perto", "Holds his zone, tracks runners and steps up when the ball is close"), traits: { defensivos: 0.5, passes: 0.25, ofensividade: 0.25 }, metrics: [["acoes defensivas", 0.5], ["eficiencia defensiva", 0.5]] },
  { key: "cm_press", kinds: ["cm"], fm: "Pressing Central Midfielder", name: p("Meio-campista de pressão", "Pressing Central Midfielder"), blurb: p("Sai para pressionar o meio adversário e recuperar rápido", "Steps out to press opposing midfielders and win the ball quickly"), traits: { defensivos: 0.5 }, metrics: [["duelos defensivos", 0.5], ["acoes defensivas", 0.5]], phys: { rep: 0.4, vol: 0.2 } },
  { key: "cm_screen", kinds: ["cm"], fm: "Screening Central Midfielder", name: p("Meio-campista de proteção", "Screening Central Midfielder"), blurb: p("Segura a zona e fecha as linhas de passe para o centroavante", "Holds his zone and blocks passing lanes into the striker"), traits: { defensivos: 0.4, passes: 0.2 }, metrics: [["eficiencia defensiva", 0.5], ["acoes defensivas", 0.3], ["duelos defensivos", -0.2]] },
  { key: "cm_wide", kinds: ["cm"], fm: "Wide Covering Central Midfielder", name: p("Meio-campista de cobertura lateral", "Wide Covering Central Midfielder"), blurb: p("Corre para fechar o lado exposto e ajudar o lateral", "Shuttles across to cover an exposed flank, helping the full-back"), traits: { defensivos: 0.5 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]], phys: { vol: 0.4, speed: 0.2 } },
  // Meia-atacante
  { key: "am", kinds: ["am"], fm: "Attacking Midfielder", name: p("Meia-atacante", "Attacking Midfielder"), blurb: p("Marca o volante adversário e entra na pressão", "Screens the opposing holding midfielder and joins the press"), traits: { defensivos: 0.4, finais: 0.3, ofensividade: 0.3 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]] },
  { key: "am_central", kinds: ["am"], fm: "Central Outlet Attacking Midfielder", name: p("Meia de saída central", "Central Outlet Attacking Midfielder"), blurb: p("Fica alto e por dentro, pouco defende e espera o contra-ataque", "Stays high and central with little defending, ready for counters"), traits: { defensivos: -0.4, finalizacao: 0.3, ofensividade: 0.3 }, metrics: [["finalizacoes", 0.3], ["acoes defensivas", -0.3]] },
  { key: "am_split", kinds: ["am"], fm: "Splitting Outlet Attacking Midfielder", name: p("Meia de saída no corredor", "Splitting Outlet Attacking Midfielder"), blurb: p("Fica alto, entre lateral e zagueiro, pronto para a transição", "Stays up but drifts into the space between full-back and centre-back"), traits: { defensivos: -0.4, dribles: 0.3 }, metrics: [["progress", 0.3], ["1v1", 0.3]], phys: { speed: 0.5 } },
  { key: "am_track", kinds: ["am"], fm: "Tracking Attacking Midfielder", name: p("Meia que recompõe", "Tracking Attacking Midfielder"), blurb: p("Recua para ajudar a defesa como mais um meio-campista", "Drops deep to support the defence as an extra midfielder"), traits: { defensivos: 0.6 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]], phys: { vol: 0.4 } },
  // Ponta (trio de ataque / trio de meias)
  { key: "w", kinds: ["w"], fm: "Winger", name: p("Ponta", "Winger"), blurb: p("Fica alto e aberto e ajuda quando a bola está do seu lado", "Holds a high wide position and drops to help when the ball is on his side"), traits: { defensivos: 0.4, dribles: 0.3, ofensividade: 0.3 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]] },
  { key: "w_track", kinds: ["w"], fm: "Tracking Winger", name: p("Ponta que recompõe", "Tracking Winger"), blurb: p("Volta para ajudar o lateral e fecha a linha de cinco", "Tracks back to help the full-back, turning the front three into a five"), traits: { defensivos: 0.6 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]], phys: { vol: 0.4, rep: 0.2 } },
  { key: "w_wide", kinds: ["w"], fm: "Wide Outlet Winger", name: p("Ponta de saída aberto", "Wide Outlet Winger"), blurb: p("Fica alto e aberto, quase sem defender, pronto para o contra-ataque", "Stays high and wide with almost no defending, ready for counters"), traits: { defensivos: -0.4, dribles: 0.3, finais: 0.2 }, metrics: [["1v1", 0.3], ["cruzamentos", 0.2]], phys: { speed: 0.5 } },
  { key: "w_inside", kinds: ["w"], fm: "Inside Outlet Winger", name: p("Ponta de saída por dentro", "Inside Outlet Winger"), blurb: p("Fica alto e começa o contra-ataque cortando para dentro", "Stays high and starts counters by cutting inside"), traits: { defensivos: -0.4, finalizacao: 0.3, dribles: 0.2 }, metrics: [["gols e xg", 0.3], ["conducoes para area", 0.3]], phys: { speed: 0.4 } },
  // Meia aberto (linha de quatro)
  { key: "wm", kinds: ["wm"], fm: "Wide Midfielder", name: p("Meia aberto", "Wide Midfielder"), blurb: p("Segura a linha de quatro e ajuda o lateral quando precisa", "Holds the line of four and helps the full-back when needed"), traits: { defensivos: 0.5, finais: 0.25, dribles: 0.25 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]] },
  { key: "wm_track", kinds: ["wm"], fm: "Tracking Wide Midfielder", name: p("Meia aberto que recompõe", "Tracking Wide Midfielder"), blurb: p("Volta com o lateral adversário e fecha uma linha de quatro sólida", "Tracks back to help the full-back and form a solid line of four"), traits: { defensivos: 0.6 }, metrics: [["acoes defensivas", 0.5], ["recuperac", 0.5]], phys: { vol: 0.4, rep: 0.2 } },
  { key: "wm_out", kinds: ["wm"], fm: "Wide Outlet Wide Midfielder", name: p("Meia aberto de saída", "Wide Outlet Wide Midfielder"), blurb: p("Fica alto e aberto, sem recompor, pronto para o contra-ataque", "Stays high and wide, skipping most tracking, ready for counters"), traits: { defensivos: -0.4, dribles: 0.3, finais: 0.2 }, metrics: [["1v1", 0.3], ["cruzamentos", 0.2]], phys: { speed: 0.5 } },
  // Centroavante (atacantes não têm bloco defensivo: lê GPS e perfil ofensivo)
  { key: "st", kinds: ["st"], fm: "Centre Forward", name: p("Centroavante", "Centre Forward"), blurb: p("Comanda a primeira pressão e fecha o passe para o volante", "Leads the first press and screens passes to the holding midfielder"), traits: { dribles: 0.3, aereo: 0.2 }, metrics: [["disputas com bola", 0.3], ["recuperac", 0.3], ["acoes defensivas", 0.3]], phys: { rep: 0.3, vol: 0.2 } },
  { key: "st_central", kinds: ["st"], fm: "Central Outlet Centre Forward", name: p("Centroavante de saída", "Central Outlet Centre Forward"), blurb: p("Fica alto e por dentro, quase sem defender, esperando o contra-ataque", "Stays high and central with almost no defending, ready to receive on the counter"), traits: { finalizacao: 0.5, aereo: 0.2 }, metrics: [["gols e xg", 0.3], ["acoes defensivas", -0.3]], phys: { vol: -0.3 } },
  { key: "st_split", kinds: ["st"], fm: "Splitting Outlet Centre Forward", name: p("Centroavante de saída pelo corredor", "Splitting Outlet Centre Forward"), blurb: p("Fica alto mas cai no corredor para atacar as costas do lateral", "Stays high but drifts into a wide channel to attack behind the full-back"), traits: { dribles: 0.4, finalizacao: 0.2 }, metrics: [["1v1", 0.3], ["verticalidade", 0.3], ["conducoes para area", 0.3]], phys: { speed: 0.6 } },
  { key: "st_track", kinds: ["st"], fm: "Tracking Centre Forward", name: p("Centroavante que recompõe", "Tracking Centre Forward"), blurb: p("Volta até o meio para defender e sai no contra-ataque", "Tracks back into midfield to defend, then breaks forward on the counter"), traits: {}, metrics: [["recuperac", 0.5], ["acoes defensivas", 0.5]], phys: { vol: 0.6, rep: 0.3 } },
];

export type FitInput = {
  lang: ReportLang;
  family: string;
  /** Rótulos de perfil como o site classifica (PT), com afinidade média 0–100. */
  profiles: { label: string; share: number }[];
  /** Blocos da temporada: tom (traço), título já localizado e percentil médio. */
  blocks: { tone: string; title: string; avg: number }[];
  /** Métricas: aspecto PT (chave estável), rótulo localizado e percentil médio. */
  metrics?: { aspect: string; label: string; percentile: number }[];
  physical: { key: string; pct: number | null }[] | null;
  side: "left" | "right" | null;
  heightCm?: number | null;
};

export type FitEvidence = { label: string; pct: number };
/** Função sem bola indicada para a vaga (FM27). */
export type FitOop = { name: string; fm: string | null; blurb: string; score: number };

export type FitScheme = {
  formation: string;
  /** Função em que o atleta renderia melhor nesse slot (com bola, FM27). */
  slot: string;
  /** Nome oficial FM27 quando o rótulo está traduzido. */
  fm: string | null;
  oop: FitOop | null;
  /** Rótulo do slot no desenho ("Pivô único", "Ala"...). */
  tag: string;
  why: string;
  score: number;
  level: string;
  dots: XY[];
  at: XY;
  /** Ponto final da seta de movimento (coordenadas do campinho), se houver. */
  move: XY | null;
  moveLabel: string | null;
  /** Adaptação de posição. */
  cross: boolean;
  evidence: FitEvidence[];
};

export type FitRole = {
  name: string;
  fm: string | null;
  /** Função sem bola da vaga mais típica da função. */
  oop: FitOop | null;
  blurb: string;
  score: number;
  level: string;
  main: boolean;
  cross: boolean;
  evidence: FitEvidence[];
};

export type FitCross = { name: string; reason: string; formation: string; tag: string };

export type TacticalFit = {
  schemes: FitScheme[];
  roles: FitRole[];
  verdict: string;
  /** Melhor slot nativo e adaptação sugerida, para a síntese. */
  best: { role: string; formation: string; tag: string; moveLabel: string | null } | null;
  cross: FitCross | null;
};

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const norm = (s: string) =>
  s
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/** Pontuação mínima para uma adaptação aparecer. */
const CROSS_MIN = 55;
/** Desconto da adaptação: o atleta não tem a rotina da posição. */
const CROSS_PENALTY = 4;

function weighted(pairs: [number | null | undefined, number][]): number | null {
  let sum = 0;
  let total = 0;
  for (const [pct, weight] of pairs) {
    if (pct == null || !weight) continue;
    // Peso negativo = leitura inversa (pouco volume defensivo numa função de saída, por exemplo).
    sum += (weight < 0 ? 100 - pct : pct) * Math.abs(weight);
    total += Math.abs(weight);
  }
  return total ? sum / total : null;
}

function physLevels(physical: FitInput["physical"]): PhysWeights {
  if (!physical?.length) return {};
  const get = (key: string) => physical.find((m) => m.key === key)?.pct ?? null;
  const avg = (keys: string[]) => {
    const values = keys.map(get).filter((v): v is number => v != null);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const levels: PhysWeights = {};
  const speed = get("top_speed");
  const rep = avg(["sprints_p90", "sprinting_km_p90"]);
  const vol = avg(["kilometers_p90", "running_km_p90"]);
  if (speed != null) levels.speed = speed;
  if (rep != null) levels.rep = rep;
  if (vol != null) levels.vol = vol;
  return levels;
}

function physBonus(weights: PhysWeights | undefined, phys: PhysWeights): number {
  if (!weights) return 0;
  return (Object.entries(weights) as [PhysKey, number][]).reduce(
    (sum, [key, weight]) => (phys[key] != null ? sum + weight * ((phys[key] as number) - 50) * 0.3 : sum),
    0,
  );
}

function level(score: number, lang: ReportLang): string {
  const en = lang === "en";
  if (score >= 75) return en ? "Ideal" : "Ideal";
  if (score >= 62) return en ? "Strong" : "Muito bom";
  return en ? "Good" : "Bom";
}

/** Fim da seta: delta ampliado para leitura e afastado de outro jogador para não cobri-lo. */
function moveTarget(at: XY, delta: XY, dots: XY[]): XY {
  let end: XY = [clamp(at[0] + delta[0] * 1.3, 5, 95), clamp(at[1] + delta[1] * 1.3, 6, 90)];
  for (const dot of dots.slice(1)) {
    if (dot[0] === at[0] && dot[1] === at[1]) continue;
    const dx = end[0] - dot[0];
    const dy = end[1] - dot[1];
    const dist = Math.hypot(dx, dy);
    if (dist >= 7) continue;
    // Empurra para o lado oposto ao jogador; se coincidir, recua para trás da linha dele.
    const [ux, uy] = dist > 0.5 ? [dx / dist, dy / dist] : [0, 1];
    end = [clamp(dot[0] + ux * 8, 5, 95), clamp(dot[1] + uy * 8, 6, 90)];
  }
  return end;
}

function snap(dots: XY[], at: XY): XY {
  let best = dots[1] ?? at;
  let dist = Infinity;
  for (const dot of dots.slice(1)) {
    const d = (dot[0] - at[0]) ** 2 + (dot[1] - at[1]) ** 2;
    if (d < dist) {
      dist = d;
      best = dot;
    }
  }
  return best;
}

export function buildTacticalFit(input: FitInput): TacticalFit | null {
  const def = FAMILIES[input.family];
  if (!def || !input.blocks.length) return null;
  const en = input.lang === "en";
  const lc = (pair: Pair) => (en ? pair.en : pair.pt);

  const byTrait = new Map<string, number>();
  const titles = new Map<string, string>();
  for (const block of input.blocks) {
    byTrait.set(block.tone, block.avg);
    titles.set(block.tone, block.title);
  }
  const metrics = (input.metrics ?? [])
    .map((m) => ({ ...m, key: norm(m.aspect) }))
    .filter((m) => !m.key.includes("erro") && !norm(m.label).includes("erro"));
  const metricHits = (pattern: string) => metrics.filter((m) => m.key.includes(norm(pattern)));
  const metricPct = (pattern: string): number | null => {
    const hits = metricHits(pattern);
    return hits.length ? hits.reduce((sum, m) => sum + m.percentile, 0) / hits.length : null;
  };
  const phys = physLevels(input.physical);
  const shareOf = (label: string) => input.profiles.find((item) => item.label === label)?.share ?? 0;
  const ctx: GateCtx = {
    t: (trait) => byTrait.get(trait) ?? 0,
    m: metricPct,
    share: shareOf,
    height: input.heightCm ?? null,
    phys,
  };

  /** Evidências: os dois sinais mais fortes dentre os que a função pede. */
  const evidenceFor = (role: RoleDef): FitEvidence[] => {
    const rows: { label: string; score: number; pct: number }[] = [];
    for (const [trait, weight] of Object.entries(role.traits) as [Trait, number][]) {
      const pct = byTrait.get(trait);
      if (pct != null && weight > 0) rows.push({ label: titles.get(trait) ?? trait, score: pct * weight, pct });
    }
    for (const [pattern, weight] of role.metrics ?? []) {
      const hits = metricHits(pattern);
      if (!hits.length || weight <= 0) continue;
      const top = hits.reduce((a, b) => (b.percentile > a.percentile ? b : a));
      rows.push({ label: top.label, score: (metricPct(pattern) ?? 0) * weight, pct: top.percentile });
    }
    const seen = new Set<string>();
    return rows
      .sort((a, b) => b.score - a.score)
      .filter((row) => (seen.has(row.label) ? false : (seen.add(row.label), true)))
      .slice(0, 2)
      .map((row) => ({ label: row.label, pct: Math.round(row.pct) }));
  };

  const allowed = def.roles.filter((role) => !role.gate || role.gate(ctx));
  const roleByKey = new Map(allowed.map((role) => [role.key, role]));
  const roleScores = new Map<string, number>();
  const roles = allowed
    .map((role) => {
      const profileScore = role.profile && input.profiles.length ? clamp(shareOf(role.profile) * 1.3) : null;
      const stats = weighted([
        ...(Object.entries(role.traits) as [Trait, number][]).map(([trait, w]): [number | undefined, number] => [byTrait.get(trait), w]),
        ...(role.metrics ?? []).map(([pattern, w]): [number | null, number] => [metricPct(pattern), w]),
      ]);
      const parts = [profileScore, stats].filter((v): v is number => v != null);
      let score = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
      score += physBonus(role.phys, phys);
      if (role.gate) score -= CROSS_PENALTY;
      score = clamp(score);
      roleScores.set(role.key, score);
      return { role, score };
    })
    .sort((a, b) => b.score - a.score);

  /** Função sem bola: a de maior leitura entre as do tipo de vaga; sem dados, a equilibrada (1ª). */
  const fmName = (fm: string, name: Pair) => (en || norm(fm) === norm(name.pt) ? null : fm);
  const oopCache = new Map<OopKind, FitOop | null>();
  const oopFor = (kind: OopKind): FitOop | null => {
    if (oopCache.has(kind)) return oopCache.get(kind) ?? null;
    let best: { role: OopDef; score: number } | null = null;
    for (const role of OOP_ROLES.filter((r) => r.kinds.includes(kind))) {
      const stats = weighted([
        ...(Object.entries(role.traits) as [Trait, number][]).map(([trait, w]): [number | undefined, number] => [byTrait.get(trait), w]),
        ...(role.metrics ?? []).map(([pattern, w]): [number | null, number] => [metricPct(pattern), w]),
      ]);
      const hasPhys = Object.keys(role.phys ?? {}).some((key) => phys[key as PhysKey] != null);
      // Sem nenhum dado do atleta para a função, ela não concorre (não vence por omissão).
      if (stats == null && !hasPhys) continue;
      const score = clamp((stats ?? 50) + physBonus(role.phys, phys));
      if (!best || score > best.score + 0.5) best = { role, score };
    }
    if (!best) {
      const fallback = OOP_ROLES.find((r) => r.kinds.includes(kind));
      if (fallback) best = { role: fallback, score: 50 };
    }
    const out = best
      ? { name: lc(best.role.name), fm: fmName(best.role.fm, best.role.name), blurb: lc(best.role.blurb), score: Math.round(best.score) }
      : null;
    oopCache.set(kind, out);
    return out;
  };

  const flip = def.mirror && input.side === "left";
  const mirrorX = (xy: XY): XY => (flip ? [100 - xy[0], xy[1]] : xy);

  /** Por slot, a função disponível em que o atleta rende melhor. */
  const ranked = def.schemes
    .map((scheme) => {
      let best: RoleDef | null = null;
      let bestScore = -1;
      for (const key of scheme.roles) {
        const role = roleByKey.get(key);
        const score = roleScores.get(key);
        if (role && score != null && score > bestScore) {
          best = role;
          bestScore = score;
        }
      }
      if (!best) return null;
      const need = weighted((Object.entries(scheme.need) as [Trait, number][]).map(([trait, w]) => [byTrait.get(trait), w]));
      let score = need == null ? bestScore : bestScore * 0.55 + need * 0.45;
      score += physBonus(scheme.phys, phys);
      if (best.gate) score -= CROSS_PENALTY;
      return { scheme, role: best, score: clamp(score) };
    })
    .filter((row): row is NonNullable<typeof row> => row != null)
    .sort((a, b) => b.score - a.score);

  const natives = ranked.filter((row) => !row.role.gate);
  const crossBest = ranked.find((row) => row.role.gate && row.score >= CROSS_MIN) ?? null;
  const formations = new Set<string>();
  const picked: typeof ranked = [];
  for (const row of natives) {
    if (picked.length >= (crossBest ? 2 : 3)) break;
    if (formations.has(row.scheme.formation)) continue;
    formations.add(row.scheme.formation);
    picked.push(row);
  }
  if (crossBest) picked.push(crossBest);

  const fitSchemes: FitScheme[] = picked.map(({ scheme, role, score }) => {
    const dots = FORMATIONS[scheme.formation].map(mirrorX);
    const at = snap(dots, mirrorX(scheme.at));
    const move = role.move ? moveTarget(at, [flip ? -role.move[0] : role.move[0], role.move[1]], dots) : null;
    return {
      formation: scheme.formation,
      slot: lc(role.name),
      fm: fmName(role.fm, role.name),
      oop: oopFor(scheme.oop),
      tag: lc(scheme.tag),
      why: lc(scheme.why),
      score: Math.round(score),
      level: level(score, input.lang),
      dots,
      at,
      move,
      moveLabel: role.move && role.moveLabel ? lc(role.moveLabel) : null,
      cross: Boolean(role.gate),
      evidence: evidenceFor(role),
    };
  });

  const nativeRoles = roles.filter((row) => !row.role.gate);
  const crossRole = roles.find((row) => row.role.gate && row.score >= CROSS_MIN) ?? null;
  const roleRows = [...nativeRoles.slice(0, crossRole ? 2 : 3), ...(crossRole ? [crossRole] : [])];
  const fitRoles: FitRole[] = roleRows.map(({ role, score }, index) => ({
    name: lc(role.name),
    fm: fmName(role.fm, role.name),
    oop: (() => {
      const home = def.schemes.find((scheme) => scheme.roles[0] === role.key) ?? def.schemes.find((scheme) => scheme.roles.includes(role.key));
      return home ? oopFor(home.oop) : null;
    })(),
    blurb: lc(role.blurb),
    score: Math.round(score),
    level: role.gate ? (en ? "Adaptation" : "Adaptação") : index === 0 ? (en ? "Main" : "Principal") : en ? "Alternative" : "Alternativa",
    main: index === 0,
    cross: Boolean(role.gate),
    evidence: evidenceFor(role),
  }));

  const top = natives[0] ?? null;
  const crossPick = crossBest ?? (crossRole ? ranked.find((row) => row.role === crossRole.role) ?? null : null);
  const cross: FitCross | null = crossPick?.role.reason
    ? { name: lc(crossPick.role.name), reason: lc(crossPick.role.reason), formation: crossPick.scheme.formation, tag: lc(crossPick.scheme.tag) }
    : null;

  const bestRole = nativeRoles[0]?.role ?? roles[0].role;
  const forms = fitSchemes.filter((s) => !s.cross).slice(0, 2).map((s) => `**${s.formation}**`);
  const roleName = `**${lc(bestRole.name).toLowerCase()}**`;
  const crossText = cross
    ? en
      ? ` As an adaptation, he can also play as **${cross.name.toLowerCase()}**.`
      : ` Como adaptação, pode ainda atuar como **${cross.name.toLowerCase()}**.`
    : "";
  const verdict = en
    ? `By profile and data, the strongest read is a ${roleName} — best placed in ${forms.join(" or ")}.${crossText}`
    : `Pelo perfil e pelos dados, a leitura mais forte é de ${roleName} — rende melhor em ${forms.join(" ou ")}.${crossText}`;

  return {
    schemes: fitSchemes,
    roles: fitRoles,
    verdict,
    best: top
      ? {
          role: lc(top.role.name),
          formation: top.scheme.formation,
          tag: lc(top.scheme.tag),
          moveLabel: top.role.move && top.role.moveLabel ? lc(top.role.moveLabel) : null,
        }
      : null,
    cross,
  };
}
