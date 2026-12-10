/**
 * "Compilado do ano" do atleta: o mesmo jogador pode ter uma linha por
 * competição (ex.: Série A + Gaúcho), às vezes com ids de identidade
 * distintos. Nos quadros de elenco ele vira UMA linha — minutos e gols
 * somados, nota e perfil ponderados pelos minutos de cada competição.
 *
 * Identidade: union-find sobre athlete_id, person_key e (nome normalizado +
 * ano de nascimento + clube) — a última chave junta o caso em que o pipeline
 * gerou dois athlete_id para o mesmo atleta do mesmo clube.
 */

import { ESTADUAIS_LEVELS } from "./estaduaisHub";
import {
  AT_ARCHETYPE_META,
  EX_ARCHETYPE_META,
  LAT_ARCHETYPE_META,
  MC_ARCHETYPE_META,
  ZAG_ARCHETYPE_META,
} from "./clusterMeta";
import { archetypeClusterSlug } from "./profileShares";
import type { LeagueId } from "./leagues";
import type { PlayerSearchRow, PositionFamily } from "./types";

export type CompiledSource = {
  player_id: string;
  league: LeagueId;
  club: string;
  minutes: number;
  position: string;
  position_family: PositionFamily;
  profile: string;
  rating: number;
};

type Row = PlayerSearchRow & { sourceLeague: LeagueId; profile_shares?: Record<string, number> };

/** Ordem para o ATLETA: nacional primeiro (inclui a D), depois estaduais por nível. */
const NATIONAL_RANK: Record<string, number> = { "serie-a": 0, "serie-b": 1, "serie-c": 2, "serie-d": 3 };
const PLAYER_LEAGUE_RANK: Record<string, number> = {
  ...NATIONAL_RANK,
  ...Object.fromEntries(
    ESTADUAIS_LEVELS.flatMap((level, index) => level.members.map((member) => [member.id, 4 + index])),
  ),
};

export type CompiledRow<T extends Row> = T & {
  /** Linhas de origem (mais minutos primeiro) quando o atleta jogou 2+ competições. */
  compiledFrom?: CompiledSource[];
};

