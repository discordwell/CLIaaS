import { NextResponse, type NextRequest } from 'next/server';
import { requirePerm } from '@/lib/rbac';
import { bad, isAction, permissionFor, readJson, withDesk } from '@/lib/desk/http';
import type { Action, ActResult } from '@/lib/desk/types';

export const dynamic = 'force-dynamic';

const AT_MOST = 500;

/**
 * Many tickets at once: `{ refs, action }` does the same with each, `{ steps }` something of its own.
 * Each one succeeds or fails by itself; the results come in the order asked.
 */
export async function POST(request: NextRequest) {
  const input = await readJson<{ refs?: string[]; action?: Action; steps?: Array<{ ref: string; action: Action }> }>(request);
  const steps = Array.isArray(input?.steps) ? input.steps
    : Array.isArray(input?.refs) && input.action ? input.refs.map((ref) => ({ ref, action: input.action! })) : [];
  if (!steps.length || !steps.every((s) => typeof s?.ref === 'string' && isAction(s.action))) return bad('Say which tickets and what to do.');
  if (steps.length > AT_MOST) return bad(`At most ${AT_MOST} tickets at once.`);
  for (const permission of new Set(steps.map((s) => permissionFor(s.action)))) {
    const auth = await requirePerm(request, permission);
    if ('error' in auth) return auth.error;
  }
  return withDesk(request, permissionFor(steps[0].action), async (desk) => {
    const results: ActResult[] = [];
    for (const { ref, action } of steps) results.push(await desk.act(ref, action));
    return NextResponse.json({ ok: results.every((r) => r.ok), results });
  });
}
