import { findAspect, flattenAspects } from "@/lib/aspectLookup";
import { statSectionsForFamily, type StatSectionTone } from "@/lib/aspectStatSections";
import type { LeagueId } from "@/lib/leagues";
import type { AspectItem, PlayerProfile, PositionFamily } from "@/lib/types";

/**
 * "nivel": mesmos percentis (estilo + patamar dentro da própria liga).
 * "estilo": mesmo desenho de jogo, independente do patamar — o vetor de cada
 * atleta é centrado na própria média antes da distância (um volante médio e
 * um de elite com a mesma distribuição de ações ficam próximos).
 */
export type SimilarityMode = "nivel" | "estilo";

export type SimilarBlockScore = {
  title: string;
  tone: StatSectionTone;
  similarity: number;
  /** Percentil médio do bloco — referência e candidato (0–100). */
  sourcePct?: number | null;
  candidatePct?: number | null;
};

export type SimilarDriver = {
  /** Id da feature ("rótulo · chave") — único. */
  key: string;
  /** Stat do dossiê ("Disputas com Bola"). */
  label: string;
  /** Sub-métrica, quando há ("Rebatidas"). */
  detail?: string | null;
  /** Unidade da medida comparada: "por 90", "% de eficiência"… */
  unit: string;
  source: number;
  candidate: number;
};

export type SimilarHitInfo = {
  position?: string;
  height?: number | null;
  foot?: string | null;
  nationality?: string | null;
  minutes_pct?: number | null;
  goals?: number | null;
  assists?: number | null;
  archetype?: string | null;
  archetype_badge?: string | null;
  market_value?: string | null;
  /** Valor TM em euros; sem TM, o valor SADA (``value_is_estimate``). */
  market_value_eur?: number | null;
  value_is_estimate?: boolean;
  contract_until?: string | null;
  athlete_id?: string | null;
};

export type SimilarPlayerHit = {
  player_id: string;
  name: string;
  club: string;
  profile: string;
  rating: number;
  league?: LeagueId;
  season?: string;
  family?: PositionFamily;
  birth_year?: number | null;
  minutes?: number;
  competition?: string | null;
  photo?: string | null;
  /** Total similarity (0–100), same field as before for API consumers. */
  similarity: number;
  /** Share (0–100) of the model's features the candidate actually has. */
  coverage?: number;
  blocks: SimilarBlockScore[];
  /** Métricas mais parecidas / mais diferentes (percentis crus). */
  drivers?: { similar: SimilarDriver[]; different: SimilarDriver[] };
  /** Chave única do candidato (linha ou atleta agregado). */
  unit_key?: string;
  /** Candidato agregado (carreira): temporadas e competições somadas. */
  career?: { seasons: string[]; leagues: LeagueId[]; rows: number };
  /** Ficha resumida do candidato (API /similar), para cards fora do modal. */
  info?: SimilarHitInfo;
  /** Candidato do outro site SADA: nome do site e URL absoluta da ficha. */
  site?: string;
  external_url?: string | null;
  debugInfo?: unknown;
};

const NEUTRAL_PERCENTILE = 50;

/**
 * Opt-in extra (toggle no modal): não é um card do dossiê, entra como bloco
 * próprio no modelo quando presente em `metricLabels`.
 */
export const PASS_DISTANCE_LABEL = "Distância de Passe";
const PASS_DISTANCE_BLOCK_TITLE = "Distância de passe";

/** Opt-in: posicionamento médio a partir do heatmap SofaScore. */
export const POSITION_LABEL = "Posicionamento";
const POSITION_MIN_POINTS = 150;

/** Opt-in: dados físicos do GPS (SofaScore) — volume por 90 e velocidades. */
export const GPS_LABEL = "Físico (GPS)";
/** Mesmo piso do percentil no popup GPS: abaixo disso o número oscila demais. */
const GPS_MIN_MINUTES = 270;
const GPS_UNITS: Record<string, { detail: string; unit: string }> = {
  distância: { detail: "distância", unit: "km por 90" },
  corrida: { detail: "corrida", unit: "km por 90" },
  "alta intensidade": { detail: "alta intensidade", unit: "km por 90" },
  sprints: { detail: "sprints", unit: "por 90" },
  "velocidade máxima": { detail: "velocidade máxima", unit: "km/h" },
  "velocidade máxima média": { detail: "velocidade máxima média", unit: "km/h" },
};

/** Leitura do GPS usada no modelo (exportada para o pool de outro site). */
export function gpsFeatureValues(player: PlayerProfile): { key: string; value: number }[] {
  const run = player.physical_run;
  if (!run || (run.minutes ?? 0) < GPS_MIN_MINUTES) return [];
  const out: { key: string; value: number }[] = [];
  const push = (key: string, value: number | null | undefined) => {
    if (value != null && Number.isFinite(value)) out.push({ key, value });
  };
  push("distância", run.kilometers_p90);
  push("corrida", run.running_km_p90);
  push("alta intensidade", run.high_speed_km_p90);
  push("sprints", run.sprints_p90);
  push("velocidade máxima", run.top_speed);
  push("velocidade máxima média", run.avg_top_speed);
  return out;
}

function gpsFeatures(player: PlayerProfile): { key: string; value: number }[] {
  // Linha vinda do outro site SADA: o bloco GPS fica de fora, o resumo vem pronto.
  const ready = (player as { gps_features?: { key: string; value: number }[] }).gps_features;
  if (!player.physical_run && ready?.length) return ready;
  return gpsFeatureValues(player);
}

