/** Makes a folder one in which Claude Code answers tickets. */

import type { Command } from 'commander';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'fs';
import { delimiter, dirname, join, relative, resolve } from 'path';
import { DATABASE_IN_FILE, ENV_FILE, HOME } from '../env.js';
import { Unknown, openHere, overviewOf, placeOf, tilde } from '../desk.js';
import { clearQueue } from '../mcp/prompts.js';
import { output } from '../output.js';
import { SELF } from '../self.js';
import { hints } from '../text.js';

const BEGIN = '<!-- cliaas -->';
const END = '<!-- /cliaas -->';

const RULES = `${BEGIN}
## Answering customers (CLIaaS)

The \`cliaas\` tools are our support desk. \`/clear-queue\` works through the waiting tickets. A person approves the drafts, in the web inbox or in a terminal of their own.

House rules for every answer. Change them here:
- In the customer's language. The answer first, then the steps. No filler, no blame, no exclamation marks.
- Only what the ticket or one of our articles says. No promised dates, no invented prices.
- Refunds, contracts, legal letters, personal data and people who are about to leave: hand over, with what you found.
- No signature: the desk adds the name.
${END}
`;

/** How this program was started, so that Claude Code starts the same one. */
function command(folder: string): { command: string; args: string[] } {
  const self = realpathSync(process.argv[1]);
  const on = (bin: string) => existsSync(bin) && realpathSync(bin) === self;
  if ((process.env.PATH ?? '').split(delimiter).some((dir) => dir && !dir.includes('node_modules') && !dir.includes('_npx') && on(join(dir, 'cliaas')))) return { command: 'cliaas', args: ['mcp'] };
  if (on(join(folder, 'node_modules', '.bin', 'cliaas'))) return { command: 'npx', args: ['cliaas', 'mcp'] };
  if (self.endsWith('.ts')) return { command: join(HOME, 'node_modules', '.bin', 'tsx'), args: ['--tsconfig', join(HOME, 'tsconfig.json'), self, 'mcp'] };
  return { command: 'node', args: [self, 'mcp'] };
}

function writeMcpJson(folder: string): string {
  const path = join(folder, '.mcp.json');
  let file: { mcpServers?: Record<string, unknown> } = {};
  if (existsSync(path)) {
    try {
      file = JSON.parse(readFileSync(path, 'utf-8')) as typeof file;
    } catch {
      throw new Unknown(`${path} is not valid JSON. Repair or remove it, then run ${SELF} init again. Nothing was written.`);
    }
  }
  // Only what is set and not a secret: everything else would arrive as the text "${NAME}".
  const env: Record<string, string | undefined> = Object.fromEntries(['CLIAAS_DATA_DIR', 'CLIAAS_API_URL', 'CLIAAS_AGENT', 'CLIAAS_TOOLS', 'CLIAAS_UNFINISHED', 'CLIAAS_WORKSPACE']
    .flatMap((name) => (process.env[name] ? [[name, name === 'CLIAAS_DATA_DIR' ? resolve(process.env[name]) : process.env[name]]] : [])));
  // The database address has a password in it: the server gets told where it is written instead.
  if (DATABASE_IN_FILE && !process.env.CLIAAS_API_URL) env.DOTENV_CONFIG_PATH = ENV_FILE;
  file.mcpServers = { ...file.mcpServers, cliaas: { ...command(folder), ...(Object.keys(env).length ? { env } : {}) } };
  writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`);
  return path;
}

function writeRules(folder: string): string {
  const path = join(folder, 'CLAUDE.md');
  const before = existsSync(path) ? readFileSync(path, 'utf-8') : '';
  // What somebody wrote into the section stays.
  if (!before.includes(BEGIN)) writeFileSync(path, before ? `${before.trimEnd()}\n\n${RULES}` : RULES);
  return path;
}

const TOOLS = ['desk_overview', 'next_ticket', 'read_ticket', 'find_tickets', 'search_articles', 'read_article', 'draft_reply', 'hand_over', 'release_ticket', 'undo', 'add_note', 'whats_new'];

/** The checkout of CLIaaS has the same one, so that Claude Code can be tried without setting up a folder. */
export const clearQueueFile = (): string => `---
description: Answer the waiting tickets; a person approves the drafts
argument-hint: "[tag, or how many]"
allowed-tools: ${TOOLS.map((t) => `mcp__cliaas__${t}`).join(', ')}
---
${clearQueue()}

What the person added (a tag to keep to, or how many tickets; empty means all): $ARGUMENTS
`;

function writeCommand(folder: string): string {
  const path = join(folder, '.claude', 'commands', 'clear-queue.md');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, clearQueueFile());
  return path;
}

export function registerInitCommand(program: Command): void {
  program.command('init [folder]').description('Set a folder up for Claude Code: tools, /clear-queue, house rules')
    .action(async (named?: string) => {
      // pnpm starts us in the checkout, wherever somebody typed it.
      const folder = resolve(process.env.INIT_CWD ?? process.cwd(), named ?? '.');
      if (folder === HOME) throw new Unknown(`This is the folder of CLIaaS itself, and it has all of that: start claude here and type /clear-queue. For a folder of its own: ${SELF} init ~/support`);
      mkdirSync(folder, { recursive: true });
      const written = [writeMcpJson(folder), writeCommand(folder), writeRules(folder)].map((p) => relative(folder, p));
      const desk = await openHere();
      const [waits, place] = [overviewOf(await desk.rows()), await placeOf(desk)];
      const server = process.env.CLIAAS_API_URL?.replace(/\/+$/, '');
      output({ written, folder, desk: place, needReply: waits.toAnswer.length }, () => console.log([
        ...written.map((p, i) => `  ${p.padEnd(34)}${['the tools, for Claude Code', 'the command /clear-queue', 'house rules for answers, yours to change'][i]}`),
        '',
        `The desk: ${place}`,
        ...(waits.all ? [''] : [`It is still empty. First: ${SELF} import FILE, or ${SELF} demo to try it.`, '']),
        ...hints([
          [`${named ? `cd ${tilde(folder)} && ` : ''}claude`, 'start Claude Code and allow the server "cliaas"'],
          ['/clear-queue', waits.toAnswer.length ? `it works on the ${waits.toAnswer.length} tickets that need a reply` : 'it answers what waits'],
          server ? [`${server}/tickets`, 'decide on its drafts'] : ['cliaas approve', 'in a second terminal: decide on its drafts'],
        ]),
      ].join('\n')));
    });
}
