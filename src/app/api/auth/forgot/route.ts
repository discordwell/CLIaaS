import { NextResponse } from 'next/server';
import { accountsAt, sameAddress } from '@/lib/auth/account';
import { makeLink } from '@/lib/auth/link';
import { linkBase } from '@/lib/auth/url';
import { sendEmail } from '@/lib/email/sender';
import { mailStatus } from '@/lib/email/status';
import { createLogger } from '@/lib/logger';
import { parseJsonBody } from '@/lib/parse-json-body';
import { getClientIp } from '@/lib/security/client-ip';
import { checkRateLimit } from '@/lib/security/rate-limiter';

export const dynamic = 'force-dynamic';

const logger = createLogger('auth:forgot');
const HOUR = 3_600_000;

/**
 * Mails a link to a new password, only by the mail of the installation: what goes out from
 * the mailbox of a desk lies among its sent mails, and everybody with that mailbox could take the link.
 * The answer is the same whether there is an account or not.
 */
export async function POST(request: Request) {
  const parsed = await parseJsonBody<{ email?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const address = typeof parsed.data.email === 'string' ? sameAddress(parsed.data.email) : '';
  if (!address.includes('@')) return NextResponse.json({ error: 'Type your e-mail address.' }, { status: 400 });
  if (!process.env.DATABASE_URL || !mailStatus().out) return NextResponse.json({ error: 'This installation cannot send mail.' }, { status: 503 });
  if (!checkRateLimit(`forgot:${getClientIp(request)}`, { windowMs: HOUR, maxRequests: 20 }).allowed) {
    return NextResponse.json({ error: 'Too many requests. Try again in an hour.' }, { status: 429 });
  }
  // Nobody fills somebody else's mailbox; the answer does not say so either.
  if (checkRateLimit(`forgot:${address}`, { windowMs: HOUR, maxRequests: 3 }).allowed) {
    void mailLinks(address).catch((err: unknown) => logger.error({ err }, 'The link could not be mailed'));
  }
  return NextResponse.json({ ok: true });
}

async function mailLinks(address: string): Promise<void> {
  for (const account of await accountsAt(address)) {
    const base = await linkBase(account.workspaceId);
    if (account.status !== 'active' || !base) {
      if (!base) logger.warn({ workspaceId: account.workspaceId }, 'No address of this installation is known: set NEXT_PUBLIC_BASE_URL');
      continue;
    }
    const url = `${base}/sign-in/new?link=${await makeLink(account)}`;
    await sendEmail({
      to: account.email!,
      subject: 'A new password for your desk',
      text: `Hello ${account.name},\n\nopen this link to choose a new password:\n\n${url}\n\nIt opens once, within 24 hours. If you did not ask for it, do nothing: your password stays as it is.\n`,
    });
  }
}
