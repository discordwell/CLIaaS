/** Deciding on a draft by its own id. The desk carries it out, so what is approved is sent. */

import { NextResponse, type NextRequest } from 'next/server';
import { answer, permissionFor, withDesk } from '../desk/http';
import type { Action } from '../desk/types';
import { getResolution } from './store';

export function decide(request: NextRequest, id: string, action: Extract<Action, { type: 'approve' | 'reject' }>): Promise<Response> {
  return withDesk(request, permissionFor(action), async (desk) => {
    const resolution = await getResolution(id);
    if (!resolution || resolution.workspaceId !== desk.options.workspaceId) return NextResponse.json({ error: 'There is no such draft.' }, { status: 404 });
    const done = await desk.act(resolution.ticketId, { ...action, proposalId: id });
    return done.ok ? NextResponse.json({ resolution: await getResolution(id) }) : answer(done);
  });
}