function normName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isSameAthlete(a: PlayerProfile, b: PlayerProfile): boolean {
  if (a.athlete_id && b.athlete_id) return a.athlete_id === b.athlete_id;
  if (a.player_id === b.player_id && a.club === b.club) return true;
  if (normName(a.name) !== normName(b.name)) return false;
  if (a.birth_year == null || b.birth_year == null) return true;
  return Math.abs(a.birth_year - b.birth_year) <= 1;
}
/** Minimum players sharing the reference profile before profile weights kick in. */
const MIN_PROFILE_GROUP = 5;
/** Extra weight (on top of 1) for a metric where the profile sits 25 percentiles away from the median. */
const PROFILE_WEIGHT_SCALE = 1;

function parseDisplayNumber(raw?: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s/g, "");
  const normalized =
    cleaned.includes(",") && cleaned.includes(".")
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned.replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function parseEffPct(item: AspectItem): number | null {
  // efficiency_value is the success RATE ("59%") used for vencidos = vol x rate.
  // efficiency_pct is the rate's percentile within the league pool — using it
  // as a rate produces volume x percentile, a meaningless product that makes
  // dissimilar players look identical.
  const raw = item.efficiency_value?.replace("%", "").trim();
  return raw ? parseDisplayNumber(raw) : null;
}

/**
 * Busca do aspecto tolerante a posição: um atleta comparado em OUTRA família
 * carrega os rótulos da própria (extremos têm "Aéreo", meio-campistas
 * "Duelos Aéreos"). Só aliases de mesma definição — sem isso a feature fica
 * fora do modelo (nunca aproximada).
 */
const CROSS_FAMILY_ALIASES: Record<string, string[]> = {
  "Duelos Aéreos": ["Aéreo"],
};

function lookupAspect(items: AspectItem[], label: string): AspectItem | undefined {
  const hit = findAspect(items, label);
  if (hit) return hit;
  for (const alias of CROSS_FAMILY_ALIASES[label] ?? []) {
    const aliased = findAspect(items, alias);
    if (aliased) return aliased;
  }
  return undefined;
}

/** Posicionamento médio (heatmap): x = direção de ataque 0→100, y = largura. */
function positionFeatures(player: PlayerProfile): { key: string; value: number }[] {
  // Linha vinda do outro site SADA: heatmap fica de fora, o resumo vem pronto.
  const ready = (player as { position_features?: { key: string; value: number }[] }).position_features;
  if (!player.heatmap && ready?.length) return ready;
  return positionFeatureValues(player);
}

/** Leitura do heatmap usada no modelo (exportada para o pool de outro site). */
export function positionFeatureValues(player: PlayerProfile): { key: string; value: number }[] {
  const points = player.heatmap?.points;
  if (!points || points.length < POSITION_MIN_POINTS) return [];
  let wSum = 0;
  let x = 0;
  let width = 0;
  let finalThird = 0;
  let inside = 0;
  for (const p of points) {
    const w = p.w ?? 1;
    wSum += w;
    x += w * p.x;
    const off = Math.abs(p.y - 50);
    width += w * off;
    if (p.x >= 66.7) finalThird += w;
    if (off <= 22) inside += w;
  }
  if (!wSum) return [];
  return [
    { key: "avanço médio", value: x / wSum },
    { key: "terço final %", value: (100 * finalThird) / wSum },
    { key: "por dentro %", value: (100 * inside) / wSum },
    { key: "abertura", value: width / wSum },
  ];
}

/** Successful actions per 90 (certos / vencidos) from dossier cards. */
function certosFeaturesForLabel(
  player: PlayerProfile,
  label: string,
  items?: AspectItem[],
): { key: string; value: number }[] {
  if (label === PASS_DISTANCE_LABEL) {
    return player.pass_distance_m != null ? [{ key: "m/passe", value: player.pass_distance_m }] : [];
  }
  if (label === POSITION_LABEL) return positionFeatures(player);
  if (label === GPS_LABEL) return gpsFeatures(player);
  const item = lookupAspect(items ?? flattenAspects(player), label);
  if (!item) return [];

  const subSkip = new Set(["Erros Totais", "Saldo Defensivo", "Eficiência", "Eficiência de finalização"]);

  if (item.kind === "pass_certos" && item.certos_per90 != null) {
    return [{ key: "certos/90", value: item.certos_per90 }];
  }

  if (item.kind === "def_efficiency_group" || item.kind === "construction_share") {
    return [];
  }

  if (item.kind === "metric_group") {
    const features: { key: string; value: number }[] = [];
    const groupEff = parseEffPct(item);
    for (const sub of item.sub_metrics ?? []) {
      if (subSkip.has(sub.label) || sub.label.startsWith("Eficiência")) continue;
      const vol = parseDisplayNumber(sub.display_value);
      if (vol == null) continue;
      if (label === "Cruzamentos" && sub.label === "Cruzamentos" && groupEff != null) {
        features.push({ key: "certos/90", value: (vol * groupEff) / 100 });
      } else {
        features.push({ key: sub.label, value: vol });
      }
    }
    return features;
  }

  const duelLike = new Set([
    "Duelos Defensivos",
    "Duelos Aéreos",
    "Disputas com Bola",
    "Duelos Vencidos",
    "Aéreo",
    "1v1 - Ofensivo",
  ]);
  if (duelLike.has(label) || label.includes("Duelo")) {
    // O dossiê exibe DOIS percentis (volume e eficiência) — o modelo usa os
    // mesmos dois como features separadas; um produto vencidos/90 esconderia
    // divergências fortes (vol mediano × eficiência p10 ≈ vol alto × eff alta).
    const vol = parseDisplayNumber(item.display_value);
    const eff = parseEffPct(item);
    const features: { key: string; value: number }[] = [];
    if (vol != null) features.push({ key: "volume/90", value: vol });
    if (eff != null) features.push({ key: "eficiência", value: eff });
    return features;
  }

  if (item.certos_per90 != null) {
    return [{ key: "certos/90", value: item.certos_per90 }];
  }

  const vol = parseDisplayNumber(item.display_value);
  const eff = parseEffPct(item);
  if (vol != null && eff != null && label.includes("Criativ")) {
    return [{ key: "certos/90", value: (vol * eff) / 100 }];
  }

  if (vol != null) {
    return [{ key: "volume/90", value: vol }];
  }

  return [];
}

