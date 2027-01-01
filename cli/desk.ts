/** The desk for programs at a terminal: where it is, who is asking, and what both the CLI and the MCP server look up. */

import { homedir } from 'os';
import { Desk, HOUSE_RULES, byUrgency, needsReply, openDesk } from '@/lib/desk';
import type { Actor, Article, DeskEvent, DeskRow, DeskThread } from '@/lib/desk';
import { dataDir } from '@/lib/desk/paths';
import { RemoteDesk, type DeskClient } from '@/lib/desk/remote';
import { ratingWord } from '@/lib/portal/rating-words';

export type { DeskClient };

/** What the shells of agents have in their environment. CLIAAS_AGENT is for all others, and for another name. */
const AGENT_SHELLS: Record<string, string> = { CLAUDECODE: 'Claude Code', CURSOR_AGENT: 'Cursor', GEMINI_CLI: 'Gemini CLI', CODEX_SANDBOX: 'Codex', CODEX_THREAD_ID: 'Codex' };

let client: (() => Actor) | undefined;
/** The MCP server: whatever is done in this process is done by the program at the other end. */
export const everythingIsBy = (who: () => Actor): void => void (client = who);

/**
 * The one place that decides who is asking, for every command and tool. An agent with a shell is an agent here
 * as it is over MCP, and CLIAAS_USER does not change that: it is a person's name and often stands in `.env`.
 * Null: a person who has not said their name.
 */
export function whoAmI(): Actor | null {
  if (client) return client();
  const agent = process.env.CLIAAS_AGENT?.trim() || Object.entries(AGENT_SHELLS).find(([name]) => process.env[name])?.[1];
  if (agent) return { kind: 'agent', name: agent };
  const name = process.env.CLIAAS_USER?.trim();
  return name ? { kind: 'person', name } : null;
}

/** On a server when CLIAAS_API_URL is set, else in Postgres when DATABASE_URL is, else in files. */
export async function openHere(me = whoAmI()): Promise<DeskClient> {
  const url = process.env.CLIAAS_API_URL;
  if (!url) return openDesk(me);
  const key = process.env.CLIAAS_API_KEY;
  if (!key) throw new Error(`CLIAAS_API_URL is ${url}, but CLIAAS_API_KEY is not set. Make a key in the web app.`);
  // A key is software to the server, whoever types.
  return new RemoteDesk(url, key, { ...me, kind: 'agent', name: me?.name ?? 'CLI' });
}

export const tilde = (path: string): string => (path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path);

/** Where the desk is, for people and agents who would otherwise work at the wrong one. */
export async function placeOf(desk: DeskClient): Promise<string> {
  if (process.env.CLIAAS_API_URL) return process.env.CLIAAS_API_URL;
  const workspaceId = desk instanceof Desk ? desk.options.workspaceId : undefined;
  if (!workspaceId) return tilde(dataDir());
  const [{ getDb }, { workspaces }, { eq }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  const [found] = (await getDb()?.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId))) ?? [];
  const { host, pathname } = new URL(process.env.DATABASE_URL!);
  return `workspace ${found?.name}, Postgres ${host}${pathname}`;
}

export class Unknown extends Error {}

/** "me", "nobody", or a name or the start of one. */
export async function personCalled(desk: DeskClient, text: string): Promise<Actor | null> {
  const wanted = text.trim().toLowerCase();
  if (wanted === 'me') return desk.me.kind === 'agent' ? { kind: 'agent', name: desk.me.name } : desk.me;
  if (!wanted || wanted === 'nobody' || wanted === 'none') return null;
  const people = await desk.people();
  const exact = people.filter((p) => p.name.toLowerCase() === wanted);
  const close = exact.length ? exact : people.filter((p) => p.name.toLowerCase().split(' ').some((part) => part.startsWith(wanted)));
  if (close.length === 1) return close[0];
  const names = (close.length ? close : people).map((p) => p.name).join(', ');
  throw new Unknown(close.length ? `"${text}" could be: ${names}.` : `Nobody here is called "${text}". There are: ${names}. Or "nobody".`);
}

export async function threadOf(desk: DeskClient, ref: string): Promise<DeskThread> {
  const thread = await desk.thread(ref);
  if (!thread) throw new Unknown(`There is no ticket ${ref}.`);
  return thread;
}

/** Waits for an answer that nobody is writing, has written, or was asked to take over. */
export const isFree = (t: DeskRow): boolean => needsReply(t) && !t.proposal && !t.handoff && !t.claim;

/** Another agent's own ticket is left to it; a person's may be prepared for them. */
const forMe = (t: DeskRow, me: Actor): boolean => !(t.assignee?.kind === 'agent' && t.assignee.name !== me.name);

