import type { LeagueId } from "./leagues";

export type PositionFamily =
  | "zagueiros"
  | "laterais"
  | "meio-campistas"
  | "extremos"
  | "atacantes";

export type AspectStat = {
  label: string;
  percentile: number;
};

export type AccuracyBadgeKind = "gold" | "silver" | "bronze";

/** Faixa central da projeção de minutos (percentis 25–75% calibrados) + de onde vem o número. */
export type ProjectionRange = {
  /** percentil pessimista (já invertido nas métricas adversas) */
  lo: number;
  hi: number;
  /** parcela do número que vem da amostra do próprio atleta (0–1) */
  weight: number;
  /** o restante vem do histórico do atleta (ridge) ou da média da divisão */
  prior: "historico" | "divisao";
};

export type AspectSubMetric = {
  label: string;
  percentile: number;
  projection?: ProjectionRange;
  display_value?: string;
  efficiency_pct?: number;
  efficiency_value?: string | null;
  /** Linha de apoio abaixo da barra (ex.: "17 gols · xG 15,4"). */
  note?: string;
};

export type AspectItem = {
  label: string;
  grade: string;
  stats: AspectStat[];
  /**
   * Linhas extras exibidas no fim do card, fora de `sub_metrics` (não entram na nota da seção
   * nem no selo) — ex.: contexto das finalizações (scripts/apply_shot_aspects.py).
   */
  extra_metrics?: AspectSubMetric[];
  /** Expandable metric card. */
  kind?: "default" | "pass_certos" | "metric" | "metric_group" | "def_efficiency_group" | "construction_share";
  certos_per90?: number;
  percentile?: number;
  display_value?: string;
  /** Player share % for construction profile bars. */
  share_pct?: number;
  /** Position pool average share % (bar center). */
  pool_avg_pct?: number;
  /** Max % shown on the construction bar scale. */
  scale_max_pct?: number;
  /** Gradient bar variant for perfil de construção. */
  bar_key?: "pass_tendency" | "progressive_share" | "def_contact_style" | "def_foul_style";
  axis_left?: string;
  axis_right?: string;
  efficiency_pct?: number;
  efficiency_value?: string | null;
  /** Projeção de minutos: faixa e origem do volume / da eficiência. */
  projection?: ProjectionRange;
  efficiency_projection?: ProjectionRange;
  /** @deprecated computed in UI from volume + efficiency percentiles */
  accuracy_badge?: AccuracyBadgeKind | null;
  /** Nested rows for Saldo Defensivo group. */
  sub_metrics?: AspectSubMetric[];
  /** Header badge pair: ações c/ êxito × eficiência def. */
  pair_badge?: number[] | null;
};

export type TransfermarktInfo = {
  id: string | null;
  photo: string | null;
  market_value: string | null;
  market_value_eur: number | null;
  contract_until: string | null;
  contract_remaining: string | null;
  on_loan_from?: string | null;
  club: string | null;
  profile_url: string | null;
} | null;

import type { PositionCluster, ZagArchetype, ZagCluster, ZagClusterShares, ZagArchetypeRatings } from "@/lib/clusterMeta";

export type { PositionCluster, ZagArchetype, ZagCluster, ZagClusterShares, ZagArchetypeRatings };

export type PlayerSummary = {
  player_id: string;
  /** Id estável do registro cross-temporada (ath-XXXXXX) — join canônico entre ligas/anos. */
  athlete_id?: string | null;
  /** Chave derivada da resolução de identidade (debug/rastreio). */
  person_key?: string | null;
  name: string;
  /** Nome cru da fonte (Wyscout/export) — preservado quando `name` carrega o cartão canônico (name_display). */
  name_raw?: string | null;
  /** Nome de exibição canônico do atleta (override em identity-overrides.json) — promovido a `name` na fronteira. */
  name_display?: string | null;
  /** Qualificador backend de homônimo ("Zé Vitor (zagueiro)") — auditoria/curadoria apenas, nunca renderizar. */
  identity_label?: string | null;
  club: string;
  label: string;
  /** Campeonato real do atleta dentro da liga (ex.: "Paulista A2" em est-nv2). */
  competition?: string | null;
  position: string;
  position_family: PositionFamily;
  nationality: string | null;
  birth_year: number | null;
  height: number | null;
  foot: string | null;
  minutes: number;
  /** Share of competition minutes relative to the season leader in the pool (0–100). */
  minutes_pct?: number | null;
  rating: number;
  profile: string;
  hybrid_lean?: string | null;
  cluster?: PositionCluster | null;
  transfermarkt?: TransfermarktInfo;
  /** Estimativa de valor de mercado do modelo SADA v4 (€). Exibida com asterisco quando não há valor TM. */
  sada_value?: number | null;
};

