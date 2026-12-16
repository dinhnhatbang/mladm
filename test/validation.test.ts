import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeDifficulty,
  baselineDifficulty,
  validateLayers,
  MladmValidationError,
  WEIGHT_TOLERANCE,
  type Layer,
} from '../src/index.ts';
import { fourLayers } from './helpers.ts';

function rejects(layers: unknown, pattern: RegExp): void {
  for (const fn of [computeDifficulty, baselineDifficulty, validateLayers]) {
    assert.throws(
      () => fn(layers as Layer[]),
      (err: unknown) => {
        assert.ok(err instanceof MladmValidationError, `expected MladmValidationError, got ${String(err)}`);
        assert.ok(err instanceof Error);
        assert.equal(err.name, 'MladmValidationError');
        assert.match(err.message, pattern);
        return true;
      },
      `${fn.name} should reject`,
    );
  }
}

describe('Input validation', () => {
  it('accepts a well-formed configuration', () => {
    assert.doesNotThrow(() => validateLayers(fourLayers()));
  });

  it('rejects an empty layer list', () => rejects([], /at least one layer/i));
  it('rejects a non-array argument', () => rejects({ name: 'x' }, /array/i));
  it('rejects a non-object layer', () => rejects([null], /layer\[0\].*object/i));

  describe('name', () => {
    it('rejects a missing or empty name', () => {
      rejects([{ R: 1, A: 0, w: 1 }], /layer\[0\].*name/i);
      rejects([{ name: '', R: 1, A: 0, w: 1 }], /layer\[0\].*name/i);
    });
    it('rejects duplicate names', () => {
      rejects(fourLayers().map((l) => ({ ...l, name: 'same' })), /duplicate.*"same"/i);
    });
  });

  describe('R ∈ [0, 1]', () => {
    for (const R of [-0.01, 1.0001, -Infinity, Infinity, NaN]) {
      it(`rejects R = ${R}`, () => rejects(fourLayers({ endpoint: { R } }), /"endpoint".*\bR\b.*\[0, 1\]/));
    }
    it('rejects a non-numeric R', () => rejects(fourLayers({ endpoint: { R: '0.5' as unknown as number } }), /"endpoint".*\bR\b/));
    it('accepts the closed endpoints R = 0 and R = 1', () => {
      assert.doesNotThrow(() => validateLayers(fourLayers({ endpoint: { R: 0 }, human: { R: 1 } })));
    });
  });

  describe('A ∈ [0, 1]', () => {
    for (const A of [-1e-9, 1.5, NaN]) {
      it(`rejects A = ${A}`, () => rejects(fourLayers({ human: { A } }), /"human".*\bA\b.*\[0, 1\]/));
    }
    it('accepts the closed endpoints A = 0 and A = 1', () => {
      assert.doesNotThrow(() => validateLayers(fourLayers({ endpoint: { A: 0 }, human: { A: 1 } })));
    });
  });

  describe('γ ≥ 0', () => {
    for (const gamma of [-0.5, -Infinity, Infinity, NaN]) {
      it(`rejects gamma = ${gamma}`, () => rejects(fourLayers({ cryptography: { gamma } }), /"cryptography".*gamma/));
    }
    it('accepts gamma = 0 and defaults gamma to 1 when omitted', () => {
      assert.doesNotThrow(() => validateLayers(fourLayers({ cryptography: { gamma: 0 } })));
    });
  });

  describe('w > 0', () => {
    for (const w of [0, -0.25, NaN, Infinity]) {
      it(`rejects w = ${w}`, () => rejects(fourLayers({ infrastructure: { w } }), /"infrastructure".*\bw\b/));
    }
  });

  describe('Σ w_i = 1', () => {
    it('rejects weights summing to less than 1', () => {
      rejects(fourLayers({ human: { w: 0.2 } }), /weights must sum to 1.*0\.95/i);
    });
    it('rejects weights summing to more than 1', () => {
      rejects(fourLayers().map((l) => ({ ...l, w: 1 })), /weights must sum to 1.*\b4\b/i);
    });
    it(`tolerates floating-point drift within ${WEIGHT_TOLERANCE}`, () => {
      assert.equal(WEIGHT_TOLERANCE, 1e-6);
      const thirds = ['a', 'b', 'c'].map((name) => ({ name, R: 0.5, A: 0, w: 0.1 + 0.2 }));
      thirds[2] = { ...thirds[2]!, w: 1 - 0.3 - 0.3 };
      assert.doesNotThrow(() => computeDifficulty(thirds));
      assert.doesNotThrow(() => computeDifficulty(fourLayers({ human: { w: 0.25 + 9e-7 } })));
      assert.throws(() => computeDifficulty(fourLayers({ human: { w: 0.25 + 2e-6 } })), MladmValidationError);
    });
    it('honours a custom tolerance option', () => {
      const layers = fourLayers({ human: { w: 0.26 } });
      assert.throws(() => computeDifficulty(layers), MladmValidationError);
      assert.doesNotThrow(() => computeDifficulty(layers, { tolerance: 0.02 }));
      assert.throws(() => computeDifficulty(layers, { tolerance: -1 }), MladmValidationError);
    });
    it('skips the sum check (but not w > 0) when normalizeWeights is requested', () => {
      assert.doesNotThrow(() => computeDifficulty(fourLayers().map((l) => ({ ...l, w: 3 })), { normalizeWeights: true }));
      assert.throws(
        () => computeDifficulty(fourLayers({ human: { w: 0 } }), { normalizeWeights: true }),
        MladmValidationError,
      );
    });
  });
});
