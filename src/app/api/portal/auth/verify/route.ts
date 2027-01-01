import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyToken } from '@/lib/portal/magic-link';
import { urlOf } from '@/lib/auth/url';
import { sign, PORTAL_COOKIE_NAME } from '@/lib/portal/cookie';
import { FILES_SLUG } from '@/lib/portal/desk';
import { isSlug } from '@/lib/portal/slug';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');

  if (!token) {
    return NextResponse.json({ error: 'Token is required' }, { status: 400 });
  }

  const result = verifyToken(token);

  if (!result.valid || !result.email) {
    return NextResponse.json(
      { error: result.error ?? 'Invalid token' },
      { status: 401 }
    );
  }

  // Set the HMAC-signed portal cookie now that the token is verified
  const desk = searchParams.get('desk') ?? '';
  // Relative: behind a proxy this program does not know its own address.
  const response = new NextResponse(null, { status: 303, headers: { Location: isSlug(desk) || desk === FILES_SLUG ? `/portal/${desk}/tickets` : '/portal' } });

  response.cookies.set(PORTAL_COOKIE_NAME, sign(result.email), {
    httpOnly: true,
    secure: urlOf(request)?.startsWith('https:'),
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60, // 30 days
    path: '/',
  });

  return response;
}
