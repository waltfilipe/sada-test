/**
 * Aba "Avançado" da ficha (piloto: Série A 2026). Junta os números de coordenadas do SofaScore
 * (data/premium-stats/{liga}-{ano}.json, percentil na posição com 450+ min) e os stats premium
 * que já estão nas linhas (PREMIUM_STAT_LABELS: mapa de ações, finalizações e ligações),
 * em blocos escolhidos para cada posição.
 */
import { flattenAspects } from "@/lib/aspectLookup";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

/** Ligas + temporadas com a aba (uma por vez, para validar). */
export const ADVANCED_SEASONS: Record<string, string[]> = { "serie-a": ["2026"] };

export type AdvancedPremiumRow = {
  min: number;
  pct?: Record<string, number>;
  [block: string]: unknown;
};

type CoordMetric = {
  src: "p";
  key: string;
  label: string;
  help: string;
  dec: number;
  suffix?: string;
  signed?: boolean;
  /** só o percentil (o valor é nota do SofaScore, que fica fora da tela) */
  pctOnly?: boolean;
};
type RowMetric = { src: "a"; label: string; help: string };
type AdvancedMetric = CoordMetric | RowMetric;

const P: Record<string, CoordMetric> = Object.fromEntries(
  (
    [
      ["shot.n", "Chutes sem pênalti", "Finalizações sem pênalti na temporada.", 0],
      ["shot.sq", "Qualidade do chute", "(xGOT − xG) por chute sem pênalti: quanto a batida melhora ou piora a chance. Percentil com 20+ chutes.", 3, "", true],
      ["shot.sq_ot", "Qualidade no gol", "A mesma conta só com os chutes no gol: a colocação da batida.", 3, "", true],
      ["shot.gx", "xGOT − xG total", "Soma da diferença na temporada.", 2, "", true],
      ["xa.xa_p90", "xA pelas coordenadas /90", "xG dos chutes que os passes-chave geraram (passe casado ao chute do companheiro pelas coordenadas).", 2],
      ["xa.xa_kp", "xA por passe-chave", "Qualidade média da chance criada. Percentil com 10+ passes-chave.", 3],
      ["xa.cb_p90", "Passes da linha de fundo para trás /90", "Passe da linha de fundo, fora do corredor central, que volta para a área.", 2],
      ["sca.p90", "Ações que geram chute /90", "Passes-chave + conduções e dribles que terminaram em chute + bolas ganhas que viraram chute.", 2],
      ["sca.xgc_p90", "xG criado /90", "xG dos chutes que essas ações geraram.", 2],
      ["val.net_p90", "Valor com bola /90", "xT ganho com passes certos e conduções menos o xT entregue ao adversário nas perdas.", 3, "", true],
      ["val.gain_p90", "xT ganho /90", "Só o lado positivo: passes certos + conduções.", 3],
      ["loss.n_p90", "Perdas /90", "Passes errados e dribles perdidos. Percentil invertido: menos é melhor.", 2],
      ["loss.danger_p90", "Perdas no próprio terço /90", "Perdas no terço defensivo. Percentil invertido.", 2],
      ["loss.cost_p90", "Custo das perdas /90", "Ameaça (xT) que o adversário ganha no ponto de cada perda. Percentil invertido.", 3],
      ["def.val_p90", "Valor defensivo /90", "Ameaça (xT) do adversário tirada nas ações defensivas: desarme, interceptação, bloqueio, rebatida, recuperação.", 3],
      ["press.p90", "Bolas ganhas no alto /90", "Bola ganha no campo de ataque.", 2],
      ["press.shot_p90", "Pressão que virou chute /90", "Bola ganha no alto seguida de chute.", 3],
      ["prog.total_m_p90", "Metros para frente /90", "Metros ganhos rumo ao gol com passes certos de bola rolando + conduções.", 0, " m"],
      ["prog.pass_m_p90", "Metros por passe /90", "A parte dos passes.", 0, " m"],
      ["prog.carry_m_p90", "Metros por condução /90", "A parte das conduções.", 0, " m"],
      ["prog.carry_share", "Parcela da condução", "Quanto do avanço vem da condução: perfil passador × condutor.", 1, "%"],
      ["recv.xt_mean", "Ameaça média onde toca na bola", "xT médio dos pontos onde o atleta toca na bola. Percentil com 100+ toques.", 4],
      ["recv.ft_in_pct", "Toques no terço final por dentro", "Parcela dos toques no terço final, fora das pontas.", 1, "%"],
      ["recv.z14_pct", "Toques na zona 14", "Parcela dos toques na entrada da área, pelo meio.", 1, "%"],
      ["recv.hs_pct", "Toques nos meios-espaços", "Parcela dos toques nos corredores entre o meio e a ponta, do meio-campo para frente.", 1, "%"],
      ["ctx.r_top", "Rendimento contra os 6 primeiros", "Nota nos jogos contra os 6 primeiros da tabela (45+ min, 3+ jogos). Só o percentil.", 0, "", false, true],
      ["ctx.r_delta", "Jogos grandes × resto", "Nota contra os 6 primeiros menos a nota contra o resto. Percentil alto = cresce nos jogos grandes.", 0, "", false, true],
      ["ctx.npxg90_l", "xG sem pênalti /90 perdendo", "Por 90 min em campo com o time perdendo.", 2],
      ["ctx.npxg90_d", "xG sem pênalti /90 empatando", "Por 90 min em campo com o jogo empatado.", 2],
      ["ctx.npxg90_w", "xG sem pênalti /90 ganhando", "Por 90 min em campo com o time ganhando.", 2],
    ] as [string, string, string, number, string?, boolean?, boolean?][]
  ).map(([key, label, help, dec, suffix, signed, pctOnly]) => [
    key,
    { src: "p", key, label, help, dec, suffix: suffix || undefined, signed, pctOnly },
  ]),
);

