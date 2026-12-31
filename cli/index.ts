#!/usr/bin/env node
import './env.js';
import { Command, CommanderError } from 'commander';
import { MORE, SETUP, loaderOf, registerDaily } from './commands/index.js';
import { showDesk } from './commands/everyday.js';
import { outputError, setJsonMode } from './output.js';
import { bold, dim, hints } from './text.js';

const DAILY = ['inbox', 'next', 'show', 'reply', 'note', 'assign', 'tag', 'solve', 'approve', 'reject', 'watch', 'find', 'articles'];
const RARE = ['set', 'undo', 'release', 'handover', 'new', 'policy'];

function help(program: Command): string {
  const about = (names: string[]): string[] => hints(names.map((n) => {
    const c = program.commands.find((x) => x.name() === n)!;
    return [`${n} ${c.registeredArguments.map((a) => {
      const word = `${a.name()}${a.variadic ? '...' : ''}`;
      return a.required ? `<${word}>` : `[${word}]`;
    }).join(' ')}`.trim(), c.description()];
  }));
  const names: string[] = [''];
  for (const n of Object.keys(MORE)) {
    if (`${names[names.length - 1]}, ${n}`.length > 74) names.push('');
    names[names.length - 1] += `${names[names.length - 1] ? ', ' : ''}${n}`;
  }
  return [
    `${bold('cliaas')}  ${dim('the support desk in your terminal. Without a command it shows the desk.')}`,
    '', 'Every day', ...about(DAILY),
    '', 'Now and then', ...about(RARE),
    '', 'To begin', ...hints(Object.entries(SETUP).map(([n, m]) => [n, m.about])),
    '', 'More', ...names.map((l, i) => dim(`  ${l}${i < names.length - 1 ? ',' : ''}`)),
    '', dim('cliaas COMMAND --help explains one. --json gives every answer as data.'),
  ].join('\n');
}

async function main(argv: string[]): Promise<void> {
  // `pnpm cliaas -- inbox` hands the two dashes through.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  if (args.every((a) => a === '--json')) {
    setJsonMode(args.length > 0);
    return showDesk();
  }
  const program = new Command('cliaas').version('0.1.0').option('--json', 'the answer as JSON').exitOverride()
    .showHelpAfterError('cliaas --help lists all commands.');
  program.helpInformation = () => `${help(program)}\n`;
  program.hook('preAction', () => setJsonMode(!!program.opts<{ json?: boolean }>().json));
  registerDaily(program);
  for (const c of program.commands) c.showHelpAfterError();

  const names = args.filter((a) => !a.startsWith('-'));
  const load = loaderOf(names[names[0] === 'help' ? 1 : 0] ?? '');
  if (load) (await load())(program);
  await program.parseAsync(args, { from: 'user' });
}

// `cliaas inbox | head` closes the pipe early, which is no error.
process.stdout.on('error', (err: NodeJS.ErrnoException) => process.exit(err.code === 'EPIPE' ? 0 : 1));

main(process.argv.slice(2)).catch((err: unknown) => {
  if (err instanceof CommanderError) {
    process.exitCode = err.exitCode === 0 ? 0 : 2;
    return;
  }
  outputError(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
