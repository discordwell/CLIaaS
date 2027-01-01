import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';
import type { NewTicket } from '@/lib/desk/types';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const input = await readJson<NewTicket>(request);
  if (!input?.subject?.trim() || !input.body?.trim()) return bad('A ticket needs a subject and a text.');
  if (!input.requester?.email?.trim() && !input.requester?.name?.trim()) return bad('Say who is asking: a name or an e-mail address.');
  return withDesk(request, 'tickets:create', async (desk) => {
    // Through the form of the sample company the visitor writes as the customer, not as the team.
    const by = desk.sample && input.channel === 'form' ? { kind: 'customer' as const, name: input.requester.name ?? '' } : undefined;
    return NextResponse.json({ ok: true, ...(await desk.create(input, by)) }, { status: 201 });
  });
}
