import { NextResponse, type NextRequest } from 'next/server';
import { bad, isAction, permissionFor, readJson, withDesk } from '@/lib/desk/http';
import type { Action, ActResult } from '@/lib/desk/types';

export const dynamic = 'force-dynamic';

const AT_MOST = 500;

/** The same step on many tickets. Each one succeeds or fails by itself. */
export async function POST(request: NextRequest) {
  const input = await readJson<{ refs?: string[]; action?: Action }>(request);
  if (!input || !Array.isArray(input.refs) || !input.refs.length || !isAction(input.action)) return bad('Say which tickets and what to do.');
  const { refs, action } = input;
  if (refs.length > AT_MOST) return bad(`At most ${AT_MOST} tickets at once.`);
  return withDesk(request, permissionFor(action), async (desk) => {
    const results: ActResult[] = [];
    for (const ref of refs) results.push(await desk.act(ref, action));
    return NextResponse.json({ ok: results.every((r) => r.ok), results });
  });
}