function fold(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function identityKeys(row: Row): string[] {
  const keys: string[] = [];
  if (row.athlete_id) keys.push(`a:${row.athlete_id}`);
  if (row.person_key) keys.push(`p:${row.person_key}`);
  if (row.birth_year && row.club) keys.push(`n:${fold(row.name)}|${row.birth_year}|${fold(row.club)}`);
  if (!keys.length) keys.push(`r:${row.sourceLeague}:${row.player_id}`);
  return keys;
}

const FAMILY_ARCHETYPES: Record<PositionFamily, string[]> = {
  zagueiros: ZAG_ARCHETYPE_META.map((m) => m.archetype),
  laterais: LAT_ARCHETYPE_META.map((m) => m.archetype).filter((a) => a !== "Híbrido"),
  "meio-campistas": MC_ARCHETYPE_META.map((m) => m.archetype).filter((a) => a !== "Híbrido"),
  extremos: EX_ARCHETYPE_META.map((m) => m.archetype).filter((a) => a !== "Híbrido"),
  atacantes: AT_ARCHETYPE_META.map((m) => m.archetype).filter((a) => a !== "Híbrido"),
};

/** Perfil do compilado: rótulo que domina os minutos ou, se dividido, o arquétipo com maior fatia ponderada. */
function compiledProfile(
  family: PositionFamily,
  rows: Row[],
): { profile: string; shares: Record<string, number> | undefined } {
  const same = rows.filter((row) => row.position_family === family);
  const total = same.reduce((sum, row) => sum + row.minutes, 0) || 1;
  const labelMinutes = new Map<string, number>();
  for (const row of same) labelMinutes.set(row.profile, (labelMinutes.get(row.profile) ?? 0) + row.minutes);

  const withShares = same.filter((row) => row.profile_shares);
  let shares: Record<string, number> | undefined;
  if (withShares.length) {
    const sharesTotal = withShares.reduce((sum, row) => sum + row.minutes, 0) || 1;
    shares = {};
    for (const row of withShares) {
      for (const [key, value] of Object.entries(row.profile_shares ?? {})) {
        shares[key] = (shares[key] ?? 0) + (value * row.minutes) / sharesTotal;
      }
    }
    for (const key of Object.keys(shares)) shares[key] = Math.round(shares[key]! * 10) / 10;
  }

  const [topLabel, topMinutes] = [...labelMinutes.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (topMinutes / total >= 0.6 || !shares) return { profile: topLabel || same[0]?.profile || "", shares };

  const ranked = FAMILY_ARCHETYPES[family]
    .map((archetype) => ({ archetype, share: shares![archetypeClusterSlug(archetype) ?? ""] ?? 0 }))
    .sort((a, b) => b.share - a.share);
  const best = ranked[0];
  if (!best) return { profile: topLabel, shares };
  const hasHybrid = family !== "zagueiros";
  return { profile: hasHybrid && best.share < 50 ? "Híbrido" : best.archetype, shares };
}

/**
 * Uma linha por atleta. A linha-base (identidade, clube, foto, player_id) é a
 * da competição nacional — em empate, a de mais minutos; os números são do
 * ano inteiro.
 */
export function compileAthleteRows<T extends Row>(rows: T[]): CompiledRow<T>[] {
  // Union-find com restrição: cada linha é um nó `#i` que se liga às suas
  // chaves de identidade. Um conjunto guarda a faixa de anos de nascimento das
  // linhas que já contém; a junção é recusada se a faixa passar de 1 ano. Assim
  // um athlete_id ou id TM trocado no pipeline (ex.: Lucas Santos 1993 com o id
  // do Paulinho 1997) não encadeia duas pessoas.
  const parent = new Map<string, string>();
  const years = new Map<string, [number, number] | null>();
  const node = (key: string, year: number | null = null) => {
    if (!parent.has(key)) {
      parent.set(key, key);
      years.set(key, year ? [year, year] : null);
    }
  };
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let cursor = key;
    while (parent.get(cursor) !== root) {
      const next = parent.get(cursor)!;
      parent.set(cursor, root);
      cursor = next;
    }
    return root;
  };
  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    const ya = years.get(ra) ?? null;
    const yb = years.get(rb) ?? null;
    let merged: [number, number] | null = ya ?? yb;
    if (ya && yb) {
      merged = [Math.min(ya[0], yb[0]), Math.max(ya[1], yb[1])];
      if (merged[1] - merged[0] > 1) return;
    }
    parent.set(ra, rb);
    years.set(rb, merged);
  };

  rows.forEach((row, index) => {
    const self = `#${index}`;
    node(self, row.birth_year ?? null);
    for (const key of identityKeys(row)) {
      node(key);
      union(self, key);
    }
  });

  const groups = new Map<string, T[]>();
  rows.forEach((row, index) => {
    const root = find(`#${index}`);
    const list = groups.get(root);
    if (list) list.push(row);
    else groups.set(root, [row]);
  });

  const out: CompiledRow<T>[] = [];
  for (const group of groups.values()) {
    // Mesma liga duas vezes = homônimos/linhas distintas — não compila.
    const leagues = new Set(group.map((row) => row.sourceLeague));
    if (group.length === 1 || leagues.size !== group.length) {
      out.push(...group);
      continue;
    }
    const byRank = [...group].sort(
      (a, b) =>
        (PLAYER_LEAGUE_RANK[a.sourceLeague] ?? 50) - (PLAYER_LEAGUE_RANK[b.sourceLeague] ?? 50) ||
        b.minutes - a.minutes,
    );
    const base = byRank[0]!;
    const byMinutes = [...group].sort((a, b) => b.minutes - a.minutes);
    const minutes = group.reduce((sum, row) => sum + row.minutes, 0);
    const weight = minutes || group.length;
    const rating =
      Math.round(
        (group.reduce((sum, row) => sum + row.rating * (minutes ? row.minutes : 1), 0) / weight) * 10,
      ) / 10;
    // Família/posição do compilado: onde ele mais jogou no ano.
    const main = byMinutes[0]!;
    const family = main.position_family;
    const { profile, shares } = compiledProfile(family, group);
    out.push({
      ...base,
      position: main.position,
      position_family: family,
      foot: base.foot ?? main.foot,
      height: base.height ?? main.height,
      transfermarkt: base.transfermarkt ?? group.find((row) => row.transfermarkt?.photo)?.transfermarkt,
      minutes,
      goals: group.reduce((sum, row) => sum + (row.goals ?? 0), 0),
      assists: group.reduce((sum, row) => sum + (row.assists ?? 0), 0),
      rating,
      profile,
      profile_shares: shares,
      compiledFrom: byMinutes.map((row) => ({
        player_id: row.player_id,
        league: row.sourceLeague,
        club: row.club,
        minutes: row.minutes,
        position: row.position,
        position_family: row.position_family,
        profile: row.profile,
        rating: row.rating,
      })),
    });
  }
  return out;
}

/** Índice player_id → linha compilada (qualquer linha de origem resolve). */
export function compiledIndex<T extends Row>(rows: CompiledRow<T>[]): Map<string, CompiledRow<T>> {
  const index = new Map<string, CompiledRow<T>>();
  for (const row of rows) {
    index.set(row.player_id, row);
    for (const source of row.compiledFrom ?? []) if (!index.has(source.player_id)) index.set(source.player_id, row);
  }
  return index;
}