const A = (label: string, help: string): RowMetric => ({ src: "a", label, help });
const ROW = {
  carryBox: A("Conduções para Área", "Conduções de fora para dentro da área, por 90 min."),
  carryHalf: A("Conduções Progressivas ao Campo Ofensivo", "Conduções progressivas do próprio campo para o campo adversário, por 90 min."),
  carryThird: A("Conduções Progressivas ao Terço Final", "Conduções de fora para dentro do terço final, por 90 min."),
  oneVOne: A("1v1 Ofensivo no Terço Final", "Dribles tentados no terço final por 90 min e a parcela de certos."),
  gmx: A("Gols − xG (sem pênaltis)", "Gols sem pênalti menos o xG dos chutes: acima de zero = finaliza acima do esperado."),
  xg00: A("xG/90 com o jogo 0 a 0", "xG por 90 min em campo com o jogo empatado em 0 a 0."),
  decisive: A("Gols decisivos", "Gols que empataram o jogo ou puseram o time à frente."),
  points: A("Gols que valeram pontos", "Gol da vitória vale 2, gol que fixou o empate vale 1."),
  carryShot: A("Conduções que viraram finalização", "Conduções que terminaram no ponto do chute do próprio atleta."),
  recovProg: A("Recuperações que viraram progressão", "Bolas recuperadas seguidas de condução ou passe progressivo do atleta."),
};

export type AdvancedBlockSpec = { title: string; icon: string; items: AdvancedMetric[] };

const FINISHING: AdvancedBlockSpec = {
  title: "Finalização",
  icon: "fa-bullseye",
  items: [P["shot.n"], P["shot.sq"], P["shot.sq_ot"], P["shot.gx"], ROW.gmx, ROW.decisive, ROW.points],
};
const PRESS: AdvancedBlockSpec = {
  title: "Pressão",
  icon: "fa-bolt",
  items: [P["press.p90"], P["press.shot_p90"]],
};
const context = (attack: boolean): AdvancedBlockSpec => ({
  title: "Contexto do jogo",
  icon: "fa-scale-balanced",
  items: attack
    ? [P["ctx.r_top"], P["ctx.r_delta"], ROW.xg00, P["ctx.npxg90_l"], P["ctx.npxg90_d"], P["ctx.npxg90_w"]]
    : [P["ctx.r_top"], P["ctx.r_delta"]],
});

