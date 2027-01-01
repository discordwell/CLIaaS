import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { loadCSATRatings } from '@/lib/data';
import { safeErrorMessage } from '@/lib/parse-json-body';
import { requirePerm } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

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