/** Rótulo legível de uma feature ("Duelos Defensivos · eficiência"). */
export function featureDisplayLabel(featureId: string): string {
  const { label, detail, unit } = featureParts(featureId);
  return [label, detail, unit].filter(Boolean).join(" · ");
}

const POSITION_UNITS: Record<string, { detail: string; unit: string }> = {
  "avanço médio": { detail: "avanço médio", unit: "escala 0–100" },
  "terço final %": { detail: "no terço final", unit: "% dos toques" },
  "por dentro %": { detail: "por dentro", unit: "% dos toques" },
  abertura: { detail: "abertura", unit: "distância do centro" },
};

/** Rótulo, sub-métrica e unidade de uma feature — sempre explícita (por 90 / %). */
export function featureParts(featureId: string): { label: string; detail: string | null; unit: string } {
  const sep = featureId.indexOf(" · ");
  const rawLabel = featureId.slice(0, sep);
  const key = featureId.slice(sep + 3);
  const label = rawLabel.replace(/\s+por 90$/i, "").trim();
  if (rawLabel === POSITION_LABEL) {
    const pos = POSITION_UNITS[key];
    return { label, detail: pos?.detail ?? key, unit: pos?.unit ?? "" };
  }
  if (rawLabel === GPS_LABEL) {
    const gps = GPS_UNITS[key];
    return { label, detail: gps?.detail ?? key, unit: gps?.unit ?? "" };
  }
  if (key === "certos/90") return { label, detail: null, unit: "certos por 90" };
  if (key === "volume/90") return { label, detail: null, unit: "por 90" };
  if (key === "eficiência") return { label, detail: null, unit: "% de eficiência" };
  if (key === "m/passe") return { label, detail: null, unit: "metros por passe" };
  if (key.includes("%")) return { label, detail: key.replace("%", "").trim(), unit: "%" };
  if (key.includes(" / ")) return { label, detail: key, unit: "taxa" };
  return { label, detail: key === rawLabel ? null : key, unit: "por 90" };
}

type ModelBlock = { title: string; tone: StatSectionTone; featureIds: string[] };

/** Rótulos do modelo, agrupados por bloco do dossiê da família alvo. */
function modelLabels(
  family: PositionFamily,
  metricLabels?: ReadonlySet<string>,
): { title: string; tone: StatSectionTone; labels: string[] }[] {
  const out: { title: string; tone: StatSectionTone; labels: string[] }[] = [];
  for (const section of statSectionsForFamily(family)) {
    const labels = section.labels.filter(
      (label) => label !== "Saldo Defensivo" && (!metricLabels || metricLabels.has(label)),
    );
    if (!labels.length) continue;
    if (metricLabels) {
      // Seleção manual: um bloco por stat, com o próprio nome.
      for (const label of labels) out.push({ title: label, tone: section.tone, labels: [label] });
    } else {
      out.push({ title: section.title, tone: section.tone, labels });
    }
  }
  if (metricLabels?.has(PASS_DISTANCE_LABEL)) {
    out.push({ title: PASS_DISTANCE_BLOCK_TITLE, tone: "passes", labels: [PASS_DISTANCE_LABEL] });
  }
  if (metricLabels?.has(POSITION_LABEL)) {
    out.push({ title: POSITION_LABEL, tone: "ofensividade", labels: [POSITION_LABEL] });
  }
  if (metricLabels?.has(GPS_LABEL)) {
    out.push({ title: GPS_LABEL, tone: "dribles", labels: [GPS_LABEL] });
  }
  return out;
}

export type SimilarityFeatureOption = {
  id: string;
  section: string;
  tone: StatSectionTone;
  label: string;
  detail: string | null;
  unit: string;
  /** Volume por 90 (exclui eficiências, % e taxas). */
  per90: boolean;
};

const PER90_UNITS = new Set(["por 90", "certos por 90"]);

/**
 * Produção ofensiva (gols, xG, assistências, xA, pré-assistências) fora da
 * similaridade de zagueiros, laterais e meio-campistas: números raros e
 * ruidosos nessas posições, que puxavam o "parecido" para quem fez 2 gols.
 */
const OUTPUT_EXCLUDED_FAMILIES = new Set<PositionFamily>(["zagueiros", "laterais", "meio-campistas"]);

export function isExcludedFeature(family: PositionFamily, featureId: string): boolean {
  if (!OUTPUT_EXCLUDED_FAMILIES.has(family)) return false;
  if (featureId.startsWith("Assistências · ")) return true;
  return featureId === "Finalizações · Gols" || featureId === "Finalizações · xG";
}

/**
 * Todas as features (sub-métricas) que o modelo pode usar para a família, na ordem
 * do dossiê — alimenta o seletor de stats do popup (ex.: Interceptações, Rebatidas).
 */
