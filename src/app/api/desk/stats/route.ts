import { NextResponse, type NextRequest } from 'next/server';
import { loadCSATRatings } from '@/lib/data';
import { bad, withDesk } from '@/lib/desk/http';
import type { Stats } from '@/lib/desk/stats';
import { isUnhappy } from '@/lib/portal/rating-words';

/** What the reports show: the desk's numbers, and how customers rated the answers. */
export interface DeskNumbers extends Stats {
  ratings: {
    count: number;
    average: number | null;
    /** Every bad one, and those with words. Newest first. */
    said: Array<{ number: string; subject: string; who: string; rating: number; comment: string | null; at: string }>;
  };
}

const SAID = 30;

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const days = Number(request.nextUrl.searchParams.get('days') ?? 7);
  if (![1, 7, 30, 90].includes(days)) return bad('Days is 1, 7, 30 or 90.');
  let timeZone = request.nextUrl.searchParams.get('tz') || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch { timeZone = 'UTC'; }
  return withDesk(request, 'analytics:view', async (desk) => {
    const [stats, all, rows] = await Promise.all([desk.stats(days, timeZone), loadCSATRatings(), desk.rows()]);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const ratings = all.filter((r) => r.createdAt >= since);
    const ticket = new Map(rows.map((t) => [t.id, t]));
    const said = ratings.filter((r) => r.comment || isUnhappy(r.rating)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, SAID).flatMap((r) => {
      const t = ticket.get(r.ticketId);
      return t ? [{ number: t.number, subject: t.subject, who: t.requester.name, rating: r.rating, comment: r.comment ?? null, at: r.createdAt }] : [];
    });
    return NextResponse.json({ ...stats, ratings: { count: ratings.length, average: ratings.length ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length : null, said } } satisfies DeskNumbers);
  });
}
