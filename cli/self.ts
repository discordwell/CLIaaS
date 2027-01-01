/** How this program is called here: what we tell somebody to type has to work when they type it. */

const started = process.argv[1] ?? '';

export const SELF = started.endsWith('.ts') ? 'pnpm cliaas' : /[\\/](node_modules[\\/]\.bin|_npx)[\\/]/.test(started) ? 'npx cliaas' : 'cliaas';