export type Tendencies = {
  construcao: number;
  ofensividade: number;
  def1v1: number;
  contencao: number;
  duelo_aereo: number;
};

/** Summary enriched with the fields the advanced search needs to filter on. */
export type PlayerSearchRow = PlayerSummary & {
  /** Set on cross-league views (ex.: elenco / time sombra). */
  sourceLeague?: LeagueId;
  goals: number;
  assists: number;
  tendencies: Tendencies;
  /** Stat badges earned on the position page. */
  badges: string[];
  /** Numeric axes already used by scatter, so filters can sort without the full profile. */
  scatter?: Record<string, number>;
  /** Flat aspect stats for per-stat filtering ("Duelos Defensivos/90", "Eficiência X" 0–100, signed scores). */
  stats?: Record<string, number>;
  /** Downsampled touch map for the filter-card preview. */
  heatmap?: PlayerHeatmapData;
};

export type PlayerHeatmapData = {
  tournament_id?: number;
  season_id?: number;
  scope?: string;
  competition?: string | null;
  point_count?: number;
  points: { x: number; y: number; w?: number }[];
  image_url?: string | null;
};

export type PlayerPhysicalRun = {
  source?: string;
  competition?: string;
  position_pool: string;
  position_pool_size: number;
  matches: number;
  minutes: number;
  kilometers_p90: number;
  top_speed: number;
  /** Média da velocidade máxima de cada jogo (45+ min, 3+ jogos) e quantos jogos entraram. */
  avg_top_speed?: number;
  avg_top_matches?: number;
  sprints_p90: number;
  running_km_p90: number;
  high_speed_km_p90: number;
  sprinting_km_p90: number;
  percentiles: Partial<
    Record<
      | "kilometers_p90"
      | "top_speed"
      | "sprints_p90"
      | "running_km_p90"
      | "high_speed_km_p90"
      | "sprinting_km_p90"
      | "avg_top_speed",
      number
    >
  >;
  ranks: Partial<
    Record<
      | "kilometers_p90"
      | "top_speed"
      | "sprints_p90"
      | "running_km_p90"
      | "high_speed_km_p90"
      | "sprinting_km_p90"
      | "avg_top_speed",
      number
    >
  >;
};

export type CrossSeasonMetricPrior = {
  /** Ridge prediction of the athlete's per-90 level (or % rate). */
  predicted: number;
  /** Leave-one-out RMSE of the ridge model for this metric (out-of-sample error of `predicted`). */
  resid_sd?: number;
  /** Mean nineties of the seasons used to train the model (observation noise inside resid_sd). */
  train_n90?: number;
  role_change_flag?: boolean;
};

export type CrossSeasonProjection = {
  seasons: { year: string; league: string; minutes: number; club?: string }[];
  metrics: Record<string, CrossSeasonMetricPrior>;
};

/** Uma mudança de clube do atleta entre passagens consecutivas (person_key). */
export type TransferLeg = {
  from_club: string;
  from_league?: string | null;
  from_season?: string | null;
  to_club: string;
  to_league?: string | null;
  to_season?: string | null;
  /** ISO date from Transfermarkt; null = janela da temporada apenas. */
  date?: string | null;
  fee?: string | null;
  kind?: "permanent" | "loan" | "free" | "return";
};

/**
 * Saída do atleta do clube exibido nesta linha — ele deixou a competição/clube
 * (transferência durante ou após a temporada, inclusive para o exterior).
 */
export type PlayerDeparture = {
  to_club: string;
  to_league?: string | null;
  to_season?: string | null;
  date?: string | null;
  fee?: string | null;
  kind?: "permanent" | "loan" | "free" | "return";
};

export type SeasonMetaProfile = {
  label: string;
  share: number;
  rank: number | null;
  grade: string | null;
};

