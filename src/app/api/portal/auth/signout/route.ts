import { NextResponse, type NextRequest } from 'next/server';
import { PORTAL_COOKIE_NAME } from '@/lib/portal/cookie';
import { FILES_SLUG } from '@/lib/portal/desk';
import { isSlug } from '@/lib/portal/slug';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const desk = request.nextUrl.searchParams.get('desk') ?? '';
  const response = new NextResponse(null, { status: 303, headers: { Location: isSlug(desk) || desk === FILES_SLUG ? `/portal/${desk}` : '/portal' } });
  response.cookies.delete(PORTAL_COOKIE_NAME);
  return response;
}
