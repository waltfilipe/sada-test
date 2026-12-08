import { statSectionsForFamily } from "@/lib/aspectStatSections";
import { playerBlockScores, playerSectionScore } from "@/lib/sectionGrades";
import { positionRating } from "@/lib/scoutUi";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

export type CompareSideKey = "a" | "b" | "c";

/** Minimum gap (0–100 scale) before an attribute counts as won instead of tied. */
const ATTR_TIE_GAP = 4;
const SECTION_TIE_GAP = 5;
const CLEAR_GAP = 15;
const DOMINANT_GAP = 28;

export type CompareEntry = {
  id: string;
  name: string;
  short: string;
  side: CompareSideKey;
  rating: number;
  club: string;
  photo: string | null;
  age: number | null;
};

export type CompareAttribute = {
  label: string;
  section: string;
  scores: (number | null)[];
  /** Index of the winner, or null on a tie. */
  leader: number | null;
  /** Gap between best and second best. */
  margin: number;
};

export type CompareSection = {
  title: string;
  scores: (number | null)[];
  leader: number | null;
  margin: number;
  attributes: CompareAttribute[];
  /** Attribute wins per player inside this section. */
  wins: number[];
};

export type CompareAnalysis = {
  entries: CompareEntry[];
  sections: CompareSection[];
  attributes: CompareAttribute[];
  attributeWins: number[];
  attributeTies: number;
  attributeTotal: number;
  sectionWins: number[];
  sectionTies: number;
  ratingLeader: number | null;
  ratingGap: number;
  /** Overall leader combining attributes, sections and rating. */
  overallLeader: number | null;
  story: CompareStory;
};

export type CompareStrength = {
  index: number;
  /** Blocos que o atleta lidera ("o jogo aéreo"). */
  sections: string[];
  /** Maiores vantagens por atributo. */
  items: { label: string; margin: number; tone: string }[];
};

export type CompareStory = {
  /** Frase-título do confronto. */
  verdict: string;
  /** Complemento do veredito (nota geral). */
  rating: string | null;
  strengths: CompareStrength[];
  attention: string | null;
  notes: string[];
};

const SIDES: CompareSideKey[] = ["a", "b", "c"];

function givenName(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0] ?? name;
  // Abbreviated first names ("N. Acevedo") read better with the surname.
  return first.length <= 2 && parts.length > 1 ? parts[parts.length - 1]! : first;
}

function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0]!;
  return `${parts[0]} ${parts[parts.length - 1]![0]}.`;
}

function joinPt(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} e ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

function lower(label: string): string {
  return label
    .split(" ")
    .map((word) => (/\d|^x[A-Z]/.test(word) ? word : word.toLowerCase()))
    .join(" ");
}

function rank(scores: (number | null)[], tieGap: number): { leader: number | null; margin: number } {
  const ranked = scores
    .map((score, index) => ({ score, index }))
    .filter((item): item is { score: number; index: number } => item.score != null)
    .sort((a, b) => b.score - a.score);
  if (ranked.length < 2) return { leader: null, margin: 0 };
  const margin = ranked[0]!.score - ranked[1]!.score;
  return { leader: margin < tieGap ? null : ranked[0]!.index, margin };
}

function intensity(margin: number): string {
  if (margin >= DOMINANT_GAP) return "por larga margem";
  if (margin >= CLEAR_GAP) return "com clareza";
  return "por pouco";
}

export function buildCompareAnalysis(players: PlayerProfile[], family: PositionFamily): CompareAnalysis {
  const cast = players.filter(Boolean).slice(0, 3);
  const entries: CompareEntry[] = cast.map((player, index) => ({
    id: player.player_id,
    name: player.name,
    short: shortName(player.name),
    side: SIDES[index]!,
    rating: positionRating(player),
    club: player.display_club ?? player.club,
    photo: player.transfermarkt?.photo ?? null,
    age: player.birth_year ? new Date().getFullYear() - player.birth_year : null,
  }));

  const sections: CompareSection[] = [];
  for (const spec of statSectionsForFamily(family)) {
    const sectionScores = cast.map((player) => playerSectionScore(player, family, spec.title) ?? null);
    const perPlayer = cast.map((player) => playerBlockScores(player, family, spec.title));
    const labels = [...new Set(perPlayer.flatMap((rows) => rows.map((row) => row.label)))];

    const attributes: CompareAttribute[] = labels.map((label) => {
      const scores = perPlayer.map((rows) => rows.find((row) => row.label === label)?.score ?? null);
      return { label, section: spec.title, scores, ...rank(scores, ATTR_TIE_GAP) };
    });
    if (!attributes.length && sectionScores.every((score) => score == null)) continue;

    const wins = cast.map(() => 0);
    for (const attr of attributes) if (attr.leader != null) wins[attr.leader]! += 1;
    sections.push({
      title: spec.title,
      scores: sectionScores,
      ...rank(sectionScores, SECTION_TIE_GAP),
      attributes,
      wins,
    });
  }

  const attributes = sections.flatMap((section) => section.attributes);
  const attributeWins = cast.map(() => 0);
  for (const attr of attributes) if (attr.leader != null) attributeWins[attr.leader]! += 1;
  const attributeTies = attributes.filter((attr) => attr.leader == null).length;

  const sectionWins = cast.map(() => 0);
  for (const section of sections) if (section.leader != null) sectionWins[section.leader]! += 1;
  const sectionTies = sections.filter((section) => section.leader == null).length;

  const ratingRank = rank(entries.map((entry) => entry.rating), 0.15);

  // Overall leader: attribute wins decide; rating breaks ties.
  const topWins = Math.max(...attributeWins, 0);
  const topIdx = attributeWins.map((w, i) => (w === topWins ? i : -1)).filter((i) => i >= 0);
  let overallLeader: number | null = null;
  if (topIdx.length === 1 && topWins > 0) overallLeader = topIdx[0]!;
  else if (topIdx.length > 1 && ratingRank.leader != null && topIdx.includes(ratingRank.leader)) {
    overallLeader = ratingRank.leader;
  }

  const analysis: CompareAnalysis = {
    entries,
    sections,
    attributes,
    attributeWins,
    attributeTies,
    attributeTotal: attributes.length,
    sectionWins,
    sectionTies,
    ratingLeader: ratingRank.leader,
    ratingGap: ratingRank.margin,
    overallLeader,
    story: { verdict: "", rating: null, strengths: [], attention: null, notes: [] },
  };
  analysis.story = buildStory(cast, analysis);
  return analysis;
}