/** Takes the ticket that should be answered first. Two that ask at the same time never get the same one. */
export async function takeNext(desk: DeskClient, options: { tag?: string; except?: Set<string> } = {}): Promise<DeskThread | null> {
  const tag = options.tag?.toLowerCase();
  const fits = (t: DeskRow) => forMe(t, desk.me) && !options.except?.has(t.id) && (!tag || t.tags.some((x) => x.toLowerCase() === tag));
  for (const row of (await desk.rows()).filter((t) => isFree(t) && fits(t)).sort(byUrgency)) {
    const taken = await desk.act(row.id, { type: 'claim' });
    if (!taken.ok) continue;
    // Between looking and taking somebody may have finished it.
    if (isFree({ ...taken.ticket, claim: null })) return threadOf(desk, row.id);
    await desk.act(row.id, { type: 'release' });
  }
  return null;
}

export interface Overview {
  toAnswer: DeskRow[];
  free: DeskRow[];
  drafts: DeskRow[];
  handedOver: DeskRow[];
  inHand: DeskRow[];
  pending: number;
  onHold: number;
  solved: number;
  all: number;
}

export function overviewOf(rows: DeskRow[]): Overview {
  const live = rows.filter((t) => t.status !== 'closed').sort(byUrgency);
  const drafts = live.filter((t) => t.proposal);
  const handedOver = live.filter((t) => t.handoff && !t.proposal);
  return {
    drafts, handedOver,
    toAnswer: live.filter((t) => needsReply(t) && !t.proposal && !t.handoff),
    free: live.filter(isFree),
    inHand: live.filter((t) => t.claim),
    pending: live.filter((t) => t.status === 'pending' && !t.proposal && !t.handoff).length,
    onHold: live.filter((t) => t.status === 'on_hold' && !t.proposal && !t.handoff).length,
    solved: rows.filter((t) => t.status === 'solved' || t.status === 'closed').length,
    all: rows.length,
  };
}

// ---- articles ----

/** Words that say nothing about the subject. A small knowledge base cannot tell by counting. */
const EMPTY = new Set(`the and you your our are was were for with that this have has had can could would will not but from they them their there then than when what which who
  how why all any get got just now out one two too into its it's his her she him did does don't been being also only some more most very much about after before again
  please thanks thank hello dear regards best kind like want need know see say said tell let make made still yet here where should may might must every each own use
  der die das und ist nicht ich sie wir ein eine mit auf für von les des une est pas que qui vous nous pour dans avec los las una por para con`.split(/\s+/));

const wordsOf = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !EMPTY.has(w)).map((w) => (w.length > 5 ? w.replace(/(ings?|ed|es|s|en|er|e|n)$/, '') : w.replace(/s$/, '')));

export const isRule = (a: Article): boolean => a.category === HOUSE_RULES;

/** What an article is called in a conversation. The ids of the stores cost a model tokens and a person patience. */
export const shortId = (id: string): string => id.replace(/^cliaas-kb-/, '').replace(/^([0-9a-f]{8})-[0-9a-f-]{27}$/, '$1');

/** By its id, short or whole, also in the brackets we print it in. */
export function articleCalled(articles: Article[], ref: string): Article | undefined {
  const id = ref.trim().replace(/^\[|\]$/g, '');
  const short = articles.filter((a) => shortId(a.id) === id);
  return articles.find((a) => a.id === id) ?? (short.length === 1 ? short[0] : undefined);
}

type Query = Array<[text: string, weight: number]>;

/** Items that share the most telling words with the query, best first (BM25; the title counts four times). */
function rank<T>(items: T[], title: (item: T) => string, body: (item: T) => string, query: Query): Array<{ item: T; score: number }> {
  const docs = items.map((item) => {
    const count = new Map<string, number>();
    for (const w of wordsOf(body(item))) count.set(w, (count.get(w) ?? 0) + 1);
    for (const w of wordsOf(title(item))) count.set(w, (count.get(w) ?? 0) + 4);
    return { item, count, length: [...count.values()].reduce((sum, n) => sum + n, 0) };
  });
  const average = docs.reduce((sum, d) => sum + d.length, 0) / (docs.length || 1);
  const asked = new Map<string, number>();
  for (const [text, weight] of query) for (const w of new Set(wordsOf(text))) asked.set(w, (asked.get(w) ?? 0) + weight);
  const terms = [...asked].map(([w, weight]) => {
    const known = docs.reduce((n, d) => n + (d.count.has(w) ? 1 : 0), 0);
    return { w, weight: weight * Math.log(1 + (docs.length - known + 0.5) / (known + 0.5)) };
  });
  return docs
    .map(({ item, count, length }) => ({
      item,
      score: terms.reduce((sum, { w, weight }) => {
        const n = count.get(w);
        return n ? sum + (weight * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * length) / average)) : sum;
      }, 0),
    }))
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score);
}

const scored = (articles: Article[], query: Query) =>
  rank(articles.filter((a) => !isRule(a)), (a) => `${a.title} ${a.category}`, (a) => a.body, query);

export const rankArticles = (articles: Article[], query: Query): Article[] => scored(articles, query).map((d) => d.item);

/**
 * Articles for a ticket: `fits` to read at once, `others` by title. Measured at the answered tickets of the sample
 * company: with two thirds of the best score every article that was needed and ranked among the first three is still
 * in `fits`, in half the text. Where the fifth is nearly as good as the first, the words say nothing, and none fits.
 */
