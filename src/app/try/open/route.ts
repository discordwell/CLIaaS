import { NextResponse, type NextRequest } from 'next/server';
import { checkRateLimit } from '@/lib/security/rate-limiter';
import { KEPT_COOKIE, SAMPLE_COOKIE, isSampleId, newSampleId, sampleDesk } from '@/lib/desk/sample';
import { firstDraft } from '@/lib/desk/visit';
import { openLocalStore } from '@/lib/desk/open';
import { importerFor } from '@/lib/import/open';
import { sampleIn } from '@/lib/onboarding/seed-sample-data';

export const dynamic = 'force-dynamic';

const KEEP_SECONDS = 48 * 3_600;
const NEW_DESKS = { windowMs: 3_600_000, maxRequests: 200 };

/**
 * Opens the visitor's desk, also after they left it, or a fresh one with `again`. Only a click gets here: a crawler or a prefetch does not post.
 * `ticket` opens this ticket. `approve` approves its draft and shows what the customer got.
 */
export async function POST(request: NextRequest) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ error: 'Open the sample desk from our own page.' }, { status: 403 });
  const form = await request.formData().catch(() => null);
  const asked = (name: string) => String(form?.get(name) ?? '').match(/^\d{1,6}$/)?.[0];
  const approve = asked('approve');
  // After `cliaas demo` the sample company is the desk of this machine, and the command line and agents work there.
  if (!process.env.DATABASE_URL && await sampleIn(await importerFor())) {
    const ticket = approve ?? asked('ticket') ?? firstDraft(await openLocalStore().rows())?.number;
    const response = new NextResponse(null, { status: 303, headers: { Location: ticket ? `/tickets/${ticket}` : '/tickets' } });
    response.cookies.delete(SAMPLE_COOKIE);
    return response;
  }
  const again = form?.has('again');
  const known = (request.cookies.get(SAMPLE_COOKIE) ?? request.cookies.get(KEPT_COOKIE))?.value;
  const returning = !again && isSampleId(known);
  if (!returning) {
    const from = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(`try:${from}`, NEW_DESKS).allowed) return new NextResponse('Too many new sample desks from here. Please try again later.', { status: 429 });
  }
  const id = returning ? known : newSampleId();
  const desk = sampleDesk(id);
  if (approve) await desk.act(approve, { type: 'approve' });
  const ticket = asked('ticket') ?? (returning ? undefined : firstDraft(await desk.rows())?.number);
  const to = approve ? `/try/customer/${approve}#answer` : ticket ? `/tickets/${ticket}` : '/tickets';

  // Relative, because behind a proxy this program does not know its own address.
  const response = new NextResponse(null, { status: 303, headers: { Location: to } });
  const https = (request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol).startsWith('https');
  for (const cookie of [SAMPLE_COOKIE, KEPT_COOKIE]) response.cookies.set(cookie, id, { httpOnly: true, sameSite: 'lax', secure: https, path: '/', maxAge: KEEP_SECONDS });
  return response;
}
