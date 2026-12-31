import { NextResponse, type NextRequest } from 'next/server';
import { withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => NextResponse.json(await desk.changes(request.nextUrl.searchParams.get('cursor'))));
}
