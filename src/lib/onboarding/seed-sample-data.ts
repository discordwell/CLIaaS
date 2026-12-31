/**
 * The sample company (fixtures/demo-desk) in a workspace of its own user: its tickets as if today were its day, with
 * their history and the drafts that wait. It is an import like any other and can be taken out again on /import.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { getDb } from '@/db';
import { DbStore } from '@/lib/desk/db-store';
import { readLines } from '@/lib/desk/file-store';
import { newId } from '@/lib/desk/plan';
import { sampleFolder } from '@/lib/desk/sample';
import type { Actor, Change } from '@/lib/desk/types';
import { Builder } from '@/lib/import/builder';
import { OWN_FILES, emptyOwn, settleOwn } from '@/lib/import/products/own';
import type { Rec } from '@/lib/import/products/shape';
import { Report } from '@/lib/import/report';
import { databaseImporter } from '@/lib/import/write-db';

const SAMPLE = 'Sample company';

export async function seedWorkspaceWithSampleData({ workspaceId }: { workspaceId: string }): Promise<{ tickets: number }> {
  const db = getDb();
  if (!db) throw new Error('The database cannot be reached.');
  const importer = databaseImporter(db, workspaceId);
  if ((await importer.list()).some((r) => r.from === SAMPLE)) return { tickets: 0 };

  const folder = sampleFolder();
  const { anchor } = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf-8')) as { anchor: string };
  const shift = Date.now() - Date.parse(anchor);
  const own = emptyOwn();
  for (const [file, kind] of Object.entries(OWN_FILES)) own[kind] = readLines<Rec>(join(folder, file), shift);
  const build = new Builder(new Report());
  settleOwn(own, build);
  const done = await importer.write(build.finish().model, { from: SAMPLE, by: 'CLIaaS', files: [], problems: [] });

  const numbers = new Map(own.tickets.map((t) => [String(t.id), String(t.externalId ?? t.id)]));
  const ids = new Map<string, string>();
  const idOf = (old: string): string => { if (!ids.has(old)) ids.set(old, newId()); return ids.get(old)!; };
  // People are found by name: their ids in the files are not those of the database.
  const actor = <T extends Actor | null | undefined>(a: T): T => (a ? { ...a, id: undefined } : a);
  const store = new DbStore(db, workspaceId);
  try {
    for (const c of readLines<Change>(join(folder, 'desk.jsonl'), shift)) {
      const number = numbers.get(c.ticketId);
      if (!number) continue;
      const result = await store.transact(number, ({ ticket: { id: ticketId } }) => ({
        ...c, id: idOf(c.id), ticketId,
        events: c.events.map((e) => ({
          ...e, id: idOf(e.id), ticketId, actor: actor(e.actor), was: actor(e.was),
          ...(e.messageId ? { messageId: idOf(e.messageId) } : {}), ...(e.proposalId ? { proposalId: idOf(e.proposalId) } : {}), ...(e.undoes ? { undoes: idOf(e.undoes) } : {}),
        })),
        ...(c.message ? { message: { ...c.message, id: idOf(c.message.id), ticketId, from: actor(c.message.from) } } : {}),
        ...(c.proposals ? { proposals: c.proposals.map((p) => ({ ...p, id: idOf(p.id), ticketId, actor: actor(p.actor), decidedBy: actor(p.decidedBy) })) } : {}),
        ...(c.patch ? { patch: { ...c.patch, ...(c.patch.assignee ? { assignee: actor(c.patch.assignee) } : {}) } } : {}),
        needsWaiting: undefined,
      }));
      if ('ok' in result && !result.ok) throw new Error(`Ticket ${number}: ${result.error}`);
    }
  } catch (err) {
    await importer.undo(done.name);
    throw err;
  }
  return { tickets: done.added };
}
