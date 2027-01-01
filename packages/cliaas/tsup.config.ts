import { defineConfig } from 'tsup';
import { readFileSync } from 'fs';
import { isBuiltin } from 'module';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const { dependencies } = JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf-8')) as { dependencies: Record<string, string> };

/** Loaded only inside a request of the web app, which the package does not contain. */
const WEB_ONLY = ['../../src/lib/auth.ts', '../../src/lib/api-auth.ts'];

interface Built {
  inputs: Record<string, { imports: Array<{ path: string; kind: string; external?: boolean }> }>;
  outputs: Record<string, { entryPoint?: string }>;
}

// A path of our own that was not followed is an import of types only, or of nothing that is used.
const comesAlong = (path: string): boolean =>
  /^(\.|@\/|@cli\/)/.test(path) || isBuiltin(path) || Object.hasOwn(dependencies, path.split('/').slice(0, path.startsWith('@') ? 2 : 1).join('/'));

/** What would end in "Cannot find module" where only the package is installed: each time the way from a command to the module. */
function missing({ inputs, outputs }: Built): string[] {
  const way = (file: string, seen: Set<string>): string[] | undefined => {
    seen.add(file);
    for (const { path, kind, external } of inputs[file].imports) {
      if (kind === 'dynamic-import' || (external ? comesAlong(path) : seen.has(path))) continue;
      const on = external ? [path] : way(path, seen);
      if (on) return [file, ...on];
    }
  };
  return Object.values(outputs).flatMap(({ entryPoint: start }) => (start && !WEB_ONLY.includes(start) ? way(start, new Set())?.join(' > ') ?? [] : []));
}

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
    options.metafile = true;
  },
  esbuildPlugins: [{
    name: 'comes-along',
    setup: (build) => build.onEnd(({ metafile }) => ({ errors: missing(metafile as Built).map((text) => ({ text: `Not in the package: ${text}` })) })),
  }],
  // Everything from npm is installed as a dependency.
  external: [/^[a-z@][^:]*$/i],
  noExternal: [/^@\//, /^@cli\//, '@sentry/nextjs'],
});
