// Smoke test of the published CommonJS entry point (run after `npm run build`).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');

test('CJS build: require("mladm") resolves to dist/cjs and computes D', () => {
  assert.match(require.resolve('mladm'), /dist[\\/]cjs[\\/]index\.js$/);
  const { computeDifficulty, MladmValidationError } = require('mladm');
  const r = computeDifficulty([{ name: 'only', R: 0.64, A: 0, w: 1 }]);
  assert.equal(r.difficulty, 0.64);
  assert.equal(r.baselineDifficulty, 0.64);
  assert.throws(() => computeDifficulty([{ name: 'x', R: 2, A: 0, w: 1 }]), MladmValidationError);
  assert.ok(existsSync(path.join(__dirname, '../../dist/cjs/index.d.ts')));
});
