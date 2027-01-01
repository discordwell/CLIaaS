import { NextResponse } from 'next/server';
import { startSession } from '@/lib/auth';
import { openLink, whoseLink } from '@/lib/auth/link';
import { hasSecondFactor } from '@/lib/auth/mfa-helpers';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { hashPassword } from '@/lib/password';

export const dynamic = 'force-dynamic';

const GONE = 'This link is too old or was used already. Ask for a new one.';

/** `{ link, password, name? }`: an invitation is accepted, or a forgotten password replaced. */
export async function POST(request: Request) {
  const parsed = await parseJsonBody<{ link?: string; password?: string; name?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const { link, password } = parsed.data;
  const name = parsed.data.name?.trim().slice(0, 80);
  if (typeof password !== 'string' || password.length < 8) return NextResponse.json({ error: 'The password needs at least 8 characters.' }, { status: 400 });
  try {
    const owner = typeof link === 'string' && process.env.DATABASE_URL ? await whoseLink(link) : null;
    if (!owner) return NextResponse.json({ error: GONE }, { status: 410 });
    if (owner.invited && !name) return NextResponse.json({ error: 'What is your name?' }, { status: 400 });
    const user = await openLink(link!, await hashPassword(password), owner.invited ? name : undefined);
    if (!user) return NextResponse.json({ error: GONE }, { status: 410 });
    // The link replaces the password, not the second factor.
    if (await hasSecondFactor(user.id)) return NextResponse.json({ signIn: true });
    await startSession(user);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'That did not work. Try again.') }, { status: 500 });
  }
}
