import { NextResponse, type NextRequest } from 'next/server';
import { SAMPLE_COOKIE, isSampleId, newSampleId } from '@/lib/desk/sample';
import { firstDraft, sampleDesk } from '@/lib/desk/visit';

export const dynamic = 'force-dynamic';

const KEEP_SECONDS = 48 * 3_600;

/**
 * Opens the visitor's desk, or a fresh one with `again`. Only a click gets here: a crawler or a prefetch does not post.
 * `ticket` opens this ticket. `approve` approves its draft and shows what the customer got.
 */
export async function POST(request: NextRequest) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ error: 'Open the sample desk from our own page.' }, { status: 403 });
  const form = await request.formData().catch(() => null);
  const again = form?.has('again');
  const known = request.cookies.get(SAMPLE_COOKIE)?.value;
  const returning = !again && isSampleId(known);
  const id = returning ? known : newSampleId();
  const desk = sampleDesk(id);
  const asked = (name: string) => String(form?.get(name) ?? '').match(/^\d{1,6}$/)?.[0];
  const approve = asked('approve');
  if (approve) await desk.act(approve, { type: 'approve' });
  const ticket = asked('ticket') ?? (returning ? undefined : firstDraft(await desk.rows())?.number);
  const to = approve ? `/try/customer/${approve}` : ticket ? `/tickets/${ticket}` : '/tickets';

  // Relative, because behind a proxy this program does not know its own address.
  const response = new NextResponse(null, { status: 303, headers: { Location: to } });
  const https = (request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol).startsWith('https');
  response.cookies.set(SAMPLE_COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: https, path: '/', maxAge: KEEP_SECONDS });
  return response;
}
