// Marks dist/cjs as CommonJS so Node does not treat it as ESM
// (the root package.json declares "type": "module").
import { writeFileSync } from 'node:fs';

writeFileSync(
  new URL('../dist/cjs/package.json', import.meta.url),
  JSON.stringify({ type: 'commonjs' }, null, 2) + '\n',
);
