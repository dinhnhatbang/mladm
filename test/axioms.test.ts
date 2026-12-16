/**
 * Formal axiomatic properties of the MLADM difficulty metric:
 *   1. Boundedness       D ∈ [0, 1]
 *   2. Monotonicity      ∂D/∂R_i ≥ 0, ∂D/∂A_i ≤ 0
 *   3. Weakest-link      γ_j·A_j ≥ R_j  ⇒  φ_j = 0  ⇒  D = 0
 *   4. Zero-pressure     A ≡ 0  ⇒  D = D_0 = ∏ R_i^{w_i}
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { computeDifficulty, residualResistance, baselineDifficulty, type Layer } from '../src/index.ts';
import { rng, randomLayers, randomWeights, fourLayers, approxEqual, TRIALS } from './helpers.ts';

function assertUnitInterval(x: number, label: string): void {
  assert.ok(Number.isFinite(x), `${label} must be finite, got ${x}`);
  assert.ok(x >= 0 && x <= 1, `${label} must lie in [0, 1], got ${x}`);
}

function withLayer(layers: Layer[], j: number, patch: Partial<Layer>): Layer[] {
  return layers.map((l, i) => (i === j ? { ...l, ...patch } : l));
}

describe('Axiom 1 — Boundedness: D ∈ [0, 1]', () => {
  it('holds for randomized valid inputs (D, D_0 and every φ_i)', () => {
    const rand = rng(1);
    for (let t = 0; t < TRIALS; t++) {
      const layers = randomLayers(rand);
      const r = computeDifficulty(layers);
      assertUnitInterval(r.difficulty, 'difficulty');
      assertUnitInterval(r.baselineDifficulty, 'baselineDifficulty');
      for (const b of r.breakdown) {
        assertUnitInterval(b.residual, `residual(${b.name})`);
        assertUnitInterval(b.weightedContribution, `weightedContribution(${b.name})`);
      }
    }
  });

  const edgeCases: Array<[string, Layer[]]> = [
    ['all R = 1, A = 0 (perfect defense)', fourLayers({
      cryptography: { R: 1, A: 0 }, infrastructure: { R: 1, A: 0 }, endpoint: { R: 1, A: 0 }, human: { R: 1, A: 0 },
    })],
    ['all R = 0 (no defense)', fourLayers({
      cryptography: { R: 0 }, infrastructure: { R: 0 }, endpoint: { R: 0 }, human: { R: 0 },
    })],
    ['all A = 1 with γ = 0 (fully attenuated pressure)', fourLayers({
      cryptography: { A: 1, gamma: 0 }, infrastructure: { A: 1, gamma: 0 }, endpoint: { A: 1, gamma: 0 }, human: { A: 1, gamma: 0 },
    })],
    ['huge γ with maximal pressure', fourLayers({
      cryptography: { A: 1, gamma: 1e9 }, human: { A: 1, gamma: 1e9 },
    })],
    ['single layer with w = 1', [{ name: 'only', R: 0.37, A: 0.11, w: 1 }]],
    ['highly skewed weights', [
      { name: 'dominant', R: 0.999, A: 0, w: 1 - 1e-9 },
      { name: 'negligible', R: 1e-12, A: 0, w: 1e-9 },
    ]],
    ['subnormal residuals', [
      { name: 'a', R: Number.MIN_VALUE, A: 0, w: 0.5 },
      { name: 'b', R: 1, A: 0, w: 0.5 },
    ]],
    ['many layers (k = 1000)', Array.from({ length: 1000 }, (_, i) => ({ name: `l${i}`, R: 0.9, A: 0.05, w: 1 / 1000 }))],
  ];

  for (const [label, layers] of edgeCases) {
    it(`holds at the edge: ${label}`, () => {
      const r = computeDifficulty(layers);
      assertUnitInterval(r.difficulty, 'difficulty');
      assertUnitInterval(r.baselineDifficulty, 'baselineDifficulty');
    });
  }

  it('attains both bounds exactly: D = 1 for a perfect unpressured defense, D = 0 when every layer is broken', () => {
    const perfect = fourLayers({
      cryptography: { R: 1, A: 0 }, infrastructure: { R: 1, A: 0 }, endpoint: { R: 1, A: 0 }, human: { R: 1, A: 0 },
    });
    assert.equal(computeDifficulty(perfect).difficulty, 1);
    const broken = fourLayers({
      cryptography: { A: 1 }, infrastructure: { A: 1 }, endpoint: { A: 1 }, human: { A: 1 },
    });
    assert.equal(computeDifficulty(broken).difficulty, 0);
  });

  it('applied pressure never raises difficulty above the baseline (D ≤ D_0)', () => {
    const rand = rng(2);
    for (let t = 0; t < TRIALS; t++) {
      const r = computeDifficulty(randomLayers(rand));
      assert.ok(r.difficulty <= r.baselineDifficulty, `D=${r.difficulty} > D0=${r.baselineDifficulty}`);
    }
  });
});

describe('Axiom 2 — Monotonicity', () => {
  it('increasing R_i never decreases D', () => {
    const rand = rng(3);
    for (let t = 0; t < TRIALS; t++) {
      const layers = randomLayers(rand);
      const j = Math.floor(rand() * layers.length);
      const R = layers[j]!.R;
      const higherR = R + rand() * (1 - R);
      const before = computeDifficulty(layers).difficulty;
      const after = computeDifficulty(withLayer(layers, j, { R: higherR })).difficulty;
      assert.ok(after >= before, `R_${j}: ${R} → ${higherR} decreased D: ${before} → ${after}`);
    }
  });

  it('increasing A_i never increases D', () => {
    const rand = rng(4);
    for (let t = 0; t < TRIALS; t++) {
      const layers = randomLayers(rand);
      const j = Math.floor(rand() * layers.length);
      const A = layers[j]!.A;
      const higherA = A + rand() * (1 - A);
      const before = computeDifficulty(layers).difficulty;
      const after = computeDifficulty(withLayer(layers, j, { A: higherA })).difficulty;
      assert.ok(after <= before, `A_${j}: ${A} → ${higherA} increased D: ${before} → ${after}`);
    }
  });

  it('increasing γ_i never increases D', () => {
    const rand = rng(5);
    for (let t = 0; t < TRIALS; t++) {
      const layers = randomLayers(rand);
      const j = Math.floor(rand() * layers.length);
      const gamma = layers[j]!.gamma ?? 1;
      const before = computeDifficulty(layers).difficulty;
      const after = computeDifficulty(withLayer(layers, j, { gamma: gamma + rand() * 2 })).difficulty;
      assert.ok(after <= before);
    }
  });

  it('holds along a fine sweep of a single layer', () => {
    let prevByR = -Infinity;
    let prevByA = Infinity;
    for (let s = 0; s <= 1000; s++) {
      const x = s / 1000;
      const byR = computeDifficulty(fourLayers({ endpoint: { R: x } })).difficulty;
      const byA = computeDifficulty(fourLayers({ endpoint: { A: x } })).difficulty;
      assert.ok(byR >= prevByR, `D decreased as R rose to ${x}`);
      assert.ok(byA <= prevByA, `D increased as A rose to ${x}`);
      prevByR = byR;
      prevByA = byA;
    }
  });
});

describe('Axiom 3 — Weakest-link collapse', () => {
  it('a single breached human layer collapses D to 0 even with perfect cryptography', () => {
    const layers = fourLayers({
      cryptography: { R: 1.0, A: 0 },
      infrastructure: { R: 1.0, A: 0 },
      endpoint: { R: 1.0, A: 0 },
      human: { R: 0.4, A: 0.9 },
    });
    const r = computeDifficulty(layers);
    assert.equal(residualResistance(layers[3]!), 0);
    assert.equal(r.breakdown.find((b) => b.name === 'human')!.residual, 0);
    assert.equal(r.difficulty, 0);
    assert.equal(r.weakestLayer, 'human');
    assert.ok(r.baselineDifficulty > 0, 'baseline is unaffected by pressure');
  });

  it('collapses at the exact boundary γ_j·A_j = R_j', () => {
    const layers = fourLayers({ cryptography: { R: 1 }, endpoint: { R: 0.5, A: 0.25, gamma: 2 } });
    assert.equal(residualResistance(layers[2]!), 0);
    assert.equal(computeDifficulty(layers).difficulty, 0);
  });

  it('collapses for every layer position, regardless of weight or other layers', () => {
    const rand = rng(6);
    for (let t = 0; t < TRIALS; t++) {
      const k = 2 + Math.floor(rand() * 5);
      const w = randomWeights(rand, k);
      const j = Math.floor(rand() * k);
      const layers: Layer[] = w.map((wi, i) => {
        if (i !== j) return { name: `l${i}`, R: 1, A: 0, gamma: 1, w: wi };
        const gamma = 0.1 + rand() * 3;
        const R = rand();
        // Choose A so that γ·A ≥ R (A ≤ 1 required): pressure meets or exceeds resilience.
        const A = Math.min(1, R / gamma + rand() * (1 - Math.min(1, R / gamma)));
        return { name: `l${i}`, R, A, gamma, w: wi };
      });
      const breached = layers[j]!;
      if ((breached.gamma ?? 1) * breached.A < breached.R) continue; // unreachable when R > γ
      const r = computeDifficulty(layers);
      assert.equal(r.breakdown[j]!.residual, 0);
      assert.equal(r.difficulty, 0);
      assert.equal(r.weakestLayer, `l${j}`);
    }
  });

  it('a zero-resilience layer (R_j = 0) yields D = 0 and D_0 = 0', () => {
    const layers = fourLayers({ cryptography: { R: 1, A: 0 }, human: { R: 0, A: 0 } });
    const r = computeDifficulty(layers);
    assert.equal(r.difficulty, 0);
    assert.equal(r.baselineDifficulty, 0);
  });
});

describe('Axiom 4 — Zero-pressure identity: A ≡ 0 ⇒ D = D_0', () => {
  it('D equals ∏ R_i^{w_i} for random configurations', () => {
    const rand = rng(7);
    for (let t = 0; t < TRIALS; t++) {
      const layers = randomLayers(rand).map((l) => ({ ...l, A: 0 }));
      const r = computeDifficulty(layers);
      const closedForm = layers.reduce((p, l) => p * Math.pow(l.R, l.w), 1);
      assert.equal(r.difficulty, r.baselineDifficulty);
      assert.equal(r.difficulty, baselineDifficulty(layers));
      assert.ok(approxEqual(r.difficulty, closedForm), `${r.difficulty} ≠ ${closedForm}`);
      r.breakdown.forEach((b, i) => assert.equal(b.residual, layers[i]!.R));
    }
  });

  it('is independent of γ when there is no pressure', () => {
    const base = fourLayers({
      cryptography: { A: 0 }, infrastructure: { A: 0 }, endpoint: { A: 0 }, human: { A: 0 },
    });
    const amplified = base.map((l) => ({ ...l, gamma: 50 }));
    assert.equal(computeDifficulty(amplified).difficulty, computeDifficulty(base).difficulty);
  });

  it('matches a hand-computed value', () => {
    const layers: Layer[] = [
      { name: 'cryptography', R: 0.95, A: 0, w: 0.4 },
      { name: 'infrastructure', R: 0.8, A: 0, w: 0.3 },
      { name: 'endpoint', R: 0.7, A: 0, w: 0.2 },
      { name: 'human', R: 0.5, A: 0, w: 0.1 },
    ];
    const expected = 0.95 ** 0.4 * 0.8 ** 0.3 * 0.7 ** 0.2 * 0.5 ** 0.1;
    assert.ok(approxEqual(computeDifficulty(layers).difficulty, expected));
  });
});
