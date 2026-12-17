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
