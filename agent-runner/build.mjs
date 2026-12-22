// Bundles the runner into ONE ESM file (the studio exports it as .devdigest/runner.mjs).
// Usage: node build.mjs [--outfile <path>]   (default: dist/runner.mjs)
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const flag = process.argv.indexOf('--outfile');
const outfile = resolve(root, flag >= 0 ? process.argv[flag + 1] : 'dist/runner.mjs');

await build({
  entryPoints: [resolve(root, 'src/main.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  sourcemap: false,
  alias: {
    '@devdigest/shared': resolve(root, '../server/src/vendor/shared/index.ts'),
    '@devdigest/reviewer-core': resolve(root, '../reviewer-core/src/index.ts'),
    // One zod for shared + reviewer-core (the shared copy has no node_modules of its own).
    zod: resolve(root, '../reviewer-core/node_modules/zod'),
  },
  // openai (CJS) calls require() on node builtins, which a bare ESM bundle cannot do.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: 'warning',
});
console.log(`built ${outfile}`);
