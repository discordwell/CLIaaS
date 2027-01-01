/**
 * An agent looks at a ticket: it takes it in hand, thinks, and leaves a draft or
 * hands over. Behind it stands a connected model, the recorded answers of the
 * sample desk, or the articles alone (draft-articles.ts).
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { answerFromArticles, nearestArticles, onlyThanks } from './draft-articles';
import type { Desk } from './desk';
import { byUrgency, needsReply } from './due';
import { sampleFolder } from './sample';
import { PRIORITIES, type Action, type ActResult, type Actor, type Article, type DeskRow, type DeskThread, type Edits, type Priority, type Source } from './types';

/** `urgency`: what in the mail asks to be answered before others. An agent only raises a priority. */
export type Answer = { urgency?: { priority: Priority; why: string } } & (
  | { kind: 'propose'; body: string; reasons: string[]; sources: Source[]; doubt?: string; confidence: number; edits?: Edits; /** Never without a person. */ wait?: boolean }
  | { kind: 'handoff'; why: string }
  /** Nothing is left to answer. */
  | { kind: 'done'; why: string }
);

interface Drafter {
  actor: Actor;
  answer(thread: DeskThread, articles: Article[]): Promise<Answer>;
}

export interface DraftOptions {
  /** Nobody asked about this very ticket: topics left to people stay with them, and the policy says whether a reply goes out at once. */
  onItsOwn?: boolean;
  /** Whatever the policy says, a person looks first. */
  wait?: boolean;
}

/** The agent without a model. Its name must not sound like one. */
const ARTICLE_AGENT: Actor = { kind: 'agent', name: 'Article agent' };
const CLAIM_MINUTES = 3;
/** The screens look for news once a second: a claim that is shorter was never seen. */
const SEEN_MS = 1_800;
const ARTICLES_TO_READ = 12;

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// ---- who answers ----

type Recording = { ticketId: string; ms: number } & Exclude<Answer, { kind: 'done' }>;

let recordings: Map<string, { answer: Recording; after: string }> | undefined;

/** What Claude answered to the sample tickets, once. It counts only for the conversation it was given for. */
function recorded(thread: DeskThread): Drafter | null {
  if (!recordings) {
    const read = <T>(file: string): T[] => readFileSync(join(sampleFolder(), file), 'utf-8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as T);
    const last = new Map(read<{ id: string; ticketId: string; type: string }>('messages.jsonl').filter((m) => m.type === 'reply').map((m) => [m.ticketId, m.id]));
    recordings = new Map(read<Recording>('recorded.jsonl').map((r) => [r.ticketId, { answer: r, after: last.get(r.ticketId) ?? '' }]));
  }
  const found = recordings.get(thread.ticket.id);
  if (!found || lastVisible(thread)?.id !== found.after || thread.proposals.some((p) => p.state === 'rejected')) return null;
  const { ms, ticketId: _, ...answer } = found.answer;
  return { actor: { kind: 'agent', name: 'Claude' }, answer: async () => { await sleep(ms); return answer; } };
}

const fromArticles: Drafter = { actor: ARTICLE_AGENT, answer: async (thread, articles) => answerFromArticles(thread, articles) };

async function fromModel(desk: Desk, thread: DeskThread, onItsOwn: boolean): Promise<Drafter | null> {
  const [{ connectedModel, askModel }, { getAgentConfig }, { takeQuestion }] = await Promise.all([import('../ai/agent'), import('../ai/store'), import('../ai/per-day')]);
  const config = await getAgentConfig(workspaceOf(desk));
  const model = connectedModel(config);
  // With today's questions used up the articles answer, as without a model.
  if (!model || !takeQuestion()) return null;
  return {
    actor: { kind: 'agent', name: model.name },
    async answer(_, articles) {
      const topics = [...thread.ticket.tags, ...thread.ticket.subject.split(/\s+/)].map((t) => t.toLowerCase());
      const left = onItsOwn && config.excludedTopics.find((topic) => topics.some((t) => t.includes(topic.toLowerCase())));
      if (left) return { kind: 'handoff', why: `Tickets about ${left} are left to people here.` };

      const { shouldAllowAIRequest, recordAISuccess, recordAIFailure } = await import('../ai/admin-controls');
      if (!shouldAllowAIRequest()) throw new Error(`${model.name} failed several times in a row. It is asked again in a minute.`);
      const { matchProcedures, formatProcedurePrompt } = await import('../ai/procedure-engine');
      const procedures = formatProcedurePrompt(await matchProcedures(workspaceOf(desk), topics));
      let answer: Answer;
      try {
        answer = await askModel(model, thread, config.kbContext ? nearestArticles(thread, articles, ARTICLES_TO_READ) : [], procedures);
        recordAISuccess();
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err);
        recordAIFailure(why);
        throw new Error(`${model.name} gave no answer: ${why}`);
      }
      if (answer.kind !== 'propose') return answer;
      if (config.requireKbCitation && !answer.sources.some((s) => s.quote)) return { kind: 'handoff', why: 'I have an answer, but no article that supports it. Here only answers with a source may go out.' };
      const { detectPII } = await import('../ai/pii-detector');
      if (config.piiDetection && detectPII(answer.body).hasPII) {
        return { ...answer, wait: true, doubt: ['whether the card, phone or key number in it may go out.', answer.doubt].filter(Boolean).join(' ') };
      }
      return answer;
    },
  };
}

