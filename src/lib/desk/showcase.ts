/** The sample desk before anybody has touched it, for the front page: real tickets, a real draft, real counts. */

import { readFileSync } from 'fs';
import { join } from 'path';
import { byUrgency, needsReply } from './desk';
import { FileStore } from './file-store';
import { sampleFolder } from './sample';
import type { DeskRow, DeskThread } from './types';
import { firstDraft } from './visit';

export interface Showcase {
  views: Array<{ name: string; count: number }>;
  rows: DeskRow[];
  thread: DeskThread;
  /** What Claude did with the tickets that nobody had looked at. */
  run: Array<{ number: string; subject: string; why: string; handedOver: boolean }>;
  now: number;
}

let known: Showcase | undefined;

export async function showcase(): Promise<Showcase> {
  if (known) return known;
  const folder = sampleFolder();
  const now = Date.parse((JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf-8')) as { anchor: string }).anchor);
  const store = new FileStore(() => ({ base: [folder], seedLog: join(folder, 'desk.jsonl'), log: join(folder, 'nothing-yet') }));
  const all = await store.rows();
  const open = all.filter(needsReply).sort(byUrgency);
  const byId = new Map(all.map((t) => [t.id, t]));
  const recorded = readFileSync(join(folder, 'recorded.jsonl'), 'utf-8').split('\n').filter(Boolean)
    .map((line) => JSON.parse(line) as { ticketId: string; kind: string; why?: string; reasons?: string[] });
  return (known = {
    now,
    views: [
      { name: 'Needs a reply', count: open.length },
      { name: 'For approval', count: open.filter((t) => t.proposal || t.handoff).length },
      { name: 'Unassigned', count: all.filter((t) => !t.assignee && t.status !== 'solved' && t.status !== 'closed').length },
      { name: 'Waiting for customer', count: all.filter((t) => t.status === 'pending').length },
      { name: 'Solved', count: all.filter((t) => t.status === 'solved').length },
      { name: 'All', count: all.length },
    ],
    rows: open,
    thread: (await store.thread(firstDraft(all)!.id))!,
    run: recorded.map((r) => {
      const { number, subject } = byId.get(r.ticketId)!;
      return { number, subject, handedOver: r.kind === 'handoff', why: r.why ?? r.reasons!.join(' ') };
    }),
  });
}
