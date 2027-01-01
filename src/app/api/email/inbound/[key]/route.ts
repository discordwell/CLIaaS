import { NextResponse, type NextRequest } from 'next/server';
import { mailStatus } from '@/lib/email/status';
import { openWorkspace } from '@/lib/desk/open';
import { mailFrom } from '@/lib/mail/inbound';
import { deskOfKey, openMail } from '@/lib/mail/store';
import { take } from '@/lib/mail/take';

export const dynamic = 'force-dynamic';

/** A provider passes a mail on. The key in the address says for which desk; without a valid one nothing is taken. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const desk = await deskOfKey((await params).key);
  if (!desk) return NextResponse.json({ error: 'This address belongs to no desk. Copy it from Settings, E-mail.' }, { status: 404 });
  const m = await mailFrom(request).catch(() => null);
  if (!m) return NextResponse.json({ error: 'There is no mail with a sender in this request.' }, { status: 400 });
  try {
    const mail = await openMail(desk.workspaceId);
    const { connection } = await mail.box();
    const status = mailStatus();
    const own = connection?.address ?? (status.out ? status.from.replace(/^.*<|>.*$/g, '').toLowerCase() : m.to[0]?.address ?? '');
    const done = await take(m, { desk: await openWorkspace(desk.workspaceId), mail, own });
    return NextResponse.json({ ok: true, ...done }, { status: done.did === 'ticket' ? 201 : 200 });
  } catch (err) {
    console.error('[mail] a mail passed on by a provider could not be stored:', err instanceof Error ? err.message : err);
    // 5xx: the provider tries again later.
    return NextResponse.json({ error: 'The mail could not be stored. Send it again.' }, { status: 503 });
  }
}
