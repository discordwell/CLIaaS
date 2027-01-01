/**
 * A real model for the tickets that visitors of the sample desk write themselves.
 * Off unless the owner pays for it: CLIAAS_TRY_MODEL=1 next to the usual model key.
 * Strangers write here, so it is asked only so often, with little text, and all it
 * can do is leave a draft or hand over.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { Model } from '../ai/agent';
import { nearestArticles } from './draft-articles';
import type { Answer } from './draft';
import { dataDir } from './paths';
import type { Article, DeskThread } from './types';

const PER_VISITOR = 5;
const PER_DAY = 200;
/** The visitor sits and waits. */
const PATIENCE_MS = 20_000;
const MOST_TOKENS = 1_200;
const ARTICLES = 6;
const MESSAGES = 6;
const LETTERS = { message: 3_000, article: 6_000, subject: 200 };

interface Spent {
  day: string;
  all: number;
  visitors: Record<string, number>;
}

const limit = (name: string, otherwise: number): number => {
  const set = Number(process.env[name]);
  return process.env[name]?.trim() && Number.isFinite(set) && set >= 0 ? set : otherwise;
};

/** Kept in a file: a restart must not open the purse again. */
const book = (): string => join(dataDir(), 'sample', 'model.json');
const today = (): string => new Date().toISOString().slice(0, 10);

function spent(): Spent {
  const fresh: Spent = { day: today(), all: 0, visitors: {} };
  if (!existsSync(book())) return fresh;
  try {
    const known = JSON.parse(readFileSync(book(), 'utf-8')) as Spent;
    return known.day === fresh.day ? known : fresh;
  } catch {
    // Unreadable is not the same as unused.
    return { ...fresh, all: Infinity };
  }
}

const allows = (s: Spent, visitor: string): boolean =>
  s.all < limit('CLIAAS_TRY_MODEL_PER_DAY', PER_DAY) && (s.visitors[visitor] ?? 0) < limit('CLIAAS_TRY_MODEL_PER_VISITOR', PER_VISITOR);

async function paidFor(): Promise<Model | null> {
  if (process.env.CLIAAS_TRY_MODEL !== '1') return null;
  return (await import('../ai/agent')).connectedModel();
}

/** Who answers a visitor's own tickets. `spent`: a model would, but not any more today. */
export async function whoAnswers(visitor: string): Promise<{ model: string | null; spent: boolean }> {
  const model = await paidFor();
  const open = !!model && allows(spent(), visitor);
  return { model: open ? model.name : null, spent: !!model && !open };
}

/** Takes one of the visitor's answers for today, before the model is asked: also a failed question costs. */
export async function takeModel(visitor: string): Promise<Model | null> {
  const model = await paidFor();
  if (!model) return null;
  const now = spent();
  if (!allows(now, visitor)) return null;
  now.all += 1;
  now.visitors[visitor] = (now.visitors[visitor] ?? 0) + 1;
  mkdirSync(dirname(book()), { recursive: true });
  writeFileSync(`${book()}.new`, JSON.stringify(now));
  renameSync(`${book()}.new`, book());
  return { ...model, patience: PATIENCE_MS, mostTokens: MOST_TOKENS };
}

/** Whatever the ticket talks the model into: no status, no tags, nobody assigned. */
export async function askForVisitor(model: Model, thread: DeskThread, articles: Article[]): Promise<Answer> {
  const { askModel } = await import('../ai/agent');
  const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)} [...]` : text);
  const less: DeskThread = {
    ...thread,
    ticket: { ...thread.ticket, subject: cut(thread.ticket.subject, LETTERS.subject) },
    messages: thread.messages.slice(-MESSAGES).map((m) => ({ ...m, body: cut(m.body, LETTERS.message) })),
  };
  const near = nearestArticles(less, articles, ARTICLES).map((a) => ({ ...a, body: cut(a.body, LETTERS.article) }));
  const answer = await askModel(model, less, near);
  if (answer.kind === 'done') return { kind: 'handoff', why: answer.why };
  if (answer.kind === 'handoff') return { kind: 'handoff', why: cut(answer.why, 1_000), urgency: answer.urgency };
  const { edits: _, ...said } = answer;
  return { ...said, wait: true };
}
