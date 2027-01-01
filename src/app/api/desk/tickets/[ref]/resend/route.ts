import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** An answer that did not go out is sent once more. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const messageId = (await readJson<{ messageId?: string }>(request))?.messageId;
  if (!messageId) return bad('Say which answer.');
  return withDesk(request, 'tickets:reply_public', async (desk) => {
    const delivery = await desk.resend(ref, messageId);
    return delivery ? NextResponse.json({ ok: delivery.ok, delivery }) : NextResponse.json({ ok: false, error: 'There is no such answer.' }, { status: 404 });
  });
}
