// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Desk } from '@/lib/desk/desk';
import { FileStore, localDesk } from '@/lib/desk/file-store';
import type { Action } from '@/lib/desk/types';
import { InboxModel } from '../model';

vi.mock('@/lib/desk/deliver', () => ({ route: async () => ({ via: 'here' }), mirror: async () => null }));

/** The inbox at a real desk in files; only the network between them is played. */
let dir: string;
let desk: Desk;
let online: boolean;
const pages: Array<() => void> = [];
const TICKETS = ['a', 'b', 'c'];

const play = async (url: string, init?: RequestInit): Promise<unknown> => {
  const ref = /^\/api\/desk\/tickets\/([^/]+)$/.exec(url)?.[1];
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (ref) return body ? desk.act(ref, body as Action) : desk.thread(ref);
  if (url.endsWith('/bulk')) return { ok: true, results: await Promise.all((body.steps as Array<{ ref: string; action: Action }>).map((s) => desk.act(s.ref, s.action))) };
  const { cursor } = await desk.changes(null);
  return url === '/api/desk' ? { me: desk.me, sample: desk.sample, people: [], policy: await desk.policy(), rows: await desk.rows(), cursor } : { cursor, rows: [] };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  online = true;
  localStorage.clear();
  history.replaceState(null, '', '/tickets?view=approval');
  vi.stubGlobal('EventSource', class { addEventListener() {} close() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!online) throw new TypeError('Failed to fetch');
    return Response.json(await play(url, init));
  });
  dir = mkdtempSync(join(tmpdir(), 'inbox-'));
  const lines = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join('\n');
  writeFileSync(join(dir, 'tickets.jsonl'), lines(TICKETS.map((id, i) => ({ id, externalId: `100${i}`, subject: id, requester: 'jo', createdAt: `2026-06-01T0${i}:00:00.000Z` }))));
  writeFileSync(join(dir, 'messages.jsonl'), lines(TICKETS.map((id, i) => ({ id: `m${i}`, ticketId: id, author: 'jo', body: 'It stops.', createdAt: `2026-06-01T0${i}:00:00.000Z` }))));
  desk = new Desk(new FileStore(() => localDesk(dir)), { me: { kind: 'person', name: 'You' }, sample: true });
  for (const id of TICKETS) await desk.act(id, { type: 'propose', body: `Answer to ${id}.`, reasons: [], confidence: 0.9 }, { kind: 'agent', name: 'Claude' });
});
afterEach(() => {
  for (const leave of pages.splice(0)) leave();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

/** Time goes on, and the screen shows what there is. */
async function wait(m: InboxModel, ms: number): Promise<void> {
  m.sees();
  await vi.advanceTimersByTimeAsync(ms);
  m.sees();
}

async function openPage(): Promise<InboxModel> {
  const m = new InboxModel(() => {});
  pages.push(m.start());
  await wait(m, 50);
  await wait(m, 1_000);
  return m;
}

const answers = async (): Promise<string[]> => (await Promise.all(TICKETS.map((id) => desk.store.thread(id)))).flatMap((t) => t!.messages.filter((x) => x.from.kind === 'agent').map((x) => x.body));
const click = (detail = 1) => ({ detail, timeStamp: performance.now() });
const press = (key: string, more: KeyboardEventInit = {}) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));

describe('one decision', () => {
  it.each([
    ['a double click', async (m: InboxModel) => { m.approve(click()); await wait(m, 200); m.approve(click(2)); }],
    ['two taps', async (m: InboxModel) => { m.approve(click()); await wait(m, 250); m.approve(click()); }],
    ['a key that is held', async (m: InboxModel) => { press('a'); for (let i = 0; i < 40; i++) { await wait(m, 33); press('a', { repeat: true }); } }],
    ['a key pressed twice', async (m: InboxModel) => { press('a'); await wait(m, 150); press('a'); }],
  ])('of %s sends one answer, the one that was on the screen', async (_, decide) => {
    const m = await openPage();
    const shown = m.cur;
    await decide(m);
    await wait(m, 7_000);
    expect(await answers()).toEqual([`Answer to ${shown}.`]);
  });

  it('counts for the next draft as soon as it can have been seen', async () => {
    const m = await openPage();
    m.approve(click());
    await wait(m, 700);
    m.approve(click());
    await wait(m, 7_000);
    expect(await answers()).toHaveLength(2);
  });
});

describe('an approved answer', () => {
  // The bar said "No mail went out", and above it stood "All done, 1 sent".
  it('is called stored everywhere when the mailbox was disconnected while it was read', async () => {
    desk = new Desk(desk.store, { me: desk.me, sample: false });
    desk.thread = async (ref) => { const t = await desk.store.thread(ref); return t && { ...t, sends: { via: 'email', to: 'jo@shop.test' } }; };
    const m = await openPage();
    const id = m.cur!;
    m.approve(click());
    await wait(m, 7_000);
    expect(m.desk.notice?.text).toContain('No mail went out');
    expect(m.layout().done).toEqual([{ id, what: 'stored' }]);
  });

  it('goes out although the page is left at once', async () => {
    const m = await openPage();
    m.approve(click());
    pages.pop()!();
    await vi.advanceTimersByTimeAsync(7_000);
    expect(await answers()).toHaveLength(1);
  });

  it('goes out once when the connection was gone and the page has been opened again since', async () => {
    const m = await openPage();
    online = false;
    m.approve(click());
    await wait(m, 2_000);
    expect(m.desk.notice?.out?.unheard).toBe(true);
    pages.pop()!();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answers()).toEqual([]);
    online = true;
    const again = await openPage();
    expect(again.desk.notice?.undo).toBe(true);
    await wait(again, 7_000);
    expect(await answers()).toHaveLength(1);
    expect(again.desk.notice?.text).toMatch(/^Sent/);
    await openPage();
    await vi.advanceTimersByTimeAsync(7_000);
    expect(await answers()).toHaveLength(1);
  });

  it('is called sent only when it is', async () => {
    const m = await openPage();
    m.approve(click());
    await wait(m, 4_000);
    expect(m.desk.notice).toMatchObject({ undo: true, text: '' });
    m.undo();
    await wait(m, 7_000);
    expect(await answers()).toEqual([]);
    expect(m.desk.memory.decisions()).toEqual([]);
  });
});

it('gives the focus back to where it was when a menu closes, and not to a text somebody has left', async () => {
  const m = await openPage();
  m.typed(m.cur!, 'reply', 'Half a sentence');
  m.write('reply');
  m.takeFocus();
  m.leaveText();
  expect(m.takeFocus()).toBe('list');
  m.open('new');
  m.close();
  expect(m.takeFocus()).toBe('list');

  // "Canned response" from the list of commands opens the reply and the menu in one go.
  m.write('reply');
  m.open('canned');
  expect(m.takeFocus()).toBeNull();
});
