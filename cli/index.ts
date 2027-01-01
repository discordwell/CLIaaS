#!/usr/bin/env node
import { VERSION } from './env.js';
import { Command, CommanderError } from 'commander';
import { MORE, SETUP, UNFINISHED, commandGroup, registerDaily } from './commands/index.js';
import { showDesk } from './commands/everyday.js';
import { outputError, setJsonMode } from './output.js';
import { bold, dim, hints } from './text.js';
import { unfinished } from './unfinished.js';

const DAILY = ['inbox', 'next', 'show', 'reply', 'note', 'assign', 'tag', 'solve', 'approve', 'reject', 'watch', 'find', 'articles'];
const RARE = ['set', 'undo', 'release', 'handover', 'new', 'policy'];

function inLines(names: string[]): string[] {
  const lines = [''];
  for (const n of names) {
    if (`${lines[lines.length - 1]}, ${n}`.length > 74) lines.push('');
    lines[lines.length - 1] += `${lines[lines.length - 1] ? ', ' : ''}${n}`;
  }
  return lines.map((l, i) => dim(`  ${l}${i < lines.length - 1 ? ',' : ''}`));
}

function help(program: Command): string {
  const about = (names: string[]): string[] => hints(names.map((n) => {
    const c = program.commands.find((x) => x.name() === n)!;
    return [`${n} ${c.registeredArguments.map((a) => {
      const word = `${a.name()}${a.variadic ? '...' : ''}`;
      return a.required ? `<${word}>` : `[${word}]`;
    }).join(' ')}`.trim(), c.description()];
  }));
  return [
    `${bold('cliaas')}  ${dim('the support desk in your terminal. Without a command it shows the desk.')}`,
    '', 'Every day', ...about(DAILY),
    '', 'Now and then', ...about(RARE),
    '', 'To begin', ...hints(Object.entries(SETUP).map(([n, m]) => [n, m.about])),
    '', 'More', ...inLines(Object.keys(MORE)),
    ...(unfinished() ? ['', 'Not finished', ...inLines(Object.keys(UNFINISHED))] : []),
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
  const program = new Command('cliaas').version(VERSION).option('--json', 'the answer as JSON').exitOverride()
    .showHelpAfterError('cliaas --help lists all commands.');
  program.helpInformation = () => `${help(program)}\n`;
  program.hook('preAction', () => setJsonMode(!!program.opts<{ json?: boolean }>().json));
  registerDaily(program);
  for (const c of program.commands) c.showHelpAfterError();

  const names = args.filter((a) => !a.startsWith('-'));
  const name = names[names[0] === 'help' ? 1 : 0] ?? '';
  const group = commandGroup(name);
  if (group) (await group.load())(program);
  await program.parseAsync(args, { from: 'user' });
  if (group?.files && process.env.DATABASE_URL) {
    console.error(dim(`cliaas ${name} keeps its data in files on this machine and not in Postgres. The web app does not show it.`));
  }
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
