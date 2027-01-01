/** Takes an export of another helpdesk into the desk, the same way the page /import does. */

import { openAsBlob, readdirSync, statSync } from 'fs';
import { basename, join, resolve } from 'path';
import chalk from 'chalk';
import type { Command } from 'commander';
import type { Source } from '@/lib/import/archive';
import { choose } from '@/lib/import/choose';
import type { Importer } from '@/lib/import/merge';
import { importerFor } from '@/lib/import/open';
import { readExport } from '@/lib/import/read';
import { countsOf, type Counts, type ImportRecord, type Problem } from '@/lib/import/types';
import { sampleIn } from '@/lib/onboarding/seed-sample-data';
import { ask } from '../ask.js';
import { whoAmI } from '../desk.js';
import { isJsonMode, output, outputError } from '../output.js';
import { SELF } from '../self.js';

interface Options {
  dryRun?: boolean;
  onlyOpen?: boolean;
  since?: string;
  zone?: string;
  monthFirst?: boolean;
  undo?: string;
  keepWorked?: boolean;
  list?: boolean;
  withSample?: boolean;
  dir?: string;
}

const n = (count: number, one: string, many = `${one}s`): string => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
const LEVELS: Array<[Problem['level'], string, (text: string) => string]> = [['lost', 'Does not come in', chalk.red], ['changed', 'Comes in mended', chalk.yellow], ['info', 'Good to know', chalk.dim]];

const counted = (c: Counts): string =>
  [n(c.tickets, 'ticket'), n(c.messages, 'message'), n(c.customers, 'customer'), c.organizations && n(c.organizations, 'company', 'companies'), c.team && n(c.team, 'teammate'), c.articles && n(c.articles, 'article')].filter(Boolean).join(', ');

function printProblems(problems: Problem[]): void {
  for (const [level, title, paint] of LEVELS) {
    const mine = problems.filter((p) => p.level === level);
    if (!mine.length) continue;
    console.log(`\n${paint(title)}`);
    for (const p of mine) {
      console.log(`  ${p.title}. ${p.done}`.trimEnd());
      if (p.example) console.log(chalk.dim(`    ${p.example}`));
    }
  }
}

function filesIn(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).filter((name) => !name.startsWith('.')).flatMap((name) => filesIn(join(path, name)));
}

async function open(dir?: string): Promise<{ importer: Importer; close: () => Promise<void> }> {
  if (dir || !process.env.DATABASE_URL) return { importer: await importerFor(undefined, dir), close: async () => {} };
  const [{ getDb, getPool }, schema, { getWorkspaceId }] = await Promise.all([import('@/db'), import('@/db/schema'), import('@/lib/data-provider/db-provider')]);
  const workspaceId = await getWorkspaceId(getDb(), schema);
  if (!workspaceId) throw new Error('The database has no workspace yet. Sign up in the web app first.');
  return { importer: await importerFor(workspaceId), close: async () => { await getPool()?.end(); } };
}

function sinceDate(text?: string): string | undefined {
  if (!text) return undefined;
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) throw new Error(`"${text}" is no date. Write it like 2026-01-31.`);
  return at.toISOString();
}