export function listSimilarityFeatures(family: PositionFamily, pool: PlayerProfile[]): SimilarityFeatureOption[] {
  const out: SimilarityFeatureOption[] = [];
  const sample = pool.filter((p) => p.position_family === family);
  for (const section of statSectionsForFamily(family)) {
    for (const label of section.labels) {
      if (label === "Saldo Defensivo") continue;
      const keys: string[] = [];
      for (const p of sample) {
        for (const f of certosFeaturesForLabel(p, label)) {
          const id = `${label} · ${f.key}`;
          if (!keys.includes(id)) keys.push(id);
        }
      }
      // volume antes de eficiência; sub-métricas na ordem do dossiê
      keys.sort((a, b) => Number(a.endsWith("· eficiência")) - Number(b.endsWith("· eficiência")));
      for (const id of keys) {
        if (out.some((o) => o.id === id) || isExcludedFeature(family, id)) continue;
        const parts = featureParts(id);
        out.push({ id, section: section.title, tone: section.tone, ...parts, per90: PER90_UNITS.has(parts.unit) });
      }
    }
  }
  return out;
}

/** Raw feature values per player, keyed by feature id ("label · key"). */
function rawFeatures(player: PlayerProfile, labels: string[]): Map<string, number> {
  const items = flattenAspects(player);
  const out = new Map<string, number>();
  for (const label of labels) {
    for (const f of certosFeaturesForLabel(player, label, items)) out.set(`${label} · ${f.key}`, f.value);
  }
  return out;
}

/** Sorted per-feature value arrays of a pool — percentiles by binary search. */
function poolIndex(raws: Map<string, number>[], featureIds: string[]): Float64Array[] {
  return featureIds.map((fid) => {
    const values: number[] = [];
    for (const r of raws) {
      const v = r.get(fid);
      if (v != null) values.push(v);
    }
    return Float64Array.from(values).sort();
  });
}

function percentileSorted(value: number, sorted: Float64Array): number {
  if (!sorted.length) return NEUTRAL_PERCENTILE;
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  if (lo === sorted.length) return 100;
  return ((lo + 0.5) / sorted.length) * 100;
}

type FeatureRow = { vec: number[]; mask: boolean[] };

function featureVector(raw: Map<string, number>, index: Float64Array[], featureIds: string[]): FeatureRow {
  const vec = new Array<number>(featureIds.length);
  const mask = new Array<boolean>(featureIds.length);
  for (let i = 0; i < featureIds.length; i++) {
    const v = raw.get(featureIds[i]!);
    const sorted = index[i]!;
    if (v != null && sorted.length >= 3) {
      vec[i] = Math.max(0, Math.min(1, percentileSorted(v, sorted) / 100));
      mask[i] = true;
    } else {
      vec[i] = NEUTRAL_PERCENTILE / 100;
      mask[i] = false;
    }
  }
  return { vec, mask };
}

/**
 * Empirical-Bayes-style shrinkage: percentiles from small samples regress
 * toward the pool median so a 300-minute player's noisy extremes don't
 * dominate the distance. Full strength at ~900+ minutes.
 */
const SHRINK_FULL_MINUTES = 900;
const SHRINK_FLOOR = 0.35;

function shrinkFactor(minutes: number): number {
  return Math.min(1, Math.max(SHRINK_FLOOR, minutes / SHRINK_FULL_MINUTES));
}

function shrinkVector(vec: number[], minutes: number): number[] {
  const s = shrinkFactor(minutes);
  return vec.map((v) => 0.5 + (v - 0.5) * s);
}

/** Modo estilo: remove o patamar (média do próprio vetor). */
function centerVector(vec: number[]): number[] {
  if (!vec.length) return vec;
  const mean = vec.reduce((a, b) => a + b, 0) / vec.length;
  return vec.map((v) => v - mean + 0.5);
}

/**
 * Posterior uncertainty of a shrunken percentile estimate, per feature.
 * A 300-minute player's regressed value is a point estimate over a wide
 * band — the distance must price that band, otherwise the shrunken mean
 * can coincide with the reference and fake a near-perfect match.
 */
function uncertaintyVec(minutes: number, sigma: number[]): number[] {
  const u = 1 - shrinkFactor(minutes);
  return sigma.map((s) => u * s);
}

/**
 * Whitened (Mahalanobis) distance on percentile vectors. Metrics in Wyscout
 * dossiers are heavily correlated — pass volume, progression and possession
 * features move together — so a plain |Δ percentile| double-counts the same
 * signal. The pool covariance de-correlates features, the standard approach
 * in club similarity engines (equivalent to kNN in a PCA-whitened space).
 */
type Matrix = number[][];

/** Ridge-regularized sample covariance of the given columns. */
function sampleCovariance(rows: number[][], indices: number[]): Matrix {
  const d = indices.length;
  const n = rows.length;
  const mean = new Array<number>(d).fill(0);
  for (const r of rows) for (let i = 0; i < d; i++) mean[i] += r[indices[i]!]!;
  for (let i = 0; i < d; i++) mean[i] /= n;
  const cov: Matrix = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  for (const r of rows) {
    for (let i = 0; i < d; i++) {
      const di = r[indices[i]!]! - mean[i]!;
      for (let j = i; j < d; j++) {
        cov[i]![j]! += di * (r[indices[j]!]! - mean[j]!);
      }
    }
  }
  let meanDiag = 0;
  for (let i = 0; i < d; i++) {
    for (let j = 0; j <= i; j++) {
      cov[i]![j]! = cov[j]![i]! = cov[i]![j]! / Math.max(1, n - 1);
    }
    meanDiag += cov[i]![i]!;
  }
  meanDiag = meanDiag / d || 1;
  for (let i = 0; i < d; i++) cov[i]![i]! += meanDiag * 0.2;
  return cov;
}

