/** Takes an export of another helpdesk into the desk, the same way the page /import does. */

import { openAsBlob, readdirSync, statSync, writeFileSync } from 'fs';
import { basename, join, resolve } from 'path';
import chalk from 'chalk';
import type { Command } from 'commander';
import type { Source } from '@/lib/import/archive';
import { choose } from '@/lib/import/choose';
import { compare, decidedBefore, isNews, prefixesOf, type Comparison, type Importer } from '@/lib/import/merge';
import { importerFor } from '@/lib/import/open';
import { readExport } from '@/lib/import/read';
import { repliesAt } from '@/lib/import/replies';
import { problemsCsv } from '@/lib/import/report';
import { countsOf, type Counts, type Decisions, type ImportRecord, type ReadResult } from '@/lib/import/types';
import type { Problem } from '@/lib/import/types';
import { isJsonMode, output, outputError } from '../output.js';
import { whoAmI } from '../desk.js';
import { apartFromSample, workspace } from '../sample.js';
import { SELF } from '../self.js';

interface Options {
  dryRun?: boolean;
  onlyOpen?: boolean;
  since?: string;
  closeSilent?: string;
  problems?: string;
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

function printProblems({ problems, cases }: ReadResult): void {
  for (const [level, title, paint] of LEVELS) {
    const mine = problems.filter((p) => p.level === level);
    if (!mine.length) continue;
    console.log(`\n${paint(title)}`);
    for (const p of mine) {
      console.log(`  ${p.title}. ${p.done}`.trimEnd());
      const [first] = cases[p.kind] ?? [];
      const seen = [first?.where, first?.ticket && `#${first.ticket}`, first?.text].filter(Boolean).join('  ');
      if (seen) console.log(chalk.dim(`    ${seen}`));
    }
  }
}

function filesIn(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).filter((name) => !name.startsWith('.')).flatMap((name) => filesIn(join(path, name)));
}

const newsOf = ({ added, changed, unchanged }: Comparison): string => {
  if (!added.length && !changed.length) return `All ${n(unchanged, 'ticket')} are here already. Nothing new.`;
  const kept = changed.filter((c) => c.kept.length).length;
  return `${[changed.length && `${changed.length.toLocaleString('en-US')} changed`, added.length && `${added.length.toLocaleString('en-US')} new`].filter(Boolean).join(', ')}. The other ${unchanged.toLocaleString('en-US')} are here already and stay as they are.${kept ? ` ${n(kept, 'ticket was', 'tickets were')} changed here as well: what was done here stays.` : ''}`;
};

/** As the page says it: the first thing somebody is afraid of. */
async function printMails(dir?: string): Promise<void> {
  const { openDesk, openWorkspace } = await import('@/lib/desk/open');
  const { mail, through } = await repliesAt(dir ? await openDesk(null, dir) : await openWorkspace(await workspace()));
  console.log(chalk.dim(`An import mails nobody and starts no rule, webhook or agent. ${through.length ? `Replies written later go out through the connected helpdesk (${through.join(', ')}).` : mail ? 'Replies written later go out by e-mail.' : 'Replies written later stay here until e-mail is connected.'}`));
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
      throw new Error(`${result.error}${result.later ? `\n${SELF} import --undo ${result.later.name}` : ''}${which}${result.code === 'worked_on' ? '\nTo keep those and take out the rest, add --keep-worked.' : ''}`);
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
      for (const r of imports) console.log(`${r.name}  ${n(r.added, 'new ticket')}, ${r.updated} changed  ${chalk.dim(`${r.by}  ${r.files.join(', ')}`)}`);
    });
  } finally {
    await close();
  }
}

async function run(paths: string[], options: Options): Promise<void> {
  const since = sinceDate(options.since);
  const quiet = sinceDate(options.closeSilent);
  const sources: Source[] = [];
  for (const path of paths) {
    const root = resolve(path);
    for (const file of filesIn(root)) sources.push({ name: file === root ? basename(file) : file.slice(resolve(root, '..').length + 1), blob: await openAsBlob(file) });
  }
  const live = process.stderr.isTTY && !isJsonMode();
  const { importer, close } = await open(options.dir);
  try {
    // What was decided in an earlier import holds again, unless it is said here.
    const before = decidedBefore(await importer.list());
    const tables = Object.fromEntries(Object.entries(before.tables ?? {}).map(([key, t]) => [key, { ...t, ...(options.zone ? { zone: options.zone } : {}), ...(options.monthFirst ? { dayFirst: false } : {}) }]));
    const zone = options.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const read = await readExport(sources, { zone, tables, statuses: before.statuses, ...(options.monthFirst ? { dayFirst: false } : {}) }, live ? (p) => process.stderr.write(`\r\x1b[K${Math.round(p.done * 100)} %  ${n(p.tickets, 'ticket')}`) : undefined);
    if (live) process.stderr.write('\r\x1b[K');
    if (options.problems) writeFileSync(options.problems, problemsCsv(read.problems, read.cases));
    const model = choose(read.model, { onlyOpen: options.onlyOpen, since, quiet, team: before.team });
    const counts = countsOf(model);
    const news = compare(model, await importer.known(prefixesOf(model)), { decided: before.statuses });
    if (!isJsonMode()) {
      console.log(`${chalk.bold(read.from || 'Nothing recognised')}: ${counted(counts)}`);
      for (const t of read.tables) console.log(chalk.dim(`  ${t.file}: ${t.headers.map((h, i) => (t.columns[i] ? `${h} = ${t.columns[i]}` : `${h} left out`)).join(', ')}${t.zone ? `; dates in the time of ${t.zone}` : ''}`));
      printProblems(read);
      if (options.problems) console.log(chalk.dim(`\nEvery single one is in ${options.problems}.`));
      if (news.unchanged || news.changed.length) console.log(`\n${newsOf(news)}`);
      console.log();
    }
    if (read.nothing) throw new Error(read.nothing);
    if (!counts.tickets && !counts.customers && !counts.articles) throw new Error('No ticket fits.');

    if (options.dryRun) {
      if (!isJsonMode()) await printMails(options.dir);
      output({ from: read.from, counts, new: news.added.length, changed: news.changed.length, unchanged: news.unchanged, files: read.files, tables: read.tables, problems: read.problems }, () => console.log('Nothing was changed. Without --dry-run it comes in.'));
      return;
    }
    const decisions: Decisions = {
      ...before, tables: { ...before.tables, ...Object.fromEntries(read.tables.filter((t) => !t.lacks).map(({ key, kind, columns, zone: z, dayFirst }) => [key, { kind, columns, ...(z ? { zone: z } : {}), ...(dayFirst !== undefined ? { dayFirst } : {}) }])) },
    };
    if (!options.withSample) await apartFromSample(importer);
    const done: ImportRecord = await importer.write(model, { from: read.from, by: whoAmI()?.name ?? 'You', files: paths.map((p) => basename(p)), problems: read.problems, decisions });
    if (!isJsonMode() && isNews(news)) await printMails(options.dir);
    output(done, () => {
      if (!done.name) { console.log(`Nothing new. ${n(done.unchanged, 'ticket is', 'tickets are')} here already.`); return; }
      console.log(`${chalk.green('Done.')} ${n(done.added, 'new ticket')}${done.updated ? `, ${done.updated} changed` : ''}${done.unchanged ? `, ${done.unchanged} as before` : ''}.`);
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
    .option('--close-silent <date>', 'Unfinished tickets on which nobody wrote since then come in closed')
    .option('--problems <file>', 'Save everything that was wrong, ticket by ticket, as CSV')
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
