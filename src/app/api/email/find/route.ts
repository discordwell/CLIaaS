import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson } from '@/lib/desk/http';
import { addressOf, find, withMail } from '@/lib/mail/admin';
import { readers } from '@/lib/mail/reader';

export const dynamic = 'force-dynamic';

/** The servers of a mail address. */
export const POST = (request: NextRequest) => withMail(request, async () => {
  const address = addressOf((await readJson<{ address?: string }>(request))?.address);
  return address ? NextResponse.json(await find(address)) : bad('This is not a mail address.');
});

/** Look for new mails now. */
export const PUT = (request: NextRequest) => withMail(request, async (_, workspaceId) => {
  await readers().wake(workspaceId);
  return NextResponse.json({ ok: true });
});
