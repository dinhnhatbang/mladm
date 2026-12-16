/**
 * Multi-Layer Attack Difficulty Model (MLADM) — reference implementation.
 *
 * Normalized real-world attack difficulty across k defense layers:
 *
 *     φ_i = max(0, min(1, R_i − γ_i · A_i))          (residual resistance)
 *     D   = ∏_{i=1..k} φ_i^{w_i}                     (attack difficulty, D ∈ [0, 1])
 *     D_0 = ∏_{i=1..k} R_i^{w_i}                     (zero-pressure baseline)
 *
 * with R_i, A_i ∈ [0, 1], γ_i ≥ 0, w_i > 0 and Σ w_i = 1.
 *
 * Dinh, Nhat Bang (2026). Multi-Layer Attack Difficulty Model (MLADM): A Generalized
 * Framework for Quantifying Real-World Adversarial Resistance Beyond Cryptographic
 * Complexity. Zenodo. https://doi.org/10.5281/zenodo.25298037
 *
 * @packageDocumentation
 */

/** One defense layer of the system under assessment. */
export interface Layer {
  /** Layer identifier, e.g. `"cryptography"`, `"infrastructure"`, `"endpoint"`, `"human"`. Must be unique. */
  readonly name: string;
  /** Baseline structural resilience R_i ∈ [0, 1]. */
  readonly R: number;
  /** Normalized adversarial capability / pressure A_i ∈ [0, 1] applied to this layer. */
  readonly A: number;
  /** Sensitivity / attenuation coefficient γ_i ≥ 0. Defaults to {@link DEFAULT_GAMMA} (1.0). */
  readonly gamma?: number;
  /** Structural weight w_i > 0. Weights across all layers must sum to 1. */
  readonly w: number;
}

/** Per-layer component of a {@link MladmResult}. */
export interface LayerBreakdown {
  readonly name: string;
  /** Residual resistance φ_i = clamp(R_i − γ_i·A_i, 0, 1). */
  readonly residual: number;
  /** Multiplicative factor φ_i^{w_i} this layer contributes to D. */
  readonly weightedContribution: number;
}

/** Result of {@link computeDifficulty}. */
export interface MladmResult {
  /** Attack difficulty D ∈ [0, 1] under the given adversarial pressure. */
  readonly difficulty: number;
  /** Zero-pressure baseline D_0 = ∏ R_i^{w_i}. */
  readonly baselineDifficulty: number;
  /**
   * Name of the layer with the smallest weighted contribution φ_i^{w_i}, i.e. the
   * layer that most reduces D (ties resolved by input order). `null` when no layer
   * reduces D at all (every φ_i = 1).
   */
  readonly weakestLayer: string | null;
  /** Per-layer residuals and weighted contributions, in input order. */
  readonly breakdown: LayerBreakdown[];
}

/** Options accepted by {@link computeDifficulty}, {@link baselineDifficulty} and {@link validateLayers}. */
export interface ComputeOptions {
  /**
   * Rescale weights to sum to 1 before computing, instead of rejecting weights that do
   * not. Each weight must still be strictly positive. Default `false`.
   */
  readonly normalizeWeights?: boolean;
  /** Allowed absolute deviation of Σ w_i from 1. Default {@link WEIGHT_TOLERANCE}. */
  readonly tolerance?: number;
}

/** Default allowed absolute deviation of Σ w_i from 1. */
export const WEIGHT_TOLERANCE = 1e-6;

/** Default sensitivity coefficient γ_i when a layer omits it. */
export const DEFAULT_GAMMA = 1.0;