export function articlesFor(thread: DeskThread, articles: Article[]): { fits: Article[]; others: Article[] } {
  const said = thread.messages.filter((m) => m.from.kind === 'customer' && m.kind === 'reply').map((m) => m.body);
  const found = scored(articles, [[thread.ticket.subject, 2], [said[said.length - 1] ?? '', 1], [said.slice(0, -1).join('\n'), 0.5]]);
  const [best, fifth] = [found[0]?.score ?? 0, found[4]?.score ?? 0];
  const fits = best < fifth * 1.25 ? [] : found.slice(0, 3).filter((d) => d.score * 3 >= best * 2);
  return { fits: fits.map((d) => d.item), others: found.slice(fits.length, fits.length + 5).map((d) => d.item) };
}

/** What else customers wrote within an hour of this ticket: that is how an outage shows. */
export function sameHour(ticket: DeskRow, rows: DeskRow[]): DeskRow[] {
  const at = Date.parse(ticket.lastAt);
  return rows.filter((t) => t.id !== ticket.id && needsReply(t) && Math.abs(Date.parse(t.lastAt) - at) < 3_600_000)
    .sort((a, b) => Math.abs(Date.parse(a.lastAt) - at) - Math.abs(Date.parse(b.lastAt) - at)).slice(0, 5);
}

// ---- time and news ----

export function since(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 60 * 36) return `${Math.round(minutes / 60)} h`;
  const days = Math.round(minutes / 1440);
  return days < 21 ? `${days} days` : days < 90 ? `${Math.round(days / 7)} weeks` : days < 700 ? `${Math.round(days / 30)} months` : `${Math.round(days / 365)} years`;
}

export const ago = (iso: string): string => (since(iso) === 'now' ? 'just now' : `${since(iso)} ago`);

/** One line of history in words, without who and when. Null: not worth a line. */
export function eventText(e: DeskEvent): string | null {
  const why = e.why ? `: ${e.why}` : '';
  switch (e.type) {
    case 'created': return 'opened this ticket';
    case 'reply': return 'replied';
    case 'note': return 'wrote a note';
    case 'status': return `set it to ${statusWord(e.to!)}${why}`;
    case 'priority': return `set priority ${e.to}${why}`;
    case 'assign': return e.to ? `assigned it to ${e.to}${why}` : `took it from ${e.from ?? 'its owner'}${why}`;
    case 'tags': return `${[e.to && `tagged ${e.to}`, e.from && `removed tag ${e.from}`].filter(Boolean).join(', ')}${why}`;
    case 'propose': return 'wrote a draft';
    case 'approve': return e.to === 'edited' ? 'changed the draft and approved it' : 'approved the draft';
    case 'reject': return `rejected the draft${why}`;
    case 'claim': return 'took it in hand';
    case 'release': return 'gave it back';
    case 'handoff': return `handed it over to a person${why}`;
    case 'undo': return 'took the handover back';
    case 'delivery_failed': return `could not deliver${why}`;
    case 'resent': return e.from === 'here' ? 'sent it by mail' : 'sent it again';
    case 'rated': return `found our answer "${ratingWord(e.to)}"${why}`;
    case 'hold': return 'decided on an answer. It goes out in a few seconds and can still be taken back';
    case 'withdraw': return 'took the answer back before it went out';
    case 'held_back': return `kept an answer back${why}`;
    case 'merge': return `merged ${e.to} into it`;
    default: return null;
  }
}

/** The result of a change, for whoever made it. */
export function changeText(e: DeskEvent): string {
  switch (e.type) {
    case 'status': return `status ${statusWord(e.to!)}`;
    case 'priority': return `priority ${e.to}`;
    case 'assign': return e.to ? `belongs to ${e.to}` : 'belongs to nobody';
    case 'tags': return [e.to && `tagged ${e.to}`, e.from && `no longer tagged ${e.from}`].filter(Boolean).join(', ');
    default: return eventText(e) ?? e.type;
  }
}

export const statusWord = (status: string): string => status.replace('_', ' ');

export interface News {
  ticket: DeskRow;
  event: DeskEvent;
}

/** Follows the desk: each call gives what happened since the one before. */
export class Newsreader {
  private cursor: string | null = null;
  private since = '';
  private told = new Set<string>();

  constructor(private readonly desk: DeskClient) {}

  async start(): Promise<void> {
    this.since = new Date().toISOString();
    this.cursor = (await this.desk.changes(null)).cursor;
  }

  /** `reload`: the list changed as a whole (an import ran), single events are not told. */
  async next(): Promise<{ news: News[]; reload: boolean }> {
    const { cursor, rows, reset } = await this.desk.changes(this.cursor);
    this.cursor = cursor;
    if (reset) return { news: [], reload: true };
    const threads = await Promise.all(rows.slice(0, 50).map((r) => this.desk.thread(r.id)));
    const news = threads.flatMap((t) => (t ? t.events.filter((e) => e.at >= this.since && !this.told.has(e.id)).map((event) => ({ ticket: t.ticket, event })) : []))
      .sort((a, b) => (a.event.at < b.event.at ? -1 : 1));
    for (const { event } of news) this.told.add(event.id);
    return { news, reload: false };
  }
}
