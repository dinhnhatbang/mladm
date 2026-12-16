import type { Layer } from '../src/index.ts';

/** Deterministic PRNG (mulberry32) so property tests are reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random weights that are strictly positive and sum to 1. */
export function randomWeights(rand: () => number, k: number): number[] {
  const raw = Array.from({ length: k }, () => 0.01 + rand());
  const total = raw.reduce((s, x) => s + x, 0);
  return raw.map((x) => x / total);
}

/** A random, valid layer configuration with k layers. */
export function randomLayers(rand: () => number, k = 1 + Math.floor(rand() * 6)): Layer[] {
  const w = randomWeights(rand, k);
  return w.map((wi, i) => ({
    name: `layer-${i}`,
    R: rand(),
    A: rand(),
    gamma: rand() * 3,
    w: wi,
  }));
}

export const TRIALS = 2000;

export const LAYER_NAMES = ['cryptography', 'infrastructure', 'endpoint', 'human'] as const;

/** Four canonical layers with equal weight. */
export function fourLayers(overrides: Partial<Record<(typeof LAYER_NAMES)[number], Partial<Layer>>> = {}): Layer[] {
  return LAYER_NAMES.map((name) => ({ name, R: 0.8, A: 0.2, w: 0.25, ...overrides[name] }));
}

export function approxEqual(actual: number, expected: number, eps = 1e-12): boolean {
  return Math.abs(actual - expected) <= eps;
}