export type SeasonMeta = {
  pool_size: number;
  profiles: SeasonMetaProfile[];
};

export type DisciplineInfo = {
  fouls_per90: number | null;
  fouls_total: number | null;
  yellow_per90: number;
  yellow_total: number;
  red_per90: number;
  red_total: number;
  pool?: {
    fouls_per90?: number;
    yellow_per90?: number;
    red_per90?: number;
  };
};

/** Progressão esperada (scripts/apply_xprog.py): passes progressivos/90 reais vs. esperados por volume, precisão e estilo do time. */
export type XProg = {
  actual: number;
  expected: number;
  delta: number;
  delta_pct: number;
  passes90: number;
  pass_pct: number;
  team_p90: number;
  sd: number;
  r2: number;
  n: number;
  low_sample: boolean;
  acc_actual?: number;
  acc_expected?: number;
  acc_delta?: number;
  acc_r2?: number;
};

/** Risco e valor do passe (scripts/apply_pass_value.py): xPass (acerto esperado) e xPV (valor do destino). */
export type PassValue = {
  passes: number;
  minutes: number;
  /** Acerto real e esperado pelo xPass (%). */
  acc: number;
  acc_exp: number;
  /** Acerto acima do esperado (p.p.), total / curtos / longos. */
  coe: number;
  coe_short: number | null;
  coe_long: number | null;
  long_share: number;
  /** xPV médio por passe certo (0–1) e somado por 90. */
  xpv_pass: number | null;
  xpv_p90: number;
  xpv_res_p90: number;
  low_sample: boolean;
  /** Passe de perigo: passe certo com xKP (chance de virar passe-chave) ≥ corte fixo europeu (P96). */
  danger_n?: number;
  danger_p90?: number;
  /** Tentativas de perigo (inclui as erradas) e o acerto nelas — bruto e encolhido para a posição. */
  danger_try_n?: number;
  danger_try_p90?: number;
  danger_acc?: number | null;
  danger_acc_adj?: number;
  danger_acc_lo?: number;
  danger_acc_hi?: number;
  danger_acc_pos?: number | null;
  /** Soma de xKP dos passes certos por 90 (valor contínuo, "assistência esperada sem o chute"). */
  xkp_p90?: number;
  /** Progressão difícil: avança 20 m+ com xPass < 0,85 (leitura dos zagueiros). */
  hard_prog_n?: number;
  hard_prog_p90?: number;
  /** Família do modelo xPass usada (gk/cb/fb/mf/fw — zagueiro × lateral pela origem dos passes). */
  xpass_family?: string | null;
  /** Encolhido para a média da posição (bayes empírico) + faixa de 80% e média da posição. */
  coe_se?: number;
  coe_adj?: number;
  coe_lo?: number;
  coe_hi?: number;
  coe_pos?: number | null;
  xpv_se?: number | null;
  xpv_n?: number;
  xpv_adj?: number;
  xpv_lo?: number;
  xpv_hi?: number;
  xpv_pos?: number | null;
  /** Cruzamentos fora do acerto esperado: acerto real, faixa de Wilson 80% e média da posição. */
  cross_n?: number;
  cross_acc?: number | null;
  cross_adj?: number;
  cross_lo?: number;
  cross_hi?: number;
  cross_pos?: number | null;
  games?: number;
  until?: string | null;
};

/** Onde o atleta jogou, partida a partida (SofaScore) — scripts/apply_match_ratings.py. */
export type MatchPositionRole = {
  code: string;
  label: string;
  games: number;
  starts: number;
  minutes: number;
  share: number;
  /** posição média (coordenadas SofaScore: x 0 próprio gol → 100 gol adversário; y 0 direita → 100 esquerda) */
  x: number | null;
  y: number | null;
  rating: number | null;
  formation: string | null;
};

/** Vaga do atleta num esquema: "Volante pela direita" no 4-2-3-1 + posição média de cada vaga do XI. */
export type MatchPositionShape = {
  formation: string;
  /** 0 = goleiro; 1..10 na ordem do XI do SofaScore (cada linha da direita para a esquerda) */
  slot: number;
  code: string;
  side: "R" | "C" | "L" | null;
  label: string;
  games: number;
  starts: number;
  minutes: number;
  share: number;
  rating: number | null;
  /** posição média (SofaScore x, y) de cada vaga 0..10; null = sem dado */
  pts: ([number, number] | null)[];
};

