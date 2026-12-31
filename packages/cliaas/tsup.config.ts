import { defineConfig } from 'tsup';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

export default defineConfig({
  entry: { index: resolve(root, 'cli/index.ts'), 'mcp-server': resolve(root, 'cli/mcp/server.ts') },
  outDir: 'dist',
  format: 'esm',
  target: 'node20',
  platform: 'node',
  // Each command group becomes a file of its own that is read only when somebody uses it.
  splitting: true,
  clean: true,
  esbuildOptions(options) {
    options.alias = { '@': resolve(root, 'src'), '@cli': resolve(root, 'cli'), '@sentry/nextjs': resolve(here, 'stubs/sentry.ts') };
  },
  // Everything from npm is installed as a dependency.
  external: [/^[a-z@][^:]*$/i],
  noExternal: [/^@\//, /^@cli\//, '@sentry/nextjs'],
});