function pluralAttr(n: number): string {
  return n === 1 ? "atributo" : "atributos";
}

function fmt(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

function buildStory(cast: PlayerProfile[], a: CompareAnalysis): CompareStory {
  const story: CompareStory = { verdict: "", rating: null, strengths: [], attention: null, notes: [] };
  if (cast.length < 2 || !a.attributeTotal) return story;
  const names = cast.map((player) => givenName(player.name));

  // Veredito
  const order = a.attributeWins.map((wins, index) => ({ wins, index })).sort((x, y) => y.wins - x.wins);
  if (a.overallLeader != null) {
    const lead = a.overallLeader;
    const wins = a.attributeWins[lead]!;
    const second = order.find((o) => o.index !== lead)!;
    const dominance =
      wins - second.wins >= Math.ceil(a.attributeTotal * 0.4)
        ? "domina o confronto"
        : wins - second.wins >= 2
          ? "leva vantagem"
          : "tem leve vantagem";
    story.verdict = `${names[lead]} ${dominance}: vence ${wins} de ${a.attributeTotal} ${pluralAttr(a.attributeTotal)}.`;
  } else {
    story.verdict = `Confronto equilibrado: ninguém se impõe nos ${a.attributeTotal} atributos.`;
  }

  // Nota geral
  if (a.ratingLeader != null && a.ratingGap >= 0.15) {
    const lead = a.entries[a.ratingLeader]!;
    const best = Math.max(...a.entries.filter((_, i) => i !== a.ratingLeader).map((entry) => entry.rating));
    const consistent = a.ratingLeader === a.overallLeader;
    story.rating = `Na nota da posição, ${givenName(lead.name)} tem ${fmt(lead.rating)} contra ${fmt(best)}${
      consistent
        ? ", o que confirma o placar."
        : a.overallLeader != null
          ? `, mas ${names[a.overallLeader]} vence mais atributos individuais.`
          : "."
    }`;
  }

  // Pontos fortes
  for (let i = 0; i < cast.length; i += 1) {
    const mine = a.attributes.filter((attr) => attr.leader === i).sort((x, y) => y.margin - x.margin);
    const sectionsLed = a.sections.filter((section) => section.leader === i).sort((x, y) => y.margin - x.margin);
    story.strengths.push({
      index: i,
      sections: sectionsLed.map((section) => section.title),
      items: mine.slice(0, 3).map((attr) => ({ label: attr.label, margin: attr.margin, tone: intensity(attr.margin) })),
    });
  }

  // Ponto de atenção do líder
  if (a.overallLeader != null) {
    const lead = a.overallLeader;
    const gaps = a.attributes
      .filter((attr) => attr.leader != null && attr.leader !== lead && attr.scores[lead] != null)
      .sort((x, y) => y.margin - x.margin);
    if (gaps.length && gaps[0]!.margin >= CLEAR_GAP) {
      const worst = gaps[0]!;
      story.attention = `Mesmo na frente, ${names[lead]} perde ${intensity(worst.margin)} em ${lower(worst.label)} para ${names[worst.leader!]}.`;
    }
  }

  // Contexto
  const ages = a.entries.map((entry) => entry.age);
  if (ages.every((age) => age != null)) {
    const list = ages as number[];
    const min = Math.min(...list);
    const max = Math.max(...list);
    if (max - min >= 2) story.notes.push(`${names[list.indexOf(min)]} é o mais novo (${min} anos, contra ${max}).`);
  }
  const minutes = cast.map((player) => player.minutes);
  const maxMin = Math.max(...minutes);
  const minMin = Math.min(...minutes);
  if (maxMin > 0 && minMin / maxMin < 0.7) {
    story.notes.push(
      `${names[minutes.indexOf(minMin)]} tem amostra menor (${minMin.toLocaleString("pt-BR")} min contra ${maxMin.toLocaleString("pt-BR")}): leia os números com cautela.`,
    );
  }
  const profiles = cast.map((player) => player.profile);
  story.notes.push(
    new Set(profiles).size === 1
      ? `Mesmo perfil (${profiles[0]}): a diferença está na execução, não no estilo.`
      : `Estilos diferentes: ${joinPt(cast.map((player, i) => `${names[i]} é ${player.profile}`))}.`,
  );

  return story;
}
