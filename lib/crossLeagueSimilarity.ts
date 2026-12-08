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
  label: string;
  source: number;
  candidate: number;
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
  const item = lookupAspect(items ?? flattenAspects(player), label);
  if (!item) return [];

  const subSkip = new Set(["Erros Totais", "Eficiência Defensiva", "Eficiência", "Eficiência de finalização"]);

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
  const sep = featureId.indexOf(" · ");
  const label = featureId.slice(0, sep);
  const key = featureId.slice(sep + 3);
  if (key === "certos/90" || key === "volume/90" || key === label) return label;
  return `${label} · ${key}`;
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
      (label) => label !== "Eficiência Defensiva" && (!metricLabels || metricLabels.has(label)),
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

/**
 * Metrics that define the reference profile weigh more: for players of the same profile
 * in the pool, how far their average percentile sits from the median (50).
 * Only applies when the reference is compared inside its own position family.
 */
function profileWeights(
  source: PlayerProfile,
  vectors: Map<PlayerProfile, number[]>,
  pool: PlayerProfile[],
  size: number,
): number[] {
  const group = source.profile
    ? pool.filter((p) => p.profile === source.profile && !isSameAthlete(p, source))
    : [];
  const raw =
    group.length < MIN_PROFILE_GROUP
      ? Array<number>(size).fill(1)
      : Array.from({ length: size }, (_, i) => {
          const mean = group.reduce((sum, p) => sum + (vectors.get(p)?.[i] ?? 0.5), 0) / group.length;
          return 1 + (PROFILE_WEIGHT_SCALE * Math.abs(mean - 0.5)) / 0.25;
        });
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

/**
 * Similarity from **successful actions per 90** (certos / vencidos) as percentiles in the
 * athlete's own league pool, grouped by dossier stat blocks of the target position family.
 * Distances use a whitened (Mahalanobis) metric over the pool covariance so correlated
 * metrics don't double-count; vectors are shrunk toward the median by minutes played and
 * the distance adds the posterior variance of that shrinkage (tr Σ⁻¹Σ_unc), so thin
 * samples can't fake agreement. Features the reference lacks are dropped from the model;
 * features a candidate lacks carry no evidence and discount the score by coverage.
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
    /** Família alvo (padrão: a do atleta). Permite "comparar como" outra posição. */
    family?: PositionFamily;
    mode?: SimilarityMode;
    debug?: boolean;
    /** Restrict the distance model to these dossier aspect labels (e.g. "Duelos Defensivos"). */
    metricLabels?: string[];
  } = {},
): SimilarPlayerHit[] {
  const limit = options.limit ?? 5;
  const minMinutes = options.minMinutes ?? 300;
  const debug = options.debug === true;
  const mode: SimilarityMode = options.mode ?? "nivel";
  const family = options.family ?? source.position_family;
  const crossFamily = family !== source.position_family;

  const candidates = targetPool.filter((p) => p.position_family === family && p.minutes >= minMinutes);
  if (!candidates.length) return [];

  const metricFilter = options.metricLabels?.length ? new Set(options.metricLabels) : undefined;
  const labelBlocks = modelLabels(family, metricFilter);
  const allLabels = [...new Set(labelBlocks.flatMap((b) => b.labels))];

  // Valores crus uma vez por atleta.
  const rawByPlayer = new Map<PlayerProfile, Map<string, number>>();
  for (const p of candidates) rawByPlayer.set(p, rawFeatures(p, allLabels));
  const sourceRawMap = rawFeatures(source, allLabels);
  const sourcePool = (options.sourcePool?.length ? options.sourcePool : candidates).filter(
    (p) => p.position_family === family,
  );
  const sourcePoolRaw = sourcePool.map((p) => rawByPlayer.get(p) ?? rawFeatures(p, allLabels));

  // Features: as da família alvo que a referência tem (fora do modelo o resto).
  const candidateIds = new Set<string>();
  for (const r of rawByPlayer.values()) for (const k of r.keys()) candidateIds.add(k);
  const blocks: ModelBlock[] = [];
  const featureIds: string[] = [];
  for (const block of labelBlocks) {
    const ids = [...candidateIds]
      .filter((fid) => block.labels.some((label) => fid.startsWith(`${label} · `)) && sourceRawMap.has(fid))
      .sort();
    const fresh = ids.filter((fid) => !featureIds.includes(fid));
    if (!fresh.length) continue;
    blocks.push({ title: block.title, tone: block.tone, featureIds: fresh });
    featureIds.push(...fresh);
  }
  if (!featureIds.length) return [];

  const allIdx = featureIds.map((_, i) => i);
  const blockRanges = blocks.map((block) => ({
    title: block.title,
    tone: block.tone,
    indices: block.featureIds.map((id) => featureIds.indexOf(id)).filter((index) => index >= 0),
  }));

  // Percentis na liga+temporada de cada candidato — a régua do dossiê.
  const poolKey = (p: PlayerProfile) => `${options.leagueOf?.(p) ?? ""}|${options.seasonOf?.(p) ?? ""}`;
  const pools = new Map<string, PlayerProfile[]>();
  for (const p of candidates) {
    const key = poolKey(p);
    const arr = pools.get(key) ?? [];
    arr.push(p);
    pools.set(key, arr);
  }
  const indexByPool = new Map<string, Float64Array[]>();
  for (const [key, members] of pools) {
    indexByPool.set(key, poolIndex(members.map((p) => rawByPlayer.get(p)!), featureIds));
  }

  const sourceRaw = featureVector(sourceRawMap, poolIndex(sourcePoolRaw, featureIds), featureIds);
  const rawRows = new Map<PlayerProfile, FeatureRow>();
  for (const p of candidates) {
    rawRows.set(p, featureVector(rawByPlayer.get(p)!, indexByPool.get(poolKey(p))!, featureIds));
  }

  const shrunk = new Map<PlayerProfile, number[]>();
  for (const p of candidates) shrunk.set(p, shrinkVector(rawRows.get(p)!.vec, p.minutes));
  const sourceShrunk = shrinkVector(sourceRaw.vec, source.minutes);

  // Pesos do perfil só fazem sentido na própria família (perfis são por família).
  const weights = crossFamily
    ? Array<number>(featureIds.length).fill(1)
    : profileWeights(source, shrunk, candidates, featureIds.length);

  const project = mode === "estilo" ? centerVector : (v: number[]) => v;
  const vectors = new Map<PlayerProfile, number[]>();
  for (const p of candidates) vectors.set(p, project(shrunk.get(p)!));
  const sourceVec = project(sourceShrunk);

  const allRows = [...vectors.values()];
  const globalCov = sampleCovariance(allRows, allIdx);
  const globalInv = invertMatrix(globalCov);
  const globalDiag = allIdx.map((i) => globalCov[i]![i]!);
  const blockInv = blockRanges.map(({ indices }) =>
    indices.length ? invertMatrix(sampleCovariance(allRows, indices)) : null,
  );

  const sigma = allIdx.map((i) => Math.sqrt(Math.max(globalCov[i]![i]!, 1e-6)));
  const srcUnc = uncertaintyVec(source.minutes, sigma);

  const scored: SimilarPlayerHit[] = [];

  for (const candidate of candidates) {
    if (isSameAthlete(candidate, source)) continue;

    const candRow = rawRows.get(candidate)!;
    const candMask = candRow.mask;
    // Feature ausente no candidato: sem evidência — iguala à referência e o
    // score é descontado pela cobertura (nunca compara contra um 50 inventado).
    const candVec = vectors.get(candidate)!.map((v, i) => (candMask[i] ? v : sourceVec[i]!));
    const coveredCount = allIdx.filter((i) => candMask[i]).length;
    if (!coveredCount) continue;
    const coverage = coveredCount / allIdx.length;
    const candUnc = uncertaintyVec(candidate.minutes, sigma);
    const unc2 = allIdx.map((i) => (candMask[i] ? srcUnc[i]! * srcUnc[i]! + candUnc[i]! * candUnc[i]! : 0));

    const totalD2 = whitenedDistance2(sourceVec, candVec, weights, globalInv, allIdx, globalDiag, unc2);
    const total = distanceToSimilarity(totalD2, allIdx.length) * Math.sqrt(coverage);

    const blockScores: SimilarBlockScore[] = blockRanges.map(({ title, tone, indices }, bi) => {
      const blockCovered = indices.filter((i) => candMask[i]);
      const sourcePct = mean(indices.map((i) => sourceRaw.vec[i]! * 100));
      const candidatePct = mean(blockCovered.map((i) => candRow.vec[i]! * 100));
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

    scored.push({
      player_id: candidate.player_id,
      name: candidate.name,
      club: candidate.club,
      profile: candidate.profile,
      rating: candidate.rating,
      league: options.leagueOf?.(candidate),
      season: options.seasonOf?.(candidate),
      family,
      birth_year: candidate.birth_year,
      minutes: candidate.minutes,
      competition: candidate.competition ?? null,
      similarity: round1(total),
      coverage: Math.round(coverage * 100),
      blocks: blockScores,
      debugInfo: debug
        ? { featureIds, sourceVec, sourceMask: sourceRaw.mask, candVec, candMask, weights, totalD2 }
        : undefined,
    });
  }

  scored.sort((a, b) => b.similarity - a.similarity || b.rating - a.rating);
  const top = scored.slice(0, limit);

  // Drivers só para o top — percentis crus (o que o dossiê mostra).
  const byId = new Map(candidates.map((p) => [`${options.leagueOf?.(p) ?? ""}|${options.seasonOf?.(p) ?? ""}|${p.player_id}`, p]));
  for (const hit of top) {
    const cand = byId.get(`${hit.league ?? ""}|${hit.season ?? ""}|${hit.player_id}`);
    if (!cand) continue;
    const row = rawRows.get(cand)!;
    const rows = allIdx
      .filter((i) => row.mask[i])
      .map((i) => ({
        label: featureDisplayLabel(featureIds[i]!),
        source: Math.round(sourceRaw.vec[i]! * 100),
        candidate: Math.round(row.vec[i]! * 100),
      }));
    const delta = (d: SimilarDriver) => Math.abs(d.source - d.candidate);
    // Parecidas: diferença pequena em métricas que marcam o atleta (longe da mediana).
    const similar = [...rows]
      .sort((a, b) => delta(a) - 0.25 * Math.abs(a.source - 50) - (delta(b) - 0.25 * Math.abs(b.source - 50)))
      .slice(0, 3);
    const taken = new Set(similar.map((d) => d.label));
    const different = [...rows]
      .filter((d) => !taken.has(d.label) && delta(d) >= 15)
      .sort((a, b) => delta(b) - delta(a))
      .slice(0, 3);
    hit.drivers = { similar, different };
  }
  return top;
}
