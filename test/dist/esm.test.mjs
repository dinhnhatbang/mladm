// Smoke test of the published ESM entry point (run after `npm run build`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { computeDifficulty, MladmValidationError } from 'mladm';

test('ESM build: import "mladm" resolves to dist/esm and computes D', () => {
  const r = computeDifficulty([
    { name: 'cryptography', R: 1, A: 0, w: 0.5 },
    { name: 'human', R: 0.3, A: 0.6, w: 0.5 },
  ]);
  assert.equal(r.difficulty, 0);
  assert.equal(r.weakestLayer, 'human');
  assert.throws(() => computeDifficulty([]), MladmValidationError);
  assert.ok(existsSync(new URL('../../dist/esm/index.d.ts', import.meta.url)));
});
