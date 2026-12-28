/**
 * Tooltips ⓘ exibidos ao lado dos títulos de aspectos/stats.
 * Chave = label do aspecto (como vem nos dados) ou título exibido.
 */
export const STAT_TOOLTIPS: Record<string, string> = {
  "Eficiência Defensiva":
    "Agrupa três leituras do impacto defensivo: Erros Totais (quanto menos, melhor), Ações sem Bola/90 (duelos vencidos + recuperações + interceptações + rebatidas + chutes bloqueados) e o Índice de Eficiência (saldo entre ações e custos com shrinkage por minutagem). Selo só quando as três ficam acima da média.",
  "Índice de Eficiência":
    "Saldo defensivo do atleta: duelos vencidos, interceptações, rebatidas e chutes bloqueados/90 menos faltas e duelos perdidos/90 (excluindo os que viraram falta, para não contar duas vezes), com shrinkage por minutagem e z-scores winsorizados. Positivo = acima da média; negativo = abaixo.",
  "Ações sem Bola/90":
    "Soma por 90 minutos de duelos defensivos vencidos, recuperações de bola, interceptações, rebatidas e chutes bloqueados.",
  "Gols − xG (sem pênaltis)":
    "Gols sem pênalti menos o xG sem pênalti (mapa de chutes do SofaScore): positivo = marcou mais do que as chances valiam.",
  "xG/90 com o jogo 0 a 0":
    "xG dos chutes dados com o placar 0 a 0, por 90 minutos em campo nesse trecho: quanto o atleta cria antes de o jogo abrir.",
  "Conduções que viraram finalização":
    "Conduções que acabam no ponto de um chute do próprio atleta, no mesmo jogo, por 90 minutos. Sem pênalti e falta direta. Percentil contra a posição na liga.",
  "Recuperações que viraram progressão":
    "Desarmes, interceptações e recuperações em que o próprio atleta seguiu, do mesmo ponto, com condução progressiva ou passe progressivo certo, por 90 minutos. Percentil contra a posição na liga.",
  "Gols decisivos":
    "Gols que empataram o jogo (o time perdia por 1) ou puseram o time à frente (estava empatado). Percentil pelos decisivos por 90.",
  "Gols que valeram pontos":
    "Gol da vitória (o gol que o adversário não alcançou, +2 pontos) ou o gol que fixou o empate (+1). Percentil pelos pontos somados.",
  "Ações sem bola":
    "Soma por 90 minutos de duelos defensivos, rebatidas, interceptações, chutes bloqueados e recuperações de bola.",
  Recuperações:
    "Bolas recuperadas por 90 minutos: posse retomada após disputa, segunda bola ou bola solta.",
  "Passes Criativos":
    "Soma de Passes em Profundidade/90 + Passes Inteligentes/90 (through balls e smart passes): bolas que quebram linhas e criam chances de finalização.",
  "Passes Chave":
    "Passes decisivos certos por 90 minutos: assistências para remate, passes para a área, passes chave e passes em profundidade.",
  Assistências:
    "Criação de gols na temporada: pré-assistências, assistências esperadas (xA) e assistências totais.",
  "Faltas por 90": "Faltas cometidas por 90 minutos.",
  "Faltas Sofridas": "Faltas sofridas por 90 minutos.",
  CPPA:
    "CPPA = Cruzamentos Para a Pequena Área. Cruzamentos certos que chegam à área de baliza (a pequena área), por 90 minutos.",
};
