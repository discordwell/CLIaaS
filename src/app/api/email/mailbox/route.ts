import { NextResponse, type NextRequest } from 'next/server';
import { readJson } from '@/lib/desk/http';
import { connectMailbox, settingsOf, viewOf, withMail, type ConnectInput } from '@/lib/mail/admin';
import { readers } from '@/lib/mail/reader';

export const dynamic = 'force-dynamic';

export const GET = (request: NextRequest) => withMail(request, async (mail) => NextResponse.json(await viewOf(mail)));

/** Connects, or says what does not work on which side. */
export const POST = (request: NextRequest) => withMail(request, async (mail, workspaceId) => {
  const done = await connectMailbox(mail, workspaceId, (await readJson<ConnectInput>(request)) ?? {});
  return NextResponse.json(done.ok ? await viewOf(mail) : done, { status: done.ok ? 200 : 422 });
});

/** Name, signature, confirmation. */
export const PATCH = (request: NextRequest) => withMail(request, async (mail) => {
  await mail.saveSettings(settingsOf((await mail.box()).settings, (await readJson<Record<string, unknown>>(request)) ?? {}));
  return NextResponse.json(await viewOf(mail));
});

/** Forgets the password. The tickets stay, the mailbox stays as it is. */
export const DELETE = (request: NextRequest) => withMail(request, async (mail, workspaceId) => {
  await mail.connect(null, null);
  await readers().wake(workspaceId);
  return NextResponse.json(await viewOf(mail));
});
