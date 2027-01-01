import { NextResponse, type NextRequest } from 'next/server';
import { SAMPLE_COOKIE } from '@/lib/desk/sample-id';
import { homeOf } from '@/lib/desk/visit';

export const dynamic = 'force-dynamic';

const AWAY = ['/settings/email', '/import', '/tickets', '/'];

/** Back to where the visitor belongs, or on to `to`. "Try it" opens the same sample desk again, for two days. */
export async function POST(request: NextRequest) {
  const wished = (await request.formData().catch(() => null))?.get('to');
  const to = AWAY.find((path) => path === wished) ?? ((await homeOf()) ? '/tickets' : '/');
  const response = new NextResponse(null, { status: 303, headers: { Location: to } });
  response.cookies.delete(SAMPLE_COOKIE);
  return response;
}
