/** How a customer rated an answer. Who rates twice changes their rating. */

import { loadCSATRatings } from '@/lib/data';
import { RATINGS_FILE } from '@/lib/data-provider/jsonl-provider';
import { readJsonlFile, writeJsonlFile } from '@/lib/jsonl-store';
import { tryDb } from '@/lib/store-helpers';

interface Rating { ticketId: string; rating: number; comment: string | null }

export async function rate({ ticketId, rating, comment }: Rating): Promise<void> {
  const conn = await tryDb();
  if (!conn) {
    const others = readJsonlFile<Rating & { createdAt: string }>(RATINGS_FILE).filter((r) => r.ticketId !== ticketId);
    return writeJsonlFile(RATINGS_FILE, [...others, { ticketId, rating, comment, createdAt: new Date().toISOString() }]);
  }
  const { eq } = await import('drizzle-orm');
  const { csatRatings } = conn.schema;
  const changed = await conn.db.update(csatRatings).set({ rating, comment }).where(eq(csatRatings.ticketId, ticketId)).returning({ id: csatRatings.id });
  if (!changed.length) await conn.db.insert(csatRatings).values({ ticketId, rating, comment } as typeof csatRatings.$inferInsert);
}

export const ratingOf = async (ticketId: string): Promise<number | null> => (await loadCSATRatings()).findLast((r) => r.ticketId === ticketId)?.rating ?? null;