/** Blocos por posição: só o que pesa para ela (zagueiro sem xG, atacante sem metros de passe). */
export const ADVANCED_BLOCKS: Record<PositionFamily, AdvancedBlockSpec[]> = {
  zagueiros: [
    {
      title: "Com bola",
      icon: "fa-futbol",
      items: [P["val.net_p90"], P["val.gain_p90"], P["loss.n_p90"], P["loss.danger_p90"], P["loss.cost_p90"]],
    },
    {
      title: "Progressão",
      icon: "fa-arrow-up-right-dots",
      items: [P["prog.total_m_p90"], P["prog.pass_m_p90"], P["prog.carry_m_p90"], P["prog.carry_share"], ROW.carryHalf],
    },
    { title: "Defesa", icon: "fa-shield-halved", items: [P["def.val_p90"], P["press.p90"], ROW.recovProg] },
    context(false),
  ],
  laterais: [
    {
      title: "Com bola",
      icon: "fa-futbol",
      items: [P["val.net_p90"], P["val.gain_p90"], P["loss.n_p90"], P["loss.danger_p90"], ROW.oneVOne],
    },
    {
      title: "Progressão",
      icon: "fa-arrow-up-right-dots",
      items: [P["prog.total_m_p90"], P["prog.pass_m_p90"], P["prog.carry_m_p90"], P["prog.carry_share"], ROW.carryHalf, ROW.carryThird],
    },
    { title: "Criação", icon: "fa-wand-magic-sparkles", items: [P["xa.xa_p90"], P["xa.cb_p90"], P["sca.p90"], P["sca.xgc_p90"]] },
    { title: "Defesa e pressão", icon: "fa-shield-halved", items: [P["def.val_p90"], P["press.p90"], P["press.shot_p90"], ROW.recovProg] },
    { title: "Onde toca na bola", icon: "fa-location-dot", items: [P["recv.xt_mean"], P["recv.ft_in_pct"]] },
    context(false),
  ],
  "meio-campistas": [
    {
      title: "Com bola",
      icon: "fa-futbol",
      items: [P["val.net_p90"], P["val.gain_p90"], P["loss.n_p90"], P["loss.danger_p90"], P["loss.cost_p90"]],
    },
    {
      title: "Progressão",
      icon: "fa-arrow-up-right-dots",
      items: [P["prog.total_m_p90"], P["prog.pass_m_p90"], P["prog.carry_m_p90"], P["prog.carry_share"], ROW.carryHalf, ROW.carryThird],
    },
    { title: "Criação", icon: "fa-wand-magic-sparkles", items: [P["xa.xa_p90"], P["xa.xa_kp"], P["sca.p90"], P["sca.xgc_p90"]] },
    { title: "Defesa e pressão", icon: "fa-shield-halved", items: [P["def.val_p90"], P["press.p90"], P["press.shot_p90"], ROW.recovProg] },
    {
      title: "Onde toca na bola",
      icon: "fa-location-dot",
      items: [P["recv.xt_mean"], P["recv.z14_pct"], P["recv.hs_pct"], P["recv.ft_in_pct"]],
    },
    context(false),
  ],
  extremos: [
    FINISHING,
    {
      title: "Criação",
      icon: "fa-wand-magic-sparkles",
      items: [P["xa.xa_p90"], P["xa.xa_kp"], P["xa.cb_p90"], P["sca.p90"], P["sca.xgc_p90"]],
    },
    {
      title: "Com bola",
      icon: "fa-futbol",
      items: [P["val.net_p90"], P["val.gain_p90"], P["loss.n_p90"], P["loss.cost_p90"], ROW.carryBox, ROW.oneVOne, ROW.carryShot],
    },
    {
      title: "Onde toca na bola",
      icon: "fa-location-dot",
      items: [P["recv.xt_mean"], P["recv.ft_in_pct"], P["recv.z14_pct"], P["recv.hs_pct"]],
    },
    PRESS,
    context(true),
  ],
  atacantes: [
    FINISHING,
    { title: "Criação", icon: "fa-wand-magic-sparkles", items: [P["xa.xa_p90"], P["xa.xa_kp"], P["sca.p90"], P["sca.xgc_p90"]] },
    {
      title: "Com bola",
      icon: "fa-futbol",
      items: [ROW.carryBox, ROW.oneVOne, ROW.carryShot, P["val.net_p90"], P["loss.n_p90"]],
    },
    { title: "Onde toca na bola", icon: "fa-location-dot", items: [P["recv.xt_mean"], P["recv.ft_in_pct"], P["recv.z14_pct"]] },
    PRESS,
    context(true),
  ],
};

export type AdvancedRowView = { label: string; help: string; value: string | null; percentile: number | null; note?: string };
export type AdvancedBlockView = { title: string; icon: string; rows: AdvancedRowView[] };

function coordValue(row: AdvancedPremiumRow, metric: CoordMetric): number | null {
  const [block, field] = metric.key.split(".");
  const data = row[block];
  if (!data || typeof data !== "object") return null;
  const value = (data as Record<string, unknown>)[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatCoord(metric: CoordMetric, value: number | null): string | null {
  if (value == null || metric.pctOnly) return null;
  const text = value.toLocaleString("pt-BR", { minimumFractionDigits: metric.dec, maximumFractionDigits: metric.dec });
  return `${metric.signed && value > 0 ? "+" : ""}${text}${metric.suffix ?? ""}`;
}

/** Stat premium que já está na linha (item, linha do item ou linha extra). */
function rowMetric(player: PlayerProfile, label: string): { value: string | null; percentile: number | null; note?: string } | null {
  for (const item of flattenAspects(player)) {
    if (item.label === label) {
      return {
        value: item.display_value ?? null,
        percentile: item.percentile ?? null,
        note: item.efficiency_value ? `${item.efficiency_value} certos` : undefined,
      };
    }
    const sub = item.sub_metrics?.find((row) => row.label === label) ?? item.extra_metrics?.find((row) => row.label === label);
    if (sub) return { value: sub.display_value ?? null, percentile: sub.percentile ?? null, note: sub.note ?? undefined };
  }
  return null;
}

/** Blocos prontos para a tela; linha sem dado nenhum sai, bloco vazio sai. */
export function advancedBlocks(player: PlayerProfile, family: PositionFamily, row: AdvancedPremiumRow | null): AdvancedBlockView[] {
  const out: AdvancedBlockView[] = [];
  for (const spec of ADVANCED_BLOCKS[family] ?? []) {
    const rows: AdvancedRowView[] = [];
    for (const metric of spec.items) {
      if (metric.src === "p") {
        if (!row) continue;
        const value = coordValue(row, metric);
        const percentile = row.pct?.[metric.key] ?? null;
        if (value == null && percentile == null) continue;
        rows.push({ label: metric.label, help: metric.help, value: formatCoord(metric, value), percentile });
      } else {
        const found = rowMetric(player, metric.label);
        if (!found || (found.value == null && found.percentile == null)) continue;
        rows.push({ label: metric.label, help: metric.help, ...found });
      }
    }
    if (rows.length) out.push({ title: spec.title, icon: spec.icon, rows });
  }
  return out;
}
