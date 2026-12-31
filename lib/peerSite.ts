import { BRASILEIRAO_LEAGUES, LEAGUES } from "@/lib/leagues";

/**
 * Ponte de similares entre os sites SADA (Brasil ↔ Latam).
 *
 * Cada site expõe o pool de uma posição + liga + temporada em `/api/similar-pool`
 * (sem os campos pesados) e a lista de ligas em `/api/similar-pool?list=1`. O
 * `/api/similar` aceita ligas `peer:<id>` no `to`: busca o pool no outro site e
 * calcula a similaridade junto com as ligas daqui, na mesma régua.
 *
 * Origem do outro site: `NEXT_PUBLIC_SADA_PEER_ORIGIN` (sem barra no fim); vazio
 * desliga a ponte. Opcional: `SADA_PEER_TOKEN` (mesmo valor nos dois sites) exige
 * o header `x-sada-peer` no pool exportado.
 */

/** Este site, como o outro o mostra. */
export const SITE_NAME = "SADA Brasil";

export const PEER_NAME = "SADA Latam";

export const PEER_ORIGIN = (process.env.NEXT_PUBLIC_SADA_PEER_ORIGIN ?? "https://sada-latinoamerica.vercel.app").replace(
  /\/+$/,
  "",
);

export const PEER_PREFIX = "peer:";

export type PeerLeague = { id: string; name: string; group: string };

export function isPeerToken(value: string | undefined | null): value is string {
  return Boolean(value && value.startsWith(PEER_PREFIX));
}

export function peerLeagueId(token: string): string {
  return token.slice(PEER_PREFIX.length);
}

/** Ligas deste site para os seletores (Comparar), agrupadas como na tela inicial. */
export function localLeagueOptions(): PeerLeague[] {
  return LEAGUES.map((league) => ({
    id: league.id,
    name: league.name,
    group: BRASILEIRAO_LEAGUES.some((b) => b.id === league.id) ? "Brasileirão" : "Estaduais",
  }));
}

/**
 * Página de similares do PDF: só as divisões do mesmo nível no outro site.
 * Série A ↔ primeiras divisões de Argentina, Uruguai, Colômbia e Equador;
 * Séries B e C ↔ segundas divisões desses países. Liga fora da tabela: todas.
 */
const BR_FIRST = ["serie-a"];
const BR_SECOND = ["serie-b", "serie-c"];
const LATAM_FIRST = ["arg-primera", "uru-primera", "col-primera", "ecu-primera"];
const LATAM_SECOND = ["arg-nacional", "uru-segunda", "col-segunda", "ecu-segunda"];
const PEER_LEVEL_TARGETS: Record<string, string[]> = {
  "serie-a": LATAM_FIRST,
  "serie-b": LATAM_SECOND,
  "serie-c": LATAM_SECOND,
  ...Object.fromEntries(LATAM_FIRST.map((id) => [id, BR_FIRST])),
  ...Object.fromEntries(LATAM_SECOND.map((id) => [id, BR_SECOND])),
};

export function peerLevelLeagues<T extends { id: string }>(league: string, peers: T[]): T[] {
  // outras ligas do Latam: primeira divisão ↔ Série A; segunda ↔ Séries B e C
  const targets =
    PEER_LEVEL_TARGETS[league] ??
    (/-primera$/.test(league) ? BR_FIRST : /-(segunda|nacional|ascenso)$/.test(league) ? BR_SECOND : undefined);
  if (!targets) return peers;
  return peers.filter((item) => targets.includes(item.id));
}
