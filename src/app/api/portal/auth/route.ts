import { NextResponse, type NextRequest } from 'next/server';
import { linkBase, urlOf } from '@/lib/auth/url';
import { validateEmail } from '@/lib/email-validation';
import { canSend } from '@/lib/mail/send';
import { parseJsonBody } from '@/lib/parse-json-body';
import { withPortal } from '@/lib/portal/desk';
import { generateToken } from '@/lib/portal/magic-link';
import { sendMagicLink } from '@/lib/portal/send-magic-link';
import { getClientIp } from '@/lib/security/client-ip';
import { checkRateLimit, getRateLimitHeaders } from '@/lib/security/rate-limiter';

export const dynamic = 'force-dynamic';

const EMAIL_RATE_LIMIT = { windowMs: 5 * 60_000, maxRequests: 3 };
const IP_RATE_LIMIT = { windowMs: 15 * 60_000, maxRequests: 10 };

const tooMany = (limit: ReturnType<typeof checkRateLimit>, config: typeof IP_RATE_LIMIT) =>
  NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429, headers: getRateLimitHeaders(limit, config) });

/** Mails a customer the link to all their tickets. Says the same whether they have any or not. */
export async function POST(request: NextRequest) {
  const ipLimit = checkRateLimit(`magic-link:ip:${getClientIp(request)}`, IP_RATE_LIMIT);
  if (!ipLimit.allowed) return tooMany(ipLimit, IP_RATE_LIMIT);
  const parsed = await parseJsonBody<{ email?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const emailCheck = validateEmail(parsed.data.email ?? '');
  if (!emailCheck.valid) return NextResponse.json({ error: emailCheck.reason }, { status: 400 });
  const email = parsed.data.email!.trim().toLowerCase();

  return withPortal(request, async (desk) => {
    // The link goes to an address we know, never to one the request claims. On one's own machine there is nobody to fool.
    const base = desk.workspaceId ? await linkBase(desk.workspaceId) : urlOf(request);
    if (!base || !(await canSend(desk.workspaceId))) return NextResponse.json({ error: 'This desk cannot send mail yet.' }, { status: 503 });
    const emailLimit = checkRateLimit(`magic-link:email:${email}`, EMAIL_RATE_LIMIT);
    if (!emailLimit.allowed) return tooMany(emailLimit, EMAIL_RATE_LIMIT);
    const { token } = generateToken(email);
    // Not waited for: how long it takes, and whether it worked, says something about the address.
    void sendMagicLink(desk, email, `${base}/api/portal/auth/verify?token=${token}&desk=${desk.slug}`);
    return NextResponse.json({ ok: true, email });
  });
}
