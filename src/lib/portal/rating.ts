/** How a customer rated an answer. Who rates twice changes their rating. */

import { loadCSATRatings } from '@/lib/data';
import { RATINGS_FILE } from '@/lib/data-provider/jsonl-provider';
import type { Desk } from '@/lib/desk/desk';
import { readJsonlFile, writeJsonlFile } from '@/lib/jsonl-store';
import { tryDb } from '@/lib/store-helpers';

interface Rating { ticketId: string; rating: number; comment: string | null }

/** Kept for the reports, and written into the history of the ticket, where the team sees it at once. */
export async function rate(desk: Desk, given: Rating): Promise<Rating> {
  const before = await ratingOf(given.ticketId);
  // The same word once more takes no comment away.
  const now = { ...given, comment: given.comment ?? (before?.rating === given.rating ? before.comment : null) };
  if (before && before.rating === now.rating && before.comment === now.comment) return now;
  await keep(now);
  await desk.rated(now.ticketId, now.rating, now.comment ?? undefined);
  return now;
}

async function keep({ ticketId, rating, comment }: Rating): Promise<void> {
  const conn = await tryDb();
  const createdAt = new Date();
  if (!conn) {
    const others = readJsonlFile<Rating & { createdAt: string }>(RATINGS_FILE).filter((r) => r.ticketId !== ticketId);
    return writeJsonlFile(RATINGS_FILE, [...others, { ticketId, rating, comment, createdAt: createdAt.toISOString() }]);
  }
  const { eq } = await import('drizzle-orm');
  const { csatRatings } = conn.schema;
  const changed = await conn.db.update(csatRatings).set({ rating, comment, createdAt }).where(eq(csatRatings.ticketId, ticketId)).returning({ id: csatRatings.id });
  if (!changed.length) await conn.db.insert(csatRatings).values({ ticketId, rating, comment } as typeof csatRatings.$inferInsert);
}

export async function ratingOf(ticketId: string): Promise<Rating | null> {
  const found = (await loadCSATRatings()).findLast((r) => r.ticketId === ticketId);
  return found ? { ticketId, rating: found.rating, comment: found.comment ?? null } : null;
}
