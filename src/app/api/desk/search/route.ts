import { NextResponse, type NextRequest } from 'next/server';
import { withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** Tickets in which every word of `q` occurs, message texts included. Newest first, at most 200. */
export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => NextResponse.json({ rows: await desk.search(request.nextUrl.searchParams.get('q') ?? '') }));
}