/** A paid model for what a visitor of the sample desk wrote, where the owner wants that (sample-model.ts). The articles answer when it does not. */
async function forVisitor(desk: Desk): Promise<Drafter | null> {
  const { takeModel, askForVisitor } = await import('./sample-model');
  const model = await takeModel(desk.options.visitor ?? '');
  if (!model) return null;
  return {
    actor: { kind: 'agent', name: model.name },
    answer: async (thread, articles) => {
      try {
        return await askForVisitor(model, thread, articles);
      } catch (err) {
        console.error('[try]', err instanceof Error ? err.message : err);
        throw new NoModel();
      }
    },
  };
}

/** It took too long or failed: the article agent takes over. */
class NoModel extends Error {}

const workspaceOf = (desk: Desk): string => desk.options.workspaceId ?? 'demo-workspace';

const lastVisible = (thread: DeskThread) => thread.messages.findLast((m) => m.kind === 'reply');

// ---- what it does ----

/** Tickets no agent has looked at yet, in the order in which they should be answered. */
export const untouched = (rows: DeskRow[]): DeskRow[] =>
  rows.filter((t) => needsReply(t) && !t.proposal && !t.handoff && !t.claim).sort(byUrgency);

/** An agent answers this ticket, or works on the next one that waits. */
export async function draft(desk: Desk, ref?: string, options: DraftOptions = { onItsOwn: !ref }): Promise<ActResult> {
  if (ref) return answerOne(desk, ref, options);
  for (const { id } of untouched(await desk.rows()).slice(0, 5)) {
    const done = await answerOne(desk, id, options);
    // Somebody else took it in the same moment: there are others.
    if (done.ok || done.code !== 'conflict') return done;
  }
  return { ok: false, code: 'not_found', error: 'No ticket waits for an answer.' };
}

async function answerOne(desk: Desk, ref: string, options: DraftOptions, instead?: Drafter): Promise<ActResult> {
  const { onItsOwn = false, wait = false } = options;
  let thread = await desk.thread(ref);
  if (!thread) return { ok: false, code: 'not_found', error: `There is no ticket ${ref}.` };
  if (lastVisible(thread)?.from.kind !== 'customer') return { ok: false, code: 'invalid', error: 'We wrote last. There is nothing to answer.' };
  const { id } = thread.ticket;

  const drafter = instead ?? (desk.sample ? recorded(thread) ?? (await forVisitor(desk)) : await fromModel(desk, thread, onItsOwn)) ?? fromArticles;
  const act = (action: Action) => desk.act(id, action, drafter.actor);
  const claimed = await act({ type: 'claim', minutes: CLAIM_MINUTES, alone: true });
  if (!claimed.ok) return claimed;
  try {
    // A second look when the customer writes while the agent thinks.
    for (let look = 1; ; look++) {
      const began = Date.now();
      const answer: Answer = onlyThanks(thread) ? { kind: 'done', why: 'The customer only says thanks.' } : await drafter.answer(thread, await desk.articles());
      if (desk.sample) await sleep(Math.max(0, SEEN_MS - (Date.now() - began)));
      const { urgency } = answer;
      if (urgency && PRIORITIES.indexOf(urgency.priority) < PRIORITIES.indexOf(thread.ticket.priority)) await act({ type: 'set', ...urgency });
      if (answer.kind === 'handoff') return await act({ type: 'handoff', why: answer.why });
      if (answer.kind === 'done') {
        await act({ type: 'release' });
        return await act({ type: 'set', status: 'solved', why: answer.why });
      }
      const { kind: _, wait: mustWait, urgency: __, ...said } = answer;
      const done = await act({ type: onItsOwn && !wait && !mustWait ? 'reply' : 'propose', ...said, seen: lastVisible(thread)?.id });
      if (done.ok || done.code !== 'conflict' || look > 1) {
        if (!done.ok) await act({ type: 'release' });
        return done;
      }
      thread = (await desk.thread(id)) ?? thread;
    }
  } catch (err) {
    await act({ type: 'release' });
    if (err instanceof NoModel) return answerOne(desk, ref, options, fromArticles);
    return { ok: false, code: 'invalid', error: err instanceof Error ? err.message : String(err) };
  }
}

/** Tickets that came in all at once: an agent drafts for the most urgent ones and sends nothing by itself. */
export async function draftWaiting(desk: Desk, most: number): Promise<void> {
  const { getAgentConfig } = await import('../ai/store');
  if (!(await getAgentConfig(workspaceOf(desk))).enabled) return;
  for (let i = 0; i < most; i++) if (!(await draft(desk, undefined, { onItsOwn: true, wait: true })).ok) return;
}

/** How many replies went out by themselves this hour, by workspace. */
const sentThisHour = new Map<string, { hour: number; count: number }>();

/** A customer wrote: an agent answers, if the workspace has switched it on. */
export async function draftForNews(ticketId: string, workspaceId?: string): Promise<ActResult | null> {
  const [{ getAgentConfig }, { getChannelPolicy }, { openWorkspace }] = await Promise.all([import('../ai/store'), import('../ai/admin-controls'), import('./open')]);
  const workspace = workspaceId ?? 'demo-workspace';
  const config = await getAgentConfig(workspace);
  if (!config.enabled) return null;
  const desk = await openWorkspace(workspaceId);
  const ticket = (await desk.thread(ticketId))?.ticket;
  if (!ticket) return null;
  const channel = getChannelPolicy(ticket.channel);
  if (channel && !channel.enabled) return null;

  const hour = Math.floor(Date.now() / 3_600_000);
  const sent = sentThisHour.get(workspace);
  const count = sent?.hour === hour ? sent.count : 0;
  const wait = count >= config.maxAutoResolvesPerHour || (!!channel && channel.mode !== 'auto');
  const done = await draft(desk, ticketId, { onItsOwn: true, wait });
  if (done.ok && done.did === 'reply') sentThisHour.set(workspace, { hour, count: count + 1 });
  return done;
}
