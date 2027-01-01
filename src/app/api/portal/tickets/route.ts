import { NextResponse, type NextRequest } from 'next/server';
import { validateEmail } from '@/lib/email-validation';
import { openWorkspace } from '@/lib/desk/open';
import { newId } from '@/lib/desk/plan';
import { withPortal } from '@/lib/portal/desk';
import { readForm } from '@/lib/portal/form';
import { getPortalEmail } from '@/lib/portal/get-portal-email';
import { ticketKey } from '@/lib/portal/ticket-key';
import { getClientIp } from '@/lib/security/client-ip';
import { checkRateLimit } from '@/lib/security/rate-limiter';

export const dynamic = 'force-dynamic';

const HOUR = 3_600_000;
const PER_ADDRESS = { windowMs: HOUR, maxRequests: 5 };
/** An office shares one connection. */
const PER_CONNECTION = { windowMs: HOUR, maxRequests: 20 };

const same = (a: string | undefined, b: string): boolean => a?.toLowerCase() === b;

/**
 * The tickets of whoever opened a mailed link. `scope=org` lists those of the
 * whole company, but without a key: a colleague's ticket is not theirs to open.
 */
export async function GET(request: NextRequest) {
  const email = getPortalEmail(request)?.toLowerCase();
  if (!email) return NextResponse.json({ error: 'Not authenticated. Please sign in to the portal.' }, { status: 401 });
  const query = request.nextUrl.searchParams;
  const page = Math.max(1, Number.parseInt(query.get('page') ?? '', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.get('limit') ?? '', 10) || 20));

  return withPortal(request, async (desk) => {
    const store = await openWorkspace(desk.workspaceId);
    const [rows, customers] = await Promise.all([store.rows(), store.store.customers()]);
    const company = customers.find((c) => same(c.email, email))?.company;
    const found = rows
      .filter((t) => same(t.requester.email, email) || (query.get('scope') === 'org' && !!company && t.requester.company === company))
      .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
    return NextResponse.json({
      email, ...(company ? { company } : {}), total: found.length, page, limit,
      tickets: found.slice((page - 1) * limit, page * limit).map((t) => ({
        number: t.number, subject: t.subject, status: t.status, createdAt: t.createdAt, updatedAt: t.lastAt,
        ...(same(t.requester.email, email) ? { key: ticketKey(desk, t.id) } : { requester: t.requester.name }),
      })),
    });
  });
}

/** Anybody may write, without an account and without mail. The answer carries the key of the private link. */
export async function POST(request: NextRequest) {
  const parsed = await readForm<{ name?: string; email?: string; subject?: string; text?: string; website?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const field = (value: unknown, most: number): string => (typeof value === 'string' ? value.trim().slice(0, most) : '');
  const { data, files } = parsed;
  const signedIn = getPortalEmail(request);
  const email = (signedIn ?? field(data.email, 320)).toLowerCase();
  const subject = field(data.subject, 200);
  const text = field(data.text, 20_000);
  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) return NextResponse.json({ error: 'We need your e-mail address to answer you.' }, { status: 400 });
  if (!subject || !text) return NextResponse.json({ error: 'Write a few words as the subject, and what it is about.' }, { status: 400 });
  // No person sees this field. Whoever fills it in hears that all went well.
  if (data.website) return NextResponse.json({ ok: true }, { status: 201 });

  return withPortal(request, async (desk) => {
    const at = desk.workspaceId ?? 'files';
    if (!checkRateLimit(`write:${at}:${email}`, PER_ADDRESS).allowed || !checkRateLimit(`write:${at}:${getClientIp(request)}`, PER_CONNECTION).allowed) {
      return NextResponse.json({ error: 'That were many messages in a short time. Try again in an hour, or write on a ticket you have.' }, { status: 429 });
    }
    const name = field(data.name, 80).replace(/\s+/g, ' ');
    const store = await openWorkspace(desk.workspaceId);
    const { ticket } = await store.create(
      { subject: subject.replace(/\s+/g, ' '), body: text, requester: { email, ...(name ? { name } : {}) }, channel: 'form', brought: { id: newId(), at: new Date(), files } },
      { kind: 'customer', name: name || email },
    );
    return NextResponse.json({ ok: true, number: ticket.number, subject: ticket.subject, key: ticketKey(desk, ticket.id) }, { status: 201 });
  });
}
