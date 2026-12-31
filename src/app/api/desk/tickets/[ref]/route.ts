import { NextResponse, type NextRequest } from 'next/server';
import { answer, bad, isAction, permissionFor, readJson, withDesk } from '@/lib/desk/http';
import type { Action } from '@/lib/desk/types';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ ref: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const { ref } = await params;
  return withDesk(request, 'tickets:view', async (desk) => {
    const thread = await desk.thread(ref);
    return thread ? NextResponse.json(thread) : NextResponse.json({ ok: false, code: 'not_found', error: `There is no ticket ${ref}.` }, { status: 404 });
  });
}

/** Do something with one ticket: the body is an `Action`. */
export async function POST(request: NextRequest, { params }: Context) {
  const { ref } = await params;
  const action = await readJson<Action>(request);
  if (!isAction(action)) return bad('Unknown action.');
  return withDesk(request, permissionFor(action), async (desk) => answer(await desk.act(ref, action)));
}
