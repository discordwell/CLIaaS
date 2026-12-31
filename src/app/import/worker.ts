/** Reads the export beside the page, so that the page stays quick. The model stays here; the page sees a summary. */

import type { Source } from '@/lib/import/archive';
import { choose, isOpen } from '@/lib/import/choose';
import { readExport } from '@/lib/import/read';
import type { Choice, Counts, ImportRecord, Message, Progress, ReadOptions, ReadResult } from '@/lib/import/types';
import { countsOf } from '@/lib/import/types';
import { packed } from '@/lib/import/wire';

export interface PreviewTicket {
  id: string;
  number: string;
  subject: string;
  status: string;
  priority: string;
  requester: string;
  assignee: string | null;
  at: string;
  snippet: string;
  messages: Array<Pick<Message, 'id' | 'type' | 'body' | 'createdAt' | 'attachments'> & { from: string; staff: boolean }>;
  more: number;
}
export interface Chosen { counts: Counts; preview: PreviewTicket[] }
export type Summary = Omit<ReadResult, 'model'> & { counts: Counts; open: number; oldest: string | null; newest: string | null; ms: number };

export type Ask =
  | { type: 'read'; files: Source[]; options: ReadOptions }
  | { type: 'choose'; choice: Choice }
  | { type: 'send'; choice: Choice };
export type Tell =
  | { type: 'progress'; progress: Progress }
  | { type: 'read'; summary: Summary }
  | { type: 'chosen'; chosen: Chosen }
  | { type: 'sending'; done: number }
  | { type: 'writing' }
  | { type: 'done'; record: ImportRecord }
  | { type: 'failed'; error: string };

const PREVIEW = 12;
let result: ReadResult | null = null;
let names: string[] = [];
const tell = (message: Tell): void => postMessage(message);

function preview({ model }: ReadResult, choice: Choice): Chosen {
  const chosen = choose(model, choice);
  const team = new Set(chosen.team.map((p) => p.id));
  const called = new Map([...chosen.customers, ...chosen.team].map((p) => [p.id, p.name]));
  // The way the inbox sorts: what moved last comes first, open before the rest.
  const first = [...chosen.tickets].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, PREVIEW);
  const threads = new Map(first.map((t) => [t.id, [] as Message[]]));
  for (const m of chosen.messages) threads.get(m.ticketId)?.push(m);
  return {
    counts: countsOf(chosen),
    preview: first.map((t) => {
      const thread = threads.get(t.id)!.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
      const last = thread.filter((m) => m.type === 'reply').at(-1);
      return {
        id: t.id, number: t.number ?? t.externalId, subject: t.subject || '(no subject)', status: t.status ?? 'open', priority: t.priority ?? 'normal', requester: (t.requester && called.get(t.requester)) || 'Unknown',
        assignee: (t.assignee && called.get(t.assignee)) || null, at: t.updatedAt, snippet: (last?.body ?? '').replace(/\s+/g, ' ').slice(0, 160),
        messages: thread.slice(0, 8).map((m) => ({
          id: m.id, type: m.type, body: m.body.length > 4_000 ? `${m.body.slice(0, 4_000)}…` : m.body, createdAt: m.createdAt, ...(m.attachments ? { attachments: m.attachments } : {}),
          from: m.author.startsWith('agent:') ? m.author.slice(6) : called.get(m.author) ?? 'Unknown', staff: m.author !== t.requester && (team.has(m.author) || m.author.startsWith('agent:')),
        })),
        more: Math.max(0, thread.length - 8),
      };
    }),
  };
}

async function answer(response: Response): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(response.status === 401 ? 'You are signed out. Sign in again in another tab, then press Import.' : response.status === 403 ? 'Only an admin of this workspace can import.' : typeof body.error === 'string' ? body.error : 'The server did not take it.');
  return body;
}

async function send(read: ReadResult, choice: Choice): Promise<void> {
  const upload = crypto.randomUUID();
  let parts = 0;
  tell({ type: 'sending', done: 0 });
  for await (const { blob, done } of packed(choose(read.model, choice))) {
    await answer(await fetch(`/api/import/parts/${upload}?part=${parts++}`, { method: 'PUT', body: blob, headers: { 'content-type': 'application/octet-stream' } }));
    tell({ type: 'sending', done });
  }
  tell({ type: 'writing' });
  const body = await answer(await fetch('/api/import', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ upload, parts, from: read.from, files: names, problems: read.problems }),
  }));
  tell({ type: 'done', record: body.import as ImportRecord });
}

onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    if (data.type === 'read') {
      const began = performance.now();
      result = null;
      names = data.files.map((f) => f.name).slice(0, 100);
      const read = await readExport(data.files, data.options, (progress) => tell({ type: 'progress', progress }));
      result = read;
      const { model, ...rest } = read;
      let [oldest, newest] = [null as string | null, null as string | null];
      for (const t of model.tickets) {
        if (!oldest || t.createdAt < oldest) oldest = t.createdAt;
        if (!newest || t.updatedAt > newest) newest = t.updatedAt;
      }
      tell({ type: 'read', summary: { ...rest, counts: countsOf(model), open: model.tickets.filter(isOpen).length, oldest, newest, ms: performance.now() - began } });
    } else if (result && data.type === 'choose') {
      tell({ type: 'chosen', chosen: preview(result, data.choice) });
    } else if (result && data.type === 'send') {
      await send(result, data.choice);
    }
  } catch (err) {
    tell({ type: 'failed', error: err instanceof Error ? err.message : String(err) });
  }
};
