/**
 * The sample desk: a made-up company to try the program with, no account needed.
 * Its tickets are read only and shared; what a visitor does is a small file of their own.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { openFileStore, readLines, type FileDesk, type FileStore } from './file-store';
import { dataDir } from './paths';

export { SAMPLE_COOKIE, SAMPLE_HEADER, isSampleId } from './sample-id';

const KEEP_HOURS = 48;
const KEEP_DESKS = 2_000;
/** Enough for thousands of steps. Nobody fills the disk through a desk without an account. */
const MAX_BYTES = 2_000_000;

export function sampleFolder(): string {
  const candidates = [
    process.env.CLIAAS_SAMPLE_DIR,
    join(process.cwd(), 'fixtures', 'demo-desk'),
    process.argv[1] ? join(dirname(process.argv[1]), '..', 'fixtures', 'demo-desk') : undefined,
  ];
  const found = candidates.find((dir) => dir && existsSync(join(dir, 'tickets.jsonl')));
  if (!found) throw new Error('The sample desk is missing (fixtures/demo-desk).');
  return found;
}

const visitors = (): string => join(dataDir(), 'sample');

export const newSampleId = (): string => Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64url');

/** Each new desk takes the old ones away, so that there are never too many, however they came to be. */
function tidy(root: string): void {
  const old = readdirSync(root).filter((f) => f.endsWith('.jsonl'))
    .map((f) => ({ path: join(root, f), at: statSync(join(root, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  const limit = Date.now() - KEEP_HOURS * 3_600_000;
  old.forEach((f, i) => {
    if (f.at < limit || i >= KEEP_DESKS) rmSync(f.path, { force: true });
  });
}

/** Opens the visitor's desk; an unknown or expired one starts afresh. */
export function openSample(id: string): FileStore {
  const log = join(visitors(), `${id}.jsonl`);
  let found: FileDesk | null = null;
  return openFileStore(`sample:${id}`, () => (found && existsSync(log) ? found : (found = { ...locateSample(log), maxBytes: MAX_BYTES })));
}

/** When this desk was opened. What is older belongs to the sample. */
export function sampleSince(id: string): string {
  return sinceOf(join(visitors(), `${id}.jsonl`));
}

function sinceOf(log: string): string {
  if (!existsSync(log)) {
    mkdirSync(dirname(log), { recursive: true });
    tidy(dirname(log));
    appendFileSync(log, `${JSON.stringify({ sampleSince: new Date().toISOString() })}\n`);
  }
  return (JSON.parse(readFileSync(log, 'utf-8').split('\n', 1)[0]) as { sampleSince: string }).sampleSince;
}

export function locateSample(log: string): FileDesk {
  const folder = sampleFolder();
  return { base: [folder], seedLog: join(folder, 'desk.jsonl'), log, shiftMs: Date.parse(sinceOf(log)) - anchorOf(folder) };
}

const anchorOf = (folder: string): number =>
  Date.parse((JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf-8')) as { anchor: string }).anchor);

/** The sample company as a desk of one's own (`cliaas demo`), with today's dates. */
export function copySample(to: string): void {
  const folder = sampleFolder();
  const shiftMs = Date.now() - anchorOf(folder);
  mkdirSync(to, { recursive: true });
  for (const name of ['customers', 'organizations', 'team', 'kb_articles', 'messages', 'desk', 'tickets']) {
    const lines = readLines<object>(join(folder, `${name}.jsonl`), shiftMs);
    writeFileSync(join(to, `${name}.jsonl`), lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  }
}
