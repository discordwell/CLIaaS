import { NextResponse, type NextRequest } from 'next/server';
import { bad, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const days = Number(request.nextUrl.searchParams.get('days') ?? 7);
  if (![1, 7, 30, 90].includes(days)) return bad('Days is 1, 7, 30 or 90.');
  let timeZone = request.nextUrl.searchParams.get('tz') || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch { timeZone = 'UTC'; }
  return withDesk(request, 'analytics:view', async (desk) => NextResponse.json(await desk.stats(days, timeZone)));
}
