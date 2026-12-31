import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';
import { PRIORITIES, type Policy } from '@/lib/desk/types';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => NextResponse.json(await desk.policy()));
}

/** May agents send without a person looking first? */
export async function PUT(request: NextRequest) {
  const input = await readJson<Policy>(request);
  if (!input || !['propose', 'send'].includes(input.mode) || !(input.minConfidence >= 0 && input.minConfidence <= 1)) {
    return bad('Mode is "propose" or "send", minConfidence a number from 0 to 1.');
  }
  const { replyWithin } = input;
  if (replyWithin && !PRIORITIES.every((p) => Number.isInteger(replyWithin[p]) && replyWithin[p] >= 1 && replyWithin[p] <= 86_400)) {
    return bad('replyWithin has whole minutes for urgent, high, normal and low, from 1 to 86400.');
  }
  return withDesk(request, 'automation:edit', async (desk) => {
    if (desk.me.kind === 'agent') return NextResponse.json({ ok: false, error: 'Only a person can change this.' }, { status: 403 });
    await desk.setPolicy({ mode: input.mode, minConfidence: input.minConfidence, ...(replyWithin ? { replyWithin } : {}) });
    return NextResponse.json(await desk.policy());
  });
}
