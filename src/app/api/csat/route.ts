import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { loadCSATRatings, loadTickets } from '@/lib/data';
import { csatSubmitted } from '@/lib/events';
import { readJsonlFile, writeJsonlFile } from '@/lib/jsonl-store';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { requirePerm } from '@/lib/rbac';
import { RATINGS_FILE } from '@/lib/data-provider/jsonl-provider';

export const dynamic = 'force-dynamic';

interface Rating { ticketId: string; rating: number; comment: string | null; createdAt: string }

/** False when there is no such ticket. Who rates twice changes their rating. */
async function store({ ticketId, rating, comment, createdAt }: Rating): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    if (!(await loadTickets()).some((t) => t.id === ticketId)) return false;
    writeJsonlFile(RATINGS_FILE, [...readJsonlFile<Rating>(RATINGS_FILE).filter((r) => r.ticketId !== ticketId), { ticketId, rating, comment, createdAt }]);
    return true;
  }
  const [{ db }, { csatRatings, tickets }, { eq }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  if (!/^[0-9a-f-]{36}$/i.test(ticketId) || !(await db.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, ticketId)).limit(1)).length) return false;
  const changed = await db.update(csatRatings).set({ rating, comment }).where(eq(csatRatings.ticketId, ticketId)).returning({ id: csatRatings.id });
  if (!changed.length) await db.insert(csatRatings).values({ ticketId, rating, comment });
  return true;
}

/** The customer says how we did. */
export async function POST(request: NextRequest) {
  try {
    const parsed = await parseJsonBody<{ ticketId?: string; rating?: number; comment?: string }>(request);
    if ('error' in parsed) return parsed.error;
    const { ticketId, rating, comment } = parsed.data;
    if (!ticketId) return NextResponse.json({ error: 'ticketId is required' }, { status: 400 });
    if (!rating || rating < 1 || rating > 5 || !Number.isInteger(rating)) {
      return NextResponse.json({ error: 'rating must be an integer between 1 and 5' }, { status: 400 });
    }
    if (!(await store({ ticketId, rating, comment: comment?.slice(0, 5_000) ?? null, createdAt: new Date().toISOString() }))) {
      return NextResponse.json({ error: 'There is no such ticket.' }, { status: 404 });
    }
    csatSubmitted({ ticketId, rating, comment: comment ?? null });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to submit rating') }, { status: 500 });
  }
}

/** The ratings of the desk of whoever asks. */
export async function GET(request: NextRequest) {
  const auth = await requirePerm(request, 'analytics:view');
  if ('error' in auth) return auth.error;
  try {
    const ratings = (await loadCSATRatings()).map((r) => r.rating);
    const distribution = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, ratings.filter((r) => r === n).length]));
    const share = (part: number) => (ratings.length ? Math.round((part / ratings.length) * 100) / 100 : 0);
    return NextResponse.json({
      totalResponses: ratings.length, averageRating: share(ratings.reduce((sum, r) => sum + r, 0)), distribution,
      satisfactionPercent: share((distribution[4] + distribution[5]) * 100),
    });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load stats') }, { status: 500 });
  }
}
