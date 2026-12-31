import { NextResponse, type NextRequest } from 'next/server';
import { loadCSATRatings } from '@/lib/data';
import { bad, withDesk } from '@/lib/desk/http';
import type { Stats } from '@/lib/desk/stats';

/** What the reports show: the desk's numbers, and how customers rated the answers. */
export interface DeskNumbers extends Stats { ratings: { count: number; average: number | null } }

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const days = Number(request.nextUrl.searchParams.get('days') ?? 7);
  if (![1, 7, 30, 90].includes(days)) return bad('Days is 1, 7, 30 or 90.');
  let timeZone = request.nextUrl.searchParams.get('tz') || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch { timeZone = 'UTC'; }
  return withDesk(request, 'analytics:view', async (desk) => {
    const [stats, all] = await Promise.all([desk.stats(days, timeZone), loadCSATRatings()]);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const ratings = all.filter((r) => r.createdAt >= since).map((r) => r.rating);
    return NextResponse.json({ ...stats, ratings: { count: ratings.length, average: ratings.length ? ratings.reduce((sum, r) => sum + r, 0) / ratings.length : null } } satisfies DeskNumbers);
  });
}