async function takeOut(name: string, keepWorked: boolean, dir?: string): Promise<void> {
  const { importer, close } = await open(dir);
  try {
    const result = await importer.undo(name, keepWorked);
    if (!result.ok) {
      const which = result.tickets ? ` #${result.tickets.slice(0, 10).join(', #')}${result.tickets.length > 10 ? ' and more' : ''}` : '';
      throw new Error(`${result.error}${which}${result.code === 'worked_on' ? '\nTo keep those and take out the rest, add --keep-worked.' : ''}`);
    }
    output(result, () => console.log(`${n(result.tickets, 'ticket')} taken out.${result.kept.length ? ` ${n(result.kept.length, 'ticket')} kept: #${result.kept.join(', #')}` : ''}`));
  } finally {
    await close();
  }
}

async function listImports(dir?: string): Promise<void> {
  const { importer, close } = await open(dir);
  try {
    const imports = await importer.list();
    output({ imports }, () => {
      if (!imports.length) console.log('Nothing was imported yet.');
      for (const r of imports) console.log(`${r.name}  ${n(r.added, 'new ticket')}, ${r.updated} updated  ${chalk.dim(r.by)}`);
    });
  } finally {
    await close();
  }
}

/** Invented articles and house rules must not answer real customers. */
async function apartFromSample(importer: Importer): Promise<void> {
  const sample = await sampleIn(importer);
  if (!sample) return;
  const why = 'This desk still holds the sample company, and its articles and house rules would answer your customers.';
  if (isJsonMode() || !process.stdin.isTTY || !process.stdout.isTTY) throw new Error(`${why} Take it out first: ${SELF} demo --remove. To mix them all the same, add --with-sample. Nothing was changed.`);
  const said = await ask(`${why} Take it out first? [Y/n] `);
  if (said === null) throw new Error('Nothing was changed.');
  if (/^n/i.test(said)) return;
  const gone = await importer.undo(sample.name);
  if (!gone.ok) throw new Error(gone.error);
  console.log('The sample company is gone.');
}

async function run(paths: string[], options: Options): Promise<void> {
  const since = sinceDate(options.since);
  const sources: Source[] = [];
  for (const path of paths) {
    const root = resolve(path);
    for (const file of filesIn(root)) sources.push({ name: file === root ? basename(file) : file.slice(resolve(root, '..').length + 1), blob: await openAsBlob(file) });
  }
  const live = process.stderr.isTTY && !isJsonMode();
  const zone = options.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const read = await readExport(sources, { zone, ...(options.monthFirst ? { dayFirst: false } : {}) }, live ? (p) => process.stderr.write(`\r\x1b[K${Math.round(p.done * 100)} %  ${n(p.tickets, 'ticket')}`) : undefined);
  if (live) process.stderr.write('\r\x1b[K');
  const model = choose(read.model, { onlyOpen: options.onlyOpen, since });
  const counts = countsOf(model);
  const nothing = !counts.tickets && !counts.customers && !counts.articles;
  if (!isJsonMode()) {
    console.log(`${chalk.bold(read.from || 'Nothing recognised')}: ${counted(counts)}`);
    for (const t of read.tables) console.log(chalk.dim(`  ${t.file}: ${t.headers.map((h, i) => (t.columns[i] ? `${h} = ${t.columns[i]}` : `${h} left out`)).join(', ')}`));
    printProblems(read.problems);
    console.log();
  }
  if (nothing) throw new Error('There is nothing in here that this program can take in.');

  if (options.dryRun) {
    output({ from: read.from, counts, files: read.files, tables: read.tables, problems: read.problems }, () => console.log('Nothing was changed. Without --dry-run it comes in.'));
    return;
  }
  const { importer, close } = await open(options.dir);
  try {
    if (!options.withSample) await apartFromSample(importer);
    const done: ImportRecord = await importer.write(model, { from: read.from, by: whoAmI()?.name ?? 'You', files: paths.map((p) => basename(p)), problems: read.problems });
    output(done, () => {
      if (!done.name) { console.log(`Nothing new. ${n(done.unchanged, 'ticket is', 'tickets are')} here already.`); return; }
      console.log(`${chalk.green('Done.')} ${n(done.added, 'new ticket')}${done.updated ? `, ${done.updated} updated` : ''}${done.unchanged ? `, ${done.unchanged} as before` : ''}.`);
      console.log(chalk.dim(`To take it out again: ${SELF} import --undo ${done.name}`));
    });
  } finally {
    await close();
  }
}

export function registerImportCommand(program: Command): void {
  program
    .command('import [files...]')
    .description('Take in an export of Zendesk, Freshdesk, Intercom, Help Scout, Gorgias, Front, or a spreadsheet')
    .option('--dry-run', 'Only say what would come in and what is wrong with it')
    .option('--only-open', 'Leave solved and closed tickets out')
    .option('--since <date>', 'Only tickets that moved since then')
    .option('--zone <zone>', 'Time zone of dates that have none (default: the one of this machine)')
    .option('--month-first', 'Read 03/04 as March 4')
    .option('--list', 'Show earlier imports')
    .option('--undo <name>', 'Take an import out again')
    .option('--keep-worked', 'With --undo: tickets somebody worked on stay')
    .option('--with-sample', 'Leave the sample company in the desk')
    .option('--dir <dir>', 'Data folder (default: CLIAAS_DATA_DIR)')
    .action(async (files: string[], options: Options) => {
      try {
        if (options.undo) await takeOut(options.undo, !!options.keepWorked, options.dir);
        else if (options.list) await listImports(options.dir);
        else if (files.length) await run(files, options);
        else throw new Error(`Which file? For example: ${SELF} import export.zip --dry-run`);
      } catch (err) {
        const missing = (err as NodeJS.ErrnoException).code === 'ENOENT' ? `There is no file ${(err as NodeJS.ErrnoException).path}.` : null;
        outputError(missing ?? (err instanceof Error ? err.message : String(err)));
        process.exitCode = 1;
      }
    });
}
