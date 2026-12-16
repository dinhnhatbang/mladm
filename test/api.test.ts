import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeDifficulty,
  residualResistance,
  baselineDifficulty,
  normalizeWeights,
  DEFAULT_GAMMA,
  type Layer,
} from '../src/index.ts';
import { fourLayers, approxEqual, rng, randomLayers } from './helpers.ts';

describe('residualResistance (φ_i)', () => {
  it('computes clamp(R − γ·A) to [0, 1]', () => {
    assert.ok(approxEqual(residualResistance({ name: 'x', R: 0.9, A: 0.2, gamma: 1.5, w: 1 }), 0.6));
    assert.equal(residualResistance({ name: 'x', R: 0.2, A: 0.9, w: 1 }), 0);
    assert.equal(residualResistance({ name: 'x', R: 1, A: 0, w: 1 }), 1);
  });
  it('defaults γ to 1', () => {
    assert.equal(DEFAULT_GAMMA, 1);
    assert.ok(approxEqual(residualResistance({ name: 'x', R: 0.9, A: 0.3, w: 1 }), 0.6));
  });
  it('validates the layer it is given', () => {
    assert.throws(() => residualResistance({ name: 'x', R: 2, A: 0, w: 1 }), /R/);
  });
});

describe('computeDifficulty result object', () => {
  const layers: Layer[] = [
    { name: 'cryptography', R: 0.95, A: 0.1, gamma: 0.5, w: 0.4 },
    { name: 'infrastructure', R: 0.8, A: 0.3, w: 0.3 },
    { name: 'endpoint', R: 0.7, A: 0.4, gamma: 1.2, w: 0.2 },
    { name: 'human', R: 0.6, A: 0.5, w: 0.1 },
  ];
  const r = computeDifficulty(layers);

  it('has exactly the documented shape', () => {
    assert.deepEqual(Object.keys(r).sort(), ['baselineDifficulty', 'breakdown', 'difficulty', 'weakestLayer']);
    for (const b of r.breakdown) assert.deepEqual(Object.keys(b).sort(), ['name', 'residual', 'weightedContribution']);
  });

  it('reports the breakdown in input order with φ_i and φ_i^{w_i}', () => {
    assert.deepEqual(r.breakdown.map((b) => b.name), layers.map((l) => l.name));
    const expectedPhi = [0.9, 0.5, 0.22, 0.1];
    r.breakdown.forEach((b, i) => {
      assert.ok(approxEqual(b.residual, expectedPhi[i]!), `${b.name}: φ=${b.residual}`);
      assert.ok(approxEqual(b.weightedContribution, Math.pow(expectedPhi[i]!, layers[i]!.w)));
    });
  });

  it('D is the product of the weighted contributions', () => {
    const product = r.breakdown.reduce((p, b) => p * b.weightedContribution, 1);
    assert.ok(approxEqual(r.difficulty, product));
    const expected = 0.9 ** 0.4 * 0.5 ** 0.3 * 0.22 ** 0.2 * 0.1 ** 0.1;
    assert.ok(approxEqual(r.difficulty, expected));
  });

  it('reports D_0 = ∏ R_i^{w_i}', () => {
    const expected = 0.95 ** 0.4 * 0.8 ** 0.3 * 0.7 ** 0.2 * 0.6 ** 0.1;
    assert.ok(approxEqual(r.baselineDifficulty, expected));
    assert.equal(r.baselineDifficulty, baselineDifficulty(layers));
  });

  it('identifies the weakest layer as the one with the smallest weighted contribution', () => {
    // φ^w: cryptography 0.9^0.4 ≈ 0.959, infrastructure 0.5^0.3 ≈ 0.812,
    //      endpoint 0.22^0.2 ≈ 0.739, human 0.1^0.1 ≈ 0.794.
    // human has the lowest raw residual, but endpoint is the largest drag on D.
    const min = r.breakdown.reduce((a, b) => (b.weightedContribution < a.weightedContribution ? b : a));
    assert.equal(min.name, 'endpoint');
    assert.equal(r.weakestLayer, 'endpoint');
  });

  it('weakestLayer is weight-aware, not just the lowest residual', () => {
    const skewed: Layer[] = [
      { name: 'heavy', R: 0.5, A: 0, w: 0.9 },  // 0.5^0.9 ≈ 0.536
      { name: 'light', R: 0.2, A: 0, w: 0.1 },  // 0.2^0.1 ≈ 0.851
    ];
    assert.equal(computeDifficulty(skewed).weakestLayer, 'heavy');
  });

  it('weakestLayer breaks ties by input order', () => {
    assert.equal(computeDifficulty(fourLayers()).weakestLayer, 'cryptography');
  });

  it('weakestLayer is null when no layer reduces difficulty (every φ_i = 1)', () => {
    const perfect = fourLayers({
      cryptography: { R: 1, A: 0 }, infrastructure: { R: 1, A: 0 }, endpoint: { R: 1, A: 0 }, human: { R: 1, A: 0 },
    });
    const p = computeDifficulty(perfect);
    assert.equal(p.difficulty, 1);
    assert.equal(p.weakestLayer, null);
  });

  it('does not mutate its input', () => {
    const input = fourLayers();
    const snapshot = structuredClone(input);
    computeDifficulty(input, { normalizeWeights: true });
    assert.deepEqual(input, snapshot);
  });

  it('accepts frozen input', () => {
    const frozen = Object.freeze(fourLayers().map((l) => Object.freeze(l)));
    assert.doesNotThrow(() => computeDifficulty(frozen));
  });
});

describe('normalizeWeights', () => {
  it('rescales positive weights to sum to exactly 1 and returns new objects', () => {
    const raw = fourLayers().map((l, i) => ({ ...l, w: i + 1 }));
    const normalized = normalizeWeights(raw);
    assert.notEqual(normalized, raw);
    assert.deepEqual(normalized.map((l) => l.w), [0.1, 0.2, 0.3, 0.4]);
    assert.deepEqual(raw.map((l) => l.w), [1, 2, 3, 4], 'input untouched');
    normalized.forEach((l, i) => assert.equal(l.name, raw[i]!.name));
  });

  it('is what computeDifficulty uses under { normalizeWeights: true }', () => {
    const rand = rng(8);
    for (let t = 0; t < 200; t++) {
      const layers = randomLayers(rand).map((l) => ({ ...l, w: l.w * 7 }));
      assert.deepEqual(computeDifficulty(layers, { normalizeWeights: true }), computeDifficulty(normalizeWeights(layers)));
    }
  });

  it('rejects non-positive weights', () => {
    assert.throws(() => normalizeWeights(fourLayers({ human: { w: 0 } })), /"human".*\bw\b/);
  });
});