/** Gauss-Jordan inverse with partial pivoting; null when singular. */
function invertMatrix(m: Matrix): Matrix | null {
  const d = m.length;
  const aug = m.map((row, i) => {
    const out = [...row];
    for (let j = 0; j < d; j++) out.push(i === j ? 1 : 0);
    return out;
  });
  for (let col = 0; col < d; col++) {
    let pivot = col;
    for (let r = col + 1; r < d; r++) {
      if (Math.abs(aug[r]![col]!) > Math.abs(aug[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(aug[pivot]![col]!) < 1e-9) return null;
    [aug[col], aug[pivot]] = [aug[pivot]!, aug[col]!];
    const inv = 1 / aug[col]![col]!;
    for (let j = 0; j < 2 * d; j++) aug[col]![j]! *= inv;
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const factor = aug[r]![col]!;
      if (!factor) continue;
      for (let j = 0; j < 2 * d; j++) aug[r]![j]! -= factor * aug[col]![j]!;
    }
  }
  return aug.map((row) => row.slice(d));
}

/**
 * Squared whitened distance restricted to `indices`, with per-feature
 * profile weights applied to the difference vector. Falls back to plain
 * weighted Euclidean (on pooled variances) when inversion fails.
 */
function whitenedDistance2(
  a: number[],
  b: number[],
  weights: number[],
  inv: Matrix | null,
  indices: number[],
  diagVar: number[],
  unc2: number[],
): number {
  const wDiff = indices.map((i) => weights[i]! * (a[i]! - b[i]!));
  let s = 0;
  if (!inv) {
    for (let k = 0; k < indices.length; k++) {
      s += (wDiff[k]! * wDiff[k]!) / Math.max(diagVar[k]!, 1e-4);
    }
  } else {
    for (let i = 0; i < indices.length; i++) {
      for (let j = 0; j < indices.length; j++) {
        s += wDiff[i]! * inv[i]![j]! * wDiff[j]!;
      }
    }
    s = Math.max(0, s);
  }
  // tr(Σ⁻¹ · Σ_unc): distância esperada sob a incerteza da amostra encolhida.
  for (let k = 0; k < indices.length; k++) {
    const fid = indices[k]!;
    const u2 = weights[fid]! * weights[fid]! * unc2[fid]!;
    s += inv ? u2 * inv[k]![k]! : u2 / Math.max(diagVar[k]!, 1e-4);
  }
  return s;
}

/**
 * Gaussian kernel on the whitened distance: for a random pair the expected
 * squared distance is ~2·nFeatures, so bandwidth 2·nf maps a median pair to
 * ~37 and close stylistic matches to 80+. Weights are normalized to mean
 * w² = 1, so the bandwidth holds whatever the profile weighting.
 */
function distanceToSimilarity(d2: number, nFeatures: number): number {
  if (!nFeatures) return 0;
  return Math.max(0, Math.min(100, 100 * Math.exp(-d2 / (2 * nFeatures))));
}

/** Unidade comparada: uma linha (liga+temporada) ou a carreira agregada de um atleta. */
type Unit = {
  key: string;
  rows: PlayerProfile[];
  /** Linha representativa (mais recente, depois mais minutos) — identidade e link. */
  rep: PlayerProfile;
  minutes: number;
  vec: number[];
  mask: boolean[];
};

/**
 * Agrega vetores de percentis de várias linhas ponderando por minutos, feature
 * a feature (só linhas que têm a feature). Percentis já estão na régua de cada
 * liga+temporada, então somar Série C e Série A é legítimo.
 */
function aggregateRows(
  rows: PlayerProfile[],
  rowVec: (p: PlayerProfile) => FeatureRow,
  size: number,
  seasonOf: (p: PlayerProfile) => string | undefined,
  key: string,
): Unit {
  const vec = new Array<number>(size).fill(NEUTRAL_PERCENTILE / 100);
  const mask = new Array<boolean>(size).fill(false);
  for (let i = 0; i < size; i++) {
    let wSum = 0;
    let acc = 0;
    for (const row of rows) {
      const r = rowVec(row);
      if (!r.mask[i]) continue;
      const w = Math.max(1, row.minutes);
      wSum += w;
      acc += w * r.vec[i]!;
    }
    if (wSum > 0) {
      vec[i] = acc / wSum;
      mask[i] = true;
    }
  }
  const rep = [...rows].sort(
    (a, b) => (seasonOf(b) ?? "").localeCompare(seasonOf(a) ?? "") || b.minutes - a.minutes,
  )[0]!;
  return { key, rows, rep, minutes: rows.reduce((s, r) => s + (r.minutes || 0), 0), vec, mask };
}

/**
 * Metrics that define the reference profile weigh more: for units of the same profile
 * in the pool, how far their average percentile sits from the median (50).
 * Only applies when the reference is compared inside its own position family.
 */
function profileWeights(
  sourceProfile: string | undefined,
  units: Unit[],
  vectors: Map<Unit, number[]>,
  size: number,
): number[] {
  const group = sourceProfile ? units.filter((u) => u.rep.profile === sourceProfile) : [];
  const raw =
    group.length < MIN_PROFILE_GROUP
      ? Array<number>(size).fill(1)
      : Array.from({ length: size }, (_, i) => {
          const m = group.reduce((sum, u) => sum + (vectors.get(u)?.[i] ?? 0.5), 0) / group.length;
          return 1 + (PROFILE_WEIGHT_SCALE * Math.abs(m - 0.5)) / 0.25;
        });
  const meanSq = raw.reduce((s, w) => s + w * w, 0) / (raw.length || 1);
  const k = meanSq > 0 ? 1 / Math.sqrt(meanSq) : 1;
  return raw.map((w) => w * k);
}

/**
 * Mesma stat em dois cards do dossiê (ex.: "Gols · volume/90" e "Gols e xG · Gols") entraria
 * duas vezes no modelo e puxaria a similaridade para ela. Fica a primeira (ordem do dossiê):
 * fora a feature cujo valor coincide com outra já no modelo em 95%+ das linhas.
 */
const DUPLICATE_SHARE = 0.95;

function dropDuplicateFeatures(featureIds: string[], blocks: ModelBlock[], raws: Map<string, number>[]): void {
  for (let i = featureIds.length - 1; i > 0; i--) {
    for (let j = 0; j < i; j++) {
      let both = 0;
      let same = 0;
      for (const r of raws) {
        const a = r.get(featureIds[i]!);
        const b = r.get(featureIds[j]!);
        if (a == null || b == null) continue;
        both++;
        if (Math.abs(a - b) < 1e-6) same++;
      }
      if (both > 10 && same / both >= DUPLICATE_SHARE) {
        const fid = featureIds[i]!;
        featureIds.splice(i, 1);
        for (const block of blocks) block.featureIds = block.featureIds.filter((f) => f !== fid);
        break;
      }
    }
  }
  for (let b = blocks.length - 1; b >= 0; b--) if (!blocks[b]!.featureIds.length) blocks.splice(b, 1);
}

/**
 * Assinatura do atleta de referência: pesa mais o que o afasta do típico da posição — peso
 * 1 no P50, 2 no P30/P70, 3 no P10/P90 (percentil já encolhido pelos minutos, então amostra
 * curta tem assinatura fraca). Multiplica o peso do perfil e renormaliza para média w² = 1
 * (a banda do kernel segue valendo). Ex.: Kaio Jorge (P96 em gols, P83 em conduções, P22
 * no aéreo) deixa de ter centroavante de área entre os parecidos só por fazer gol.
 */
const SIGNATURE_SPREAD = 0.2;

function signatureWeights(base: number[], sourceVec: number[]): number[] {
  const raw = base.map((w, i) => w * (1 + Math.abs((sourceVec[i] ?? 0.5) - 0.5) / SIGNATURE_SPREAD));
  const meanSq = raw.reduce((s, w) => s + w * w, 0) / (raw.length || 1);
  const k = meanSq > 0 ? 1 / Math.sqrt(meanSq) : 1;
  return raw.map((w) => w * k);
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Linhas curtas demais não entram numa carreira agregada (ruído puro). */
const CAREER_ROW_MIN_MINUTES = 90;

/**
 * Similarity from **successful actions per 90** (certos / vencidos) as percentiles in the
 * athlete's own league+season pool, grouped by dossier stat blocks of the target position
 * family. Distances use a whitened (Mahalanobis) metric over the pool covariance so
 * correlated metrics don't double-count; vectors are shrunk toward the median by minutes
 * played and the distance adds the posterior variance of that shrinkage (tr Σ⁻¹Σ_unc),
 * so thin samples can't fake agreement. Features the reference lacks are dropped from the
 * model; features a candidate lacks carry no evidence and discount the score by coverage.
 *
 * Carreira: `sourceCareer` agrega as linhas do atleta de referência (percentil de cada
 * uma na própria liga+temporada, média ponderada por minutos); `groupCandidates:
 * "athlete"` faz o mesmo com os candidatos (por athlete_id/person_key) dentro das
 * competições e temporadas do pool alvo.
 */
export function rankCrossLeagueSimilarity(
  source: PlayerProfile,
  targetPool: PlayerProfile[],
  options: {
    limit?: number;
    minMinutes?: number;
    leagueOf?: (p: PlayerProfile) => LeagueId | undefined;
    seasonOf?: (p: PlayerProfile) => string | undefined;
    /** Pool de percentis do atleta de referência (liga/temporada dele, família alvo) —
     *  mesma régua do dossiê; sem isso, ligas com níveis diferentes fabricam concordância. */
    sourcePool?: PlayerProfile[];
    /** Carreira da referência: linhas + pool (família alvo) da liga+temporada de cada uma. */
    sourceCareer?: { rows: PlayerProfile[]; poolOf: (row: PlayerProfile) => PlayerProfile[] };
    /** "athlete": candidatos agregados por atleta (carreira no filtro); "row": uma linha cada. */
    groupCandidates?: "row" | "athlete";
    /** Família alvo (padrão: a do atleta). Permite "comparar como" outra posição. */
    family?: PositionFamily;
    mode?: SimilarityMode;
    debug?: boolean;
    /** Restrict the distance model to these dossier aspect labels (e.g. "Duelos Defensivos"). */
    metricLabels?: string[];
    /** Seleção stat a stat (ids de listSimilarityFeatures); mantém os blocos do dossiê.
     *  Extras (distância de passe, posicionamento) seguem vindo de `metricLabels`. */
    featureFilter?: string[];
  } = {},
): SimilarPlayerHit[] {
  const limit = options.limit ?? 5;
  const minMinutes = options.minMinutes ?? 300;
  const debug = options.debug === true;
  const mode: SimilarityMode = options.mode ?? "nivel";
  const family = options.family ?? source.position_family;
  const crossFamily = family !== source.position_family;
  const grouped = options.groupCandidates === "athlete";
  const leagueOf = (p: PlayerProfile) => options.leagueOf?.(p);
  const seasonOf = (p: PlayerProfile) => options.seasonOf?.(p);

  const rowMin = grouped ? CAREER_ROW_MIN_MINUTES : minMinutes;
  const candidates = targetPool.filter((p) => p.position_family === family && p.minutes >= rowMin);
  if (!candidates.length) return [];

  const featureFilter = options.featureFilter?.length ? new Set(options.featureFilter) : undefined;
  const metricFilter = options.metricLabels?.length ? new Set(options.metricLabels) : undefined;
  const labelBlocks = featureFilter
    ? [
        ...modelLabels(family, undefined),
        ...modelLabels(family, new Set([...(metricFilter ?? [])].filter((l) => l === PASS_DISTANCE_LABEL || l === POSITION_LABEL || l === GPS_LABEL))),
      ]
    : modelLabels(family, metricFilter);
  const isExtra = (fid: string) =>
    fid.startsWith(`${PASS_DISTANCE_LABEL} · `) || fid.startsWith(`${POSITION_LABEL} · `) || fid.startsWith(`${GPS_LABEL} · `);
  const allLabels = [...new Set(labelBlocks.flatMap((b) => b.labels))];

  // Valores crus uma vez por linha.
  const rawByPlayer = new Map<PlayerProfile, Map<string, number>>();
  const rawOf = (p: PlayerProfile) => {
    let r = rawByPlayer.get(p);
    if (!r) {
      r = rawFeatures(p, allLabels);
      rawByPlayer.set(p, r);
    }
    return r;
  };
  for (const p of candidates) rawOf(p);

  // Linhas da referência e o pool (régua) de cada uma.
  const careerRows = options.sourceCareer?.rows.filter((r) => r.minutes >= CAREER_ROW_MIN_MINUTES) ?? [];
  const sourceRows = careerRows.length ? careerRows : [source];
  const sourcePoolOf = (row: PlayerProfile): PlayerProfile[] => {
    const pool = careerRows.length
      ? options.sourceCareer!.poolOf(row)
      : options.sourcePool?.length
        ? options.sourcePool
        : candidates;
    return pool.filter((p) => p.position_family === family);
  };
  const sourceFeatureIds = new Set<string>();
  for (const row of sourceRows) for (const k of rawOf(row).keys()) sourceFeatureIds.add(k);

  // Features: as da família alvo que a referência tem (fora do modelo o resto).
  const candidateIds = new Set<string>();
  for (const p of candidates) for (const k of rawOf(p).keys()) candidateIds.add(k);
  const blocks: ModelBlock[] = [];
  const featureIds: string[] = [];
  for (const block of labelBlocks) {
    const ids = [...candidateIds]
      .filter(
        (fid) =>
          block.labels.some((label) => fid.startsWith(`${label} · `)) &&
          sourceFeatureIds.has(fid) &&
          !isExcludedFeature(family, fid) &&
          (!featureFilter || featureFilter.has(fid) || isExtra(fid)),
      )
      .sort();
    const fresh = ids.filter((fid) => !featureIds.includes(fid));
    if (!fresh.length) continue;
    blocks.push({ title: block.title, tone: block.tone, featureIds: fresh });
    featureIds.push(...fresh);
  }
  dropDuplicateFeatures(featureIds, blocks, candidates.map(rawOf));
  if (!featureIds.length) return [];
  const size = featureIds.length;

  const allIdx = featureIds.map((_, i) => i);
  const blockRanges = blocks.map((block) => ({
    title: block.title,
    tone: block.tone,
    indices: block.featureIds.map((id) => featureIds.indexOf(id)).filter((index) => index >= 0),
  }));

  // Percentis na liga+temporada de cada candidato — a régua do dossiê.
  const poolKey = (p: PlayerProfile) => `${leagueOf(p) ?? ""}|${seasonOf(p) ?? ""}`;
  const pools = new Map<string, PlayerProfile[]>();
  for (const p of candidates) {
    const key = poolKey(p);
    const arr = pools.get(key) ?? [];
    arr.push(p);
    pools.set(key, arr);
  }
  const indexByPool = new Map<string, Float64Array[]>();
  for (const [key, members] of pools) {
    indexByPool.set(key, poolIndex(members.map(rawOf), featureIds));
  }
  const rowVecs = new Map<PlayerProfile, FeatureRow>();
  for (const p of candidates) rowVecs.set(p, featureVector(rawOf(p), indexByPool.get(poolKey(p))!, featureIds));

  // Referência: cada linha na própria régua, depois agregada.
  const sourceRowVecs = new Map<PlayerProfile, FeatureRow>();
  const sourceIndexCache = new Map<PlayerProfile[], Float64Array[]>();
  for (const row of sourceRows) {
    const pool = sourcePoolOf(row);
    let index = sourceIndexCache.get(pool);
    if (!index) {
      index = poolIndex(pool.map(rawOf), featureIds);
      sourceIndexCache.set(pool, index);
    }
    sourceRowVecs.set(row, featureVector(rawOf(row), index, featureIds));
  }
  const sourceUnit = aggregateRows(sourceRows, (r) => sourceRowVecs.get(r)!, size, seasonOf, "source");
  const sourceMinutes = sourceUnit.minutes;

  // Candidatos: uma unidade por linha, ou por atleta (soma das linhas no filtro).
  const unitKeyOf = (p: PlayerProfile) =>
    grouped
      ? (p.athlete_id ? `ath:${p.athlete_id}` : p.person_key ? `pk:${p.person_key}` : `row:${poolKey(p)}|${p.player_id}`)
      : `row:${poolKey(p)}|${p.player_id}`;
  const byUnit = new Map<string, PlayerProfile[]>();
  for (const p of candidates) {
    if (isSameAthlete(p, source)) continue;
    const key = unitKeyOf(p);
    const arr = byUnit.get(key) ?? [];
    arr.push(p);
    byUnit.set(key, arr);
  }
  const units: Unit[] = [];
  for (const [key, rows] of byUnit) {
    const unit = aggregateRows(rows, (r) => rowVecs.get(r)!, size, seasonOf, key);
    if (unit.minutes >= minMinutes) units.push(unit);
  }
  if (!units.length) return [];

  const shrunk = new Map<Unit, number[]>();
  for (const u of units) shrunk.set(u, shrinkVector(u.vec, u.minutes));
  const sourceShrunk = shrinkVector(sourceUnit.vec, sourceMinutes);

  // Pesos do perfil só fazem sentido na própria família (perfis são por família).
  const weights = signatureWeights(
    crossFamily ? Array<number>(size).fill(1) : profileWeights(source.profile, units, shrunk, size),
    sourceShrunk,
  );

  const project = mode === "estilo" ? centerVector : (v: number[]) => v;
  const vectors = new Map<Unit, number[]>();
  for (const u of units) vectors.set(u, project(shrunk.get(u)!));
  const sourceVec = project(sourceShrunk);

  const allRows = [...vectors.values()];
  const globalCov = sampleCovariance(allRows, allIdx);
  const globalInv = invertMatrix(globalCov);
  const globalDiag = allIdx.map((i) => globalCov[i]![i]!);
  const blockInv = blockRanges.map(({ indices }) =>
    indices.length ? invertMatrix(sampleCovariance(allRows, indices)) : null,
  );

  const sigma = allIdx.map((i) => Math.sqrt(Math.max(globalCov[i]![i]!, 1e-6)));
  const srcUnc = uncertaintyVec(sourceMinutes, sigma);

  const scored: { hit: SimilarPlayerHit; unit: Unit }[] = [];

  for (const unit of units) {
    const candMask = unit.mask;
    // Feature ausente no candidato: sem evidência — iguala à referência e o
    // score é descontado pela cobertura (nunca compara contra um 50 inventado).
    const candVec = vectors.get(unit)!.map((v, i) => (candMask[i] ? v : sourceVec[i]!));
    const coveredCount = allIdx.filter((i) => candMask[i]).length;
    if (!coveredCount) continue;
    const coverage = coveredCount / size;
    const candUnc = uncertaintyVec(unit.minutes, sigma);
    const unc2 = allIdx.map((i) => (candMask[i] ? srcUnc[i]! * srcUnc[i]! + candUnc[i]! * candUnc[i]! : 0));

    const totalD2 = whitenedDistance2(sourceVec, candVec, weights, globalInv, allIdx, globalDiag, unc2);
    const total = distanceToSimilarity(totalD2, size) * Math.sqrt(coverage);

    const blockScores: SimilarBlockScore[] = blockRanges.map(({ title, tone, indices }, bi) => {
      const blockCovered = indices.filter((i) => candMask[i]);
      const sourcePct = mean(indices.map((i) => sourceUnit.vec[i]! * 100));
      const candidatePct = mean(blockCovered.map((i) => unit.vec[i]! * 100));
      if (!blockCovered.length) {
        return { title, tone, similarity: NEUTRAL_PERCENTILE, sourcePct, candidatePct: null };
      }
      const blockDiag = indices.map((i) => globalCov[i]![i]!);
      const d2 = whitenedDistance2(sourceVec, candVec, weights, blockInv[bi]!, indices, blockDiag, unc2);
      const sim = distanceToSimilarity(d2, indices.length) * Math.sqrt(blockCovered.length / indices.length);
      return {
        title,
        tone,
        similarity: round1(sim),
        sourcePct: sourcePct == null ? null : Math.round(sourcePct),
        candidatePct: candidatePct == null ? null : Math.round(candidatePct),
      };
    });

    const rep = unit.rep;
    const career =
      grouped && unit.rows.length > 1
        ? {
            seasons: [...new Set(unit.rows.map((r) => seasonOf(r) ?? ""))].filter(Boolean).sort(),
            leagues: [...new Set(unit.rows.map((r) => leagueOf(r)).filter((l): l is LeagueId => Boolean(l)))],
            rows: unit.rows.length,
          }
        : undefined;
    scored.push({
      unit,
      hit: {
        player_id: rep.player_id,
        name: rep.name,
        club: rep.club,
        profile: rep.profile,
        rating: rep.rating,
        league: leagueOf(rep),
        season: seasonOf(rep),
        family,
        birth_year: rep.birth_year,
        minutes: unit.minutes,
        competition: rep.competition ?? null,
        similarity: round1(total),
        coverage: Math.round(coverage * 100),
        blocks: blockScores,
        unit_key: unit.key,
        career,
        debugInfo: debug
          ? { featureIds, sourceVec, sourceMask: sourceUnit.mask, candVec, candMask, weights, totalD2 }
          : undefined,
      },
    });
  }

  scored.sort((a, b) => b.hit.similarity - a.hit.similarity || b.hit.rating - a.hit.rating);
  const top = scored.slice(0, limit);

  // Drivers só para o top — percentis crus (o que o dossiê mostra).
  for (const { hit, unit } of top) {
    const rows = allIdx
      .filter((i) => unit.mask[i])
      .map((i) => ({
        key: featureIds[i]!,
        ...featureParts(featureIds[i]!),
        source: Math.round(sourceUnit.vec[i]! * 100),
        candidate: Math.round(unit.vec[i]! * 100),
      }));
    const delta = (d: SimilarDriver) => Math.abs(d.source - d.candidate);
    // Parecidas: diferença pequena em métricas que marcam o atleta (longe da mediana).
    const similar = [...rows]
      .filter((d) => delta(d) < 15)
      .sort((a, b) => delta(a) - 0.25 * Math.abs(a.source - 50) - (delta(b) - 0.25 * Math.abs(b.source - 50)))
      .slice(0, 8);
    const taken = new Set(similar.map((d) => d.key));
    const different = [...rows]
      .filter((d) => !taken.has(d.key) && delta(d) >= 15)
      .sort((a, b) => delta(b) - delta(a))
      .slice(0, 6);
    hit.drivers = { similar, different };
  }
  return top.map((t) => t.hit);
}
