/** Shared by the /api/desk routes: who asks, which desk, and answers with the right status. */

import { NextResponse, type NextRequest } from 'next/server';
import { requirePerm } from '../rbac';
import { DeskFull } from './file-store';
import { ShutOut, deskFor } from './open';
import type { Desk } from './desk';
import type { Action, ActResult } from './types';

export async function withDesk(request: NextRequest, permission: string, run: (desk: Desk) => Promise<Response>): Promise<Response> {
  const auth = await requirePerm(request, permission);
  if ('error' in auth) return auth.error;
  try {
    return await run(await deskFor(auth.user, request.headers));
  } catch (err) {
    if (err instanceof DeskFull) return NextResponse.json({ ok: false, error: err.message }, { status: 507 });
    if (err instanceof ShutOut) return NextResponse.json({ ok: false, error: err.message }, { status: 401 });
    console.error('[desk]', err);
    return NextResponse.json({ ok: false, error: 'The desk could not do that. Nothing was changed.' }, { status: 500 });
  }
}

export const readJson = async <T>(request: NextRequest): Promise<T | null> => {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' ? (body as T) : null;
  } catch {
    return null;
  }
};

export const bad = (error: string): Response => NextResponse.json({ ok: false, code: 'invalid', error }, { status: 400 });

const PERMISSION: Record<Action['type'], string> = {
  reply: 'tickets:reply_public', approve: 'tickets:reply_public', withdraw: 'tickets:reply_public',
  note: 'tickets:reply_internal', propose: 'tickets:reply_internal', reject: 'tickets:reply_internal', handoff: 'tickets:reply_internal',
  set: 'tickets:update_status', undo: 'tickets:update_status', claim: 'tickets:update_status', release: 'tickets:update_status',
};

export const isAction = (a: Action | null | undefined): a is Action => !!a && Object.hasOwn(PERMISSION, a.type);
export const permissionFor = (action: Action): string => PERMISSION[action.type];

export const answer = (result: ActResult): Response =>
  NextResponse.json(result, { status: result.ok ? 200 : { not_found: 404, conflict: 409, invalid: 400 }[result.code] });
