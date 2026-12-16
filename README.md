# MLADM — Multi-Layer Attack Difficulty Model

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25298037.svg)](https://doi.org/10.5281/zenodo.25298037)
[![npm](https://img.shields.io/npm/v/mladm.svg)](https://www.npmjs.com/package/mladm)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://github.com/dinhnhatbang/mladm/blob/main/LICENSE)

Reference TypeScript implementation of the **Multi-Layer Attack Difficulty Model (MLADM)** from
Dinh, N. B. (2026), *Multi-Layer Attack Difficulty Model (MLADM): A Generalized Framework for Quantifying Real-World Adversarial Resistance Beyond Cryptographic Complexity*, Zenodo, [doi:10.5281/zenodo.25298037](https://doi.org/10.5281/zenodo.25298037).
It has no runtime dependencies and ships as ESM and CommonJS with full type
definitions.

## The model

Real-world systems are defended by several layers at once: cryptography, infrastructure,
endpoints and people. MLADM scores how hard a system is to attack as one normalized number
D ∈ [0, 1]. A layer that holds keeps its share of the score. A layer that is fully
breached sends the whole score to zero, however strong the other layers are. Breaking the
weakest layer is enough.

For each defense layer i ∈ {1, …, k}:

| Symbol | Field | Domain | Meaning |
|---|---|---|---|
| Rᵢ | `R` | [0, 1] | Baseline structural resilience of the layer |
| Aᵢ | `A` | [0, 1] | Normalized adversarial capability / pressure applied to the layer |
| γᵢ | `gamma` | ≥ 0, default 1 | Sensitivity of the layer to that pressure |
| wᵢ | `w` | > 0, Σ wᵢ = 1 | Structural weight of the layer |

**Residual resistance** of layer i:

```text
φᵢ = max(0, min(1, Rᵢ − γᵢ·Aᵢ))
```

**Attack difficulty** (weighted geometric aggregation of the residuals):

```text
      k                                    k
D  =  ∏  max(0, min(1, Rᵢ − γᵢ·Aᵢ)) ^ wᵢ  =  ∏  φᵢ ^ wᵢ
     i=1                                  i=1
```

**Zero-pressure baseline**:

```text
       k
D₀  =  ∏  Rᵢ ^ wᵢ
      i=1
```

### Axiomatic properties

The test suite checks each property below on thousands of seeded random configurations
and on hand-picked edge cases.

1. **Boundedness.** 0 ≤ D ≤ D₀ ≤ 1.
2. **Monotonicity.** Raising Rᵢ never lowers D. Raising Aᵢ or γᵢ never raises D.
3. **Weakest-link collapse.** If γⱼ·Aⱼ ≥ Rⱼ for any layer j, then φⱼ = 0 and D = 0, even when every other layer has R = 1.
4. **Zero-pressure identity.** If Aᵢ = 0 for every i, then D = D₀.

## Installation

```sh
npm install mladm
```

Requires Node.js ≥ 22.18. The library uses no Node-specific APIs, so it also runs in browsers and other JavaScript runtimes.

## Quick start

Even near-perfect cryptography cannot save a system whose people are fully exposed:

```ts
import { computeDifficulty, type Layer } from 'mladm';

const system: Layer[] = [
  // Strong, well-reviewed cryptography: barely moved even by a capable adversary.
  { name: 'cryptography',   R: 1.0,  A: 0.9, gamma: 0.05, w: 0.4 },
  { name: 'infrastructure', R: 0.85, A: 0.3,              w: 0.25 },
  { name: 'endpoint',       R: 0.7,  A: 0.4,              w: 0.2 },
  { name: 'human',          R: 0.6,  A: 0.3,              w: 0.15 },
];

const before = computeDifficulty(system);
// before.difficulty          ≈ 0.555
// before.baselineDifficulty  ≈ 0.828   (D_0: difficulty with no adversarial pressure)
// before.weakestLayer        === 'endpoint'

// A targeted phishing campaign raises pressure on the human layer.
const phished = system.map((l) => (l.name === 'human' ? { ...l, A: 0.95 } : l));

const after = computeDifficulty(phished);
// after.difficulty   === 0         (weakest-link collapse: γ·A = 0.95 ≥ R = 0.6)
// after.weakestLayer === 'human'
// after.breakdown:
//   [ { name: 'cryptography',   residual: 0.955, weightedContribution: ≈0.982 },
//     { name: 'infrastructure', residual: 0.55,  weightedContribution: ≈0.861 },
//     { name: 'endpoint',       residual: 0.3,   weightedContribution: ≈0.786 },
//     { name: 'human',          residual: 0,     weightedContribution: 0     } ]
```

CommonJS works as well:

```js
const { computeDifficulty } = require('mladm');
```

## API

### `computeDifficulty(layers, options?) → MladmResult`

```ts
interface MladmResult {
  difficulty: number;            // D ∈ [0, 1]
  baselineDifficulty: number;    // D_0 = ∏ R_i^{w_i}
  weakestLayer: string | null;   // layer with the smallest φ_i^{w_i}; null if every φ_i = 1
  breakdown: Array<{
    name: string;
    residual: number;            // φ_i
    weightedContribution: number // φ_i^{w_i}; D is the product of these
  }>;
}
```

`weakestLayer` is the layer with the smallest weighted contribution, which is the layer that
lowers D the most. It takes weights into account, so it is not always the layer with the
lowest raw residual. Ties go to the layer listed first. It is `null` only when no layer lowers
D at all.

### Other exports

| Export | Description |
|---|---|
| `residualResistance(layer)` | φᵢ for a single layer |
| `baselineDifficulty(layers, options?)` | D₀ |
| `validateLayers(layers, options?)` | Throws `MladmValidationError` on the first violation |
| `normalizeWeights(layers)` | Returns a copy with weights rescaled so they sum to 1 |
| `MladmValidationError` | Error class thrown for invalid input (subclass of `Error`) |
| `WEIGHT_TOLERANCE` | `1e-6`, the default tolerance for \|Σ wᵢ − 1\| |
| `DEFAULT_GAMMA` | `1.0` |

`options` takes these fields:

- `normalizeWeights?: boolean`: rescale weights instead of rejecting weights that do not sum to 1. Each weight must still be > 0.
- `tolerance?: number`: override `WEIGHT_TOLERANCE`.

### Validation

Every entry point throws a `MladmValidationError` with a descriptive message in these cases:

- `layers` is not an array, or is empty.
- A layer has a missing, empty or duplicate `name`.
- `R` or `A` is outside [0, 1], or is not a finite number.
- `gamma` is negative or not finite.
- `w` is ≤ 0 or not finite.
- \|Σ wᵢ − 1\| > 10⁻⁶ and `normalizeWeights` is not set.

```text
MladmValidationError: Layer[3] "human": A (adversarial pressure) must be a finite number in [0, 1], got 1.2.
MladmValidationError: Layer weights must sum to 1 (tolerance 0.000001), but they sum to 0.95. Fix the weights or pass { normalizeWeights: true }.
```

## Development

```sh
npm install
npm test            # unit + property tests (node:test, runs the TypeScript sources directly)
npm run typecheck   # strict type check of src and tests
npm run build       # emits dist/esm and dist/cjs with .d.ts
npm run test:dist   # smoke-tests the built ESM and CJS entry points
```

## Citation

If you use MLADM in academic work, please cite:

```bibtex
@misc{dinh_2026_25298037,
  author       = {Dinh, Nhat Bang},
  title        = {{Multi-Layer Attack Difficulty Model (MLADM): A Generalized Framework for Quantifying Real-World Adversarial Resistance Beyond Cryptographic Complexity}},
  month        = dec,
  year         = {2026},
  publisher    = {Zenodo},
  doi          = {10.5281/zenodo.25298037},
  url          = {https://doi.org/10.5281/zenodo.25298037}
}
```

## License

[Apache License 2.0](https://github.com/dinhnhatbang/mladm/blob/main/LICENSE)