/** Thrown when model inputs violate the MLADM domain constraints. */
export class MladmValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MladmValidationError';
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function describeValue(value: unknown): string {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return `${JSON.stringify(value)} (string)`;
  if (value === null) return 'null';
  return typeof value;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateLayer(layer: unknown, index: number): asserts layer is Layer {
  if (typeof layer !== 'object' || layer === null || Array.isArray(layer)) {
    throw new MladmValidationError(`Layer[${index}] must be an object, got ${describeValue(layer)}.`);
  }
  const { name, R, A, gamma, w } = layer as Record<string, unknown>;

  if (typeof name !== 'string' || name.length === 0) {
    throw new MladmValidationError(`Layer[${index}]: name must be a non-empty string, got ${describeValue(name)}.`);
  }
  const at = `Layer[${index}] ${JSON.stringify(name)}`;

  if (!isFiniteNumber(R) || R < 0 || R > 1) {
    throw new MladmValidationError(
      `${at}: R (baseline resilience) must be a finite number in [0, 1], got ${describeValue(R)}.`,
    );
  }
  if (!isFiniteNumber(A) || A < 0 || A > 1) {
    throw new MladmValidationError(
      `${at}: A (adversarial pressure) must be a finite number in [0, 1], got ${describeValue(A)}.`,
    );
  }
  if (gamma !== undefined && (!isFiniteNumber(gamma) || gamma < 0)) {
    throw new MladmValidationError(
      `${at}: gamma (sensitivity) must be a finite number >= 0, got ${describeValue(gamma)}.`,
    );
  }
  if (!isFiniteNumber(w) || w <= 0) {
    throw new MladmValidationError(`${at}: w (weight) must be a finite number > 0, got ${describeValue(w)}.`);
  }
}

function validateLayerList(layers: unknown): asserts layers is readonly Layer[] {
  if (!Array.isArray(layers)) {
    throw new MladmValidationError(`layers must be an array of Layer objects, got ${describeValue(layers)}.`);
  }
  if (layers.length === 0) {
    throw new MladmValidationError('layers must contain at least one layer.');
  }
  const seen = new Map<string, number>();
  layers.forEach((layer: unknown, i) => {
    validateLayer(layer, i);
    const first = seen.get(layer.name);
    if (first !== undefined) {
      throw new MladmValidationError(
        `Duplicate layer name ${JSON.stringify(layer.name)} at layer[${first}] and layer[${i}]; names must be unique.`,
      );
    }
    seen.set(layer.name, i);
  });
}

function sumWeights(layers: readonly Layer[]): number {
  return layers.reduce((sum, l) => sum + l.w, 0);
}

/**
 * Validate a layer configuration, throwing {@link MladmValidationError} with a
 * descriptive message on the first violation found.
 *
 * Checks: non-empty array; unique non-empty names; R, A ∈ [0, 1]; γ ≥ 0 (finite);
 * w > 0 (finite); and |Σ w_i − 1| ≤ tolerance (skipped when `normalizeWeights` is set).
 */
export function validateLayers(layers: readonly Layer[], options: ComputeOptions = {}): void {
  validateLayerList(layers);
  const tolerance = options.tolerance ?? WEIGHT_TOLERANCE;
  if (!isFiniteNumber(tolerance) || tolerance < 0) {
    throw new MladmValidationError(`tolerance must be a finite number >= 0, got ${describeValue(tolerance)}.`);
  }
  if (options.normalizeWeights) return;
  const total = sumWeights(layers);
  if (Math.abs(total - 1) > tolerance) {
    throw new MladmValidationError(
      `Layer weights must sum to 1 (tolerance ${tolerance}), but they sum to ${total}. ` +
        'Fix the weights or pass { normalizeWeights: true }.',
    );
  }
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

function clampUnit(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/** φ_i for an already-validated layer. */
function phi(layer: Layer): number {
  return clampUnit(layer.R - (layer.gamma ?? DEFAULT_GAMMA) * layer.A);
}

/**
 * Return a copy of `layers` with weights rescaled to sum to 1. Input is not mutated.
 * Every weight must be strictly positive.
 */
export function normalizeWeights(layers: readonly Layer[]): Layer[] {
  validateLayerList(layers);
  const total = sumWeights(layers);
  return layers.map((l) => ({ ...l, w: l.w / total }));
}

/** Residual resistance φ_i = max(0, min(1, R_i − γ_i·A_i)) of a single layer. */
export function residualResistance(layer: Layer): number {
  validateLayer(layer, 0);
  return phi(layer);
}

function prepare(layers: readonly Layer[], options: ComputeOptions): readonly Layer[] {
  validateLayers(layers, options);
  return options.normalizeWeights ? normalizeWeights(layers) : layers;
}

function baseline(layers: readonly Layer[]): number {
  return layers.reduce((product, l) => product * Math.pow(l.R, l.w), 1);
}

/** Zero-pressure baseline difficulty D_0 = ∏ R_i^{w_i}. */
export function baselineDifficulty(layers: readonly Layer[], options: ComputeOptions = {}): number {
  return baseline(prepare(layers, options));
}

/**
 * Compute MLADM attack difficulty D = ∏ max(0, min(1, R_i − γ_i·A_i))^{w_i}.
 *
 * @throws {MladmValidationError} if the inputs violate the model's domain constraints.
 */
export function computeDifficulty(layers: readonly Layer[], options: ComputeOptions = {}): MladmResult {
  const model = prepare(layers, options);

  const breakdown: LayerBreakdown[] = [];
  let difficulty = 1;
  let weakestLayer: string | null = null;
  let weakestContribution = 1; // a layer counts as "weak" only if it reduces D

  for (const layer of model) {
    const residual = phi(layer);
    const weightedContribution = Math.pow(residual, layer.w);
    difficulty *= weightedContribution;
    if (weightedContribution < weakestContribution) {
      weakestContribution = weightedContribution;
      weakestLayer = layer.name;
    }
    breakdown.push({ name: layer.name, residual, weightedContribution });
  }

  return { difficulty, baselineDifficulty: baseline(model), weakestLayer, breakdown };
}
