/**
 * How often a paid model may be asked in a day, for all workspaces of this installation together: CLIAAS_MODEL_PER_DAY.
 * Where strangers can sign up, each of their tickets is paid by whoever owns the keys. Not set: as often as anybody likes.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { dataDir } from '../desk/paths';

/** Kept in a file: a restart must not open the purse again. */
const book = (): string => join(dataDir(), 'model-per-day.json');

function most(): number {
  const set = Number(process.env.CLIAAS_MODEL_PER_DAY);
  return process.env.CLIAAS_MODEL_PER_DAY?.trim() && Number.isFinite(set) && set >= 0 ? set : Infinity;
}

function askedToday(day: string): number {
  if (!existsSync(book())) return 0;
  try {
    const known = JSON.parse(readFileSync(book(), 'utf-8')) as { day: string; asked: number };
    return known.day === day ? known.asked : 0;
  } catch {
    // Unreadable is not the same as unused.
    return Infinity;
  }
}

/** Takes one question out of today's, before the model is asked: a failed one costs too. False: there are none left. */
export function takeQuestion(): boolean {
  if (most() === Infinity) return true;
  const day = new Date().toISOString().slice(0, 10);
  const asked = askedToday(day);
  if (asked >= most()) return false;
  mkdirSync(dirname(book()), { recursive: true });
  writeFileSync(`${book()}.new`, JSON.stringify({ day, asked: asked + 1 }));
  renameSync(`${book()}.new`, book());
  return true;
}

/** The keys for one question to a model. Without a key, or with today's questions used up, there are none. */
export function keysForOne(): { anthropicKey?: string; openaiKey?: string } {
  const { ANTHROPIC_API_KEY: anthropicKey, OPENAI_API_KEY: openaiKey } = process.env;
  return (anthropicKey || openaiKey) && takeQuestion() ? { anthropicKey, openaiKey } : {};
}
