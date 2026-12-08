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
  paragraphs: string[];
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

function sectionPhrase(title: string): string {
  const map: Record<string, string> = {
    Defensivos: "o lado defensivo",
    Aéreo: "o jogo aéreo",
    "Duelos Aéreos": "o jogo aéreo",
    Passes: "a qualidade de passe",
    "Dribles e Condução": "a condução e o drible",
    "Condução e Drible": "a condução e o drible",
    "Passes Finais": "o passe final",
    Ofensividade: "a ofensividade",
    Finalização: "a finalização",
  };
  return map[title] ?? lower(title);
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
    paragraphs: [],
  };
  analysis.paragraphs = buildParagraphs(cast, analysis);
  return analysis;
}

function pluralAttr(n: number): string {
  return n === 1 ? "atributo" : "atributos";
}

function buildParagraphs(cast: PlayerProfile[], a: CompareAnalysis): string[] {
  if (cast.length < 2 || !a.attributeTotal) return [];
  const names = cast.map((player) => givenName(player.name));
  const out: string[] = [];

  // 1 — Verdict
  const order = a.attributeWins
    .map((wins, index) => ({ wins, index }))
    .sort((x, y) => y.wins - x.wins);
  const tally = joinPt(order.map(({ wins, index }) => `${names[index]} ${wins}`));
  const tiesText = a.attributeTies
    ? `, com ${a.attributeTies} ${a.attributeTies === 1 ? "empate" : "empates"}`
    : "";
  if (a.overallLeader != null) {
    const lead = a.overallLeader;
    const wins = a.attributeWins[lead]!;
    const second = order.find((o) => o.index !== lead)!;
    const dominance =
      wins - second.wins >= Math.ceil(a.attributeTotal * 0.4)
        ? "domina a comparação"
        : wins - second.wins >= 2
          ? "leva vantagem na comparação"
          : "tem uma leve vantagem";
    const sectionText = a.sectionWins[lead]
      ? ` e lidera ${a.sectionWins[lead]} dos ${a.sections.length} blocos`
      : "";
    out.push(
      `${names[lead]} ${dominance}: vence em ${wins} de ${a.attributeTotal} ${pluralAttr(a.attributeTotal)}${sectionText} (${tally}${tiesText}).`,
    );
  } else {
    out.push(
      `A comparação é equilibrada: nenhum dos atletas se impõe nos ${a.attributeTotal} atributos analisados (${tally}${tiesText}).`,
    );
  }

  // 2 — Rating
  if (a.ratingLeader != null && a.ratingGap >= 0.15) {
    const lead = a.entries[a.ratingLeader]!;
    const others = a.entries.filter((_, i) => i !== a.ratingLeader);
    const best = Math.max(...others.map((entry) => entry.rating));
    const consistent = a.ratingLeader === a.overallLeader;
    out.push(
      `Na avaliação geral da posição, ${givenName(lead.name)} marca ${lead.rating.toFixed(1).replace(".", ",")} contra ${best
        .toFixed(1)
        .replace(".", ",")}${
        consistent
          ? ", o que confirma o que aparece nos atributos."
          : a.overallLeader != null
            ? `, mas ${names[a.overallLeader]} compensa vencendo mais atributos individuais.`
            : "."
      }`,
    );
  }

  // 3 — Strengths per player
  for (let i = 0; i < cast.length; i += 1) {
    const mine = a.attributes
      .filter((attr) => attr.leader === i)
      .sort((x, y) => y.margin - x.margin);
    const sectionsLed = a.sections.filter((section) => section.leader === i).sort((x, y) => y.margin - x.margin);
    if (!mine.length && !sectionsLed.length) continue;

    const parts: string[] = [];
    if (sectionsLed.length) {
      parts.push(`lidera ${joinPt(sectionsLed.slice(0, 3).map((section) => sectionPhrase(section.title)))}`);
    }
    if (mine.length) {
      const top = mine.slice(0, 3);
      const strong = top[0]!;
      const rest = top.slice(1).map((attr) => lower(attr.label));
      const base = `sua maior vantagem está em ${lower(strong.label)} (${intensity(strong.margin)}, +${Math.round(strong.margin)} pts)`;
      parts.push(rest.length ? `${base}, seguido de ${joinPt(rest)}` : base);
    }
    out.push(`${names[i]}: ${parts.join("; ")}.`);
  }

  // 4 — Weak spots of the overall leader
  if (a.overallLeader != null) {
    const lead = a.overallLeader;
    const gaps = a.attributes
      .filter((attr) => attr.leader != null && attr.leader !== lead && attr.scores[lead] != null)
      .sort((x, y) => y.margin - x.margin);
    if (gaps.length && gaps[0]!.margin >= CLEAR_GAP) {
      const worst = gaps[0]!;
      out.push(
        `Ponto de atenção: mesmo na frente, ${names[lead]} perde em ${lower(worst.label)} para ${names[worst.leader!]} ${intensity(worst.margin)}.`,
      );
    }
  }

  // 5 — Context
  const year = new Date().getFullYear();
  const ages = cast.map((player) => (player.birth_year ? year - player.birth_year : null));
  const context: string[] = [];
  if (ages.every((age) => age != null)) {
    const min = Math.min(...(ages as number[]));
    const max = Math.max(...(ages as number[]));
    if (max - min >= 2) {
      const youngest = (ages as number[]).indexOf(min);
      context.push(`${names[youngest]} é o mais novo (${min} anos, contra ${max})`);
    }
  }
  const minutes = cast.map((player) => player.minutes);
  const maxMin = Math.max(...minutes);
  const minMin = Math.min(...minutes);
  if (maxMin > 0 && minMin / maxMin < 0.7) {
    const lowIdx = minutes.indexOf(minMin);
    context.push(`${names[lowIdx]} tem amostra menor (${minMin.toLocaleString("pt-BR")} min contra ${maxMin.toLocaleString("pt-BR")}), o que pede cautela nos números`);
  }
  if (context.length) out.push(`${context.join("; ")}.`);

  // 6 — Profile
  const profiles = cast.map((player) => player.profile);
  if (new Set(profiles).size === 1) {
    out.push(`Os atletas têm o mesmo perfil (${profiles[0]}), então a diferença está na execução, não no estilo.`);
  } else {
    out.push(
      `Os estilos são diferentes: ${joinPt(cast.map((player, i) => `${names[i]} é ${player.profile}`))}. Vale pesar o que o seu modelo de jogo pede.`,
    );
  }

  return out;
}
