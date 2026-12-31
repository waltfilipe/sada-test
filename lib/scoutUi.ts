import type { PlayerProfile } from "@/lib/types";

/** Maps a profile name to the CSS tone class used for its accent colour. */
export function profileTone(profile: string): string {
  switch (profile) {
    case "Combativo":
      return "combativo";
    case "Defensor de Área":
      return "defensor-area";
    case "Construtor":
      return "construtor";
    case "Posicional":
      return "posicional";
    case "Defensivo":
      return "defensivo";
    case "Híbrido":
      return "hibrido";
    case "Híbrido + Construtor":
      return "hibrido-construtor";
    case "Híbrido + Defensivo":
      return "hibrido-defensivo";
    case "Vertical":
    case "Ruptura":
      return "vertical";
    case "Ofensivo":
      return "ofensivo";
    case "Contenção":
      return "contencao";
    case "Dinâmico":
    case "Box-to-box":
    case "Box to Box":
      return "boxtobox";
    case "Criador":
    case "Driblador":
      return "criador";
    case "Meia Ponta":
      return "meia-ponta";
    case "Armador":
    case "Meia Armador":
      return "armador";
    case "Finalizador":
    case "Meia Atacante":
      return "finalizador";
    case "Alvo":
      return "alvo";
    case "Móvel":
      return "movel";
    default:
      return "hibrido";
  }
}

export function sortPlayers(players: PlayerProfile[], sort: "rating" | "name" | "minutes") {
  const copy = [...players];
  if (sort === "name") return copy.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  if (sort === "minutes") return copy.sort((a, b) => b.minutes - a.minutes);
  return copy.sort((a, b) => positionRating(b) - positionRating(a));
}

/** Highest position-scoped rating in the pool (same order as the athlete strip). */
export function topRatedPlayerId(players: PlayerProfile[]): string {
  if (!players.length) return "";
  return sortPlayers(players, "rating")[0]!.player_id;
}

/**
 * Nota principal do atleta = nota geral (dez/2026). Antes usava a nota do perfil
 * classificado — para Híbrido, a maior das três —, que tem escala mais aberta que a
 * geral e favorecia quem tinha um perfil forte (Igor Fernandes: 7,9 de construtor,
 * 16º na geral). As notas de perfil seguem no card de perfis.
 */
export function positionRating(
  player: Pick<PlayerProfile, "rating"> &
    Partial<Pick<PlayerProfile, "profile" | "position_family" | "ratings" | "hybrid_lean" | "cluster">>,
): number {
  return player.ratings?.geral ?? player.rating;
}