export type MatchPositions = {
  source: string;
  league?: string;
  games: number;
  starts: number;
  minutes: number;
  rating: number | null;
  rating_games: number;
  roles: MatchPositionRole[];
  /** Vagas no esquema (formação + vaga no XI), com o desenho médio do time. */
  shapes?: MatchPositionShape[];
  /** [x, y, índice em roles, minutos] — um por jogo */
  points: [number, number, number, number][];
};

/** Colocações no Big Board: [posição, total]. */
export type BigBoardRank = {
  /** Índice da posição na régua da Série A (6,70 = atleta médio). Não é a nota SADA. */
  level: number;
  /** Série cujo board é citado. */
  board: string;
  overall: [number, number];
  league: [number, number];
  position: [number, number];
  position_league: [number, number];
};

export type PlayerProfile = PlayerSummary & {
  big_board?: BigBoardRank;
  /** ficha adaptada a outra posição (scripts/build_alt_positions.py) */
  alt_position?: { family: PositionFamily; home_family?: PositionFamily; home_position?: string; minutes: number; share: number };
  xprog?: XProg;
  pass_value?: PassValue;
  match_positions?: MatchPositions;
  /** Funções por posição (estrelas) — scripts/build_role_fit.py. */
  role_fit?: import("./roles").RoleFitBlock | null;
  /** id SofaScore carimbado (stamp_sofascore_ids.py) */
  sofascore_id?: string | number | null;
  cross_season?: CrossSeasonProjection;
  /** Comprimento médio de passes (m) — entrada opcional de similaridade, fora dos cards do dossiê. */
  pass_distance_m?: number | null;
  /** Clube real do atleta nesta liga quando a linha usa clube-artefato do export (ex.: "Grêmio" na B-2026 → exibe CRB). */
  display_club?: string | null;
  /** Presente quando esta linha é a última passagem do atleta pelo clube (ele saiu). */
  departure?: PlayerDeparture | null;
  /** Filled by /api/player-season for the peek popup. */
  season_meta?: SeasonMeta;
  /** Jogador médio sintético (/api/avg-player) — temporadas combinadas na média. */
  media_seasons?: string[];
  /** Linha de outra liga/site no Comparar (/api/compare-row): tamanho do pool da posição na liga dela. */
  pool_size?: number;
  /** Liga da linha externa no Comparar (id local ou `peer:<id>`), nome exibido, site e ficha. */
  ext_league?: string;
  ext_league_name?: string;
  ext_site?: string | null;
  ext_url?: string | null;
  goals: number;
  assists: number;
  heatmap?: PlayerHeatmapData;
  physical_run?: PlayerPhysicalRun;
  ratings: {
    geral: number;
    [profileKey: string]: number;
  };
  ranks: {
    geral: number;
    [profileKey: string]: number;
  };
  profile_shares: Record<string, number>;
  tendencies: Tendencies;
  aspects: {
    defensivos?: AspectItem[];
    aereo?: AspectItem[];
    construcao: AspectItem[];
    perfil_construcao?: AspectItem[];
    perfil_defensivo?: AspectItem[];
    ofensivos?: AspectItem[];
    terco_final?: AspectItem[];
    passes_finais?: AspectItem[];
    conducao_drible?: AspectItem[];
    finalizacao?: AspectItem[];
    ofensividade?: AspectItem[];
  };
  profiles_available: string[];
  scatter: Record<string, number>;
  discipline?: DisciplineInfo;
};

export type SiteMeta = {
  league_id?: string;
  league: string;
  season: string;
  source: string;
  heatmaps_enabled?: boolean;
  physical_run_enabled?: boolean;
  player_count: number;
  families: {
    key: PositionFamily;
    label: string;
    positions: string[];
    profiles: string[];
    count: number;
  }[];
  clubs: string[];
  nationalities: string[];
  filters: {
    height: [number, number];
    minutes: [number, number];
    birth_year: [number, number];
    rating: [number, number];
  };
  scatter_metrics: Record<PositionFamily, { key: string; label: string; field: string }[]>;
};
