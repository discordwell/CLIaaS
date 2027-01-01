import { NextResponse, type NextRequest } from 'next/server';
import { openWorkspace } from '@/lib/desk/open';
import { csatSubmitted } from '@/lib/events';
import { parseJsonBody } from '@/lib/parse-json-body';
import { withPortal, type PortalDesk } from '@/lib/portal/desk';
import { rate } from '@/lib/portal/rating';
import { customerView } from '@/lib/portal/ticket';
import { ticketOfKey } from '@/lib/portal/ticket-key';
import { checkRateLimit } from '@/lib/security/rate-limiter';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ key: string }> };
const MESSAGES = { windowMs: 3_600_000, maxRequests: 30 };

const none = () => NextResponse.json({ error: 'This link leads to no ticket.' }, { status: 404 });

async function byKey(request: NextRequest, { params }: Context, run: (desk: PortalDesk, ticketId: string) => Promise<Response>): Promise<Response> {
  const { key } = await params;
  return withPortal(request, async (desk) => {
    const ticketId = ticketOfKey(desk, key);
    return ticketId ? run(desk, ticketId) : none();
  });
}

export async function GET(request: NextRequest, context: Context) {
  return byKey(request, context, async (desk, ticketId) => {
    const view = await customerView(desk, ticketId);
    return view ? NextResponse.json(view) : none();
  });
}

/** `{ message }` writes back, `{ rating, comment? }` says how we did. */
export async function POST(request: NextRequest, context: Context) {
  const parsed = await parseJsonBody<{ message?: string; rating?: number; comment?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const { message, rating, comment } = parsed.data;

  return byKey(request, context, async (desk, ticketId) => {
    if (!checkRateLimit(`portal:${ticketId}`, MESSAGES).allowed) return NextResponse.json({ error: 'That were many messages in a short time. Try again in an hour.' }, { status: 429 });
    if (!(await customerView(desk, ticketId))) return none();
    if (rating !== undefined) {
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return NextResponse.json({ error: 'The rating is a whole number from 1 to 5.' }, { status: 400 });
      const said = typeof comment === 'string' && comment.trim() ? comment.trim().slice(0, 5_000) : null;
      await rate({ ticketId, rating, comment: said });
      csatSubmitted({ ticketId, rating, comment: said });
    } else {
      if (typeof message !== 'string' || !message.trim()) return NextResponse.json({ error: 'The message is empty.' }, { status: 400 });
      await (await openWorkspace(desk.workspaceId)).receive(ticketId, message.trim().slice(0, 20_000));
    }
    return NextResponse.json(await customerView(desk, ticketId));
  });
}
