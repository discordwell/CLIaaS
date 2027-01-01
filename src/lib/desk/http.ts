/** Shared by the /api/desk routes: who asks, which desk, and answers with the right status. */

import { NextResponse, type NextRequest } from 'next/server';
import type { AuthUser } from '../api-auth';
import { requirePerm, type PermissionKey } from '../rbac';
import { DeskFull } from './file-store';
import { deskFor } from './open';
import type { Desk } from './desk';
import type { Action, ActResult } from './types';

export async function withDesk(request: NextRequest, permission: PermissionKey, run: (desk: Desk, user: AuthUser) => Promise<Response>): Promise<Response> {
  const auth = await requirePerm(request, permission);
  if ('error' in auth) return auth.error;
  try {
    return await run(await deskFor(auth.user, request.headers), auth.user);
  } catch (err) {
    if (err instanceof DeskFull) return NextResponse.json({ ok: false, error: err.message }, { status: 507 });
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

const PERMISSION: Record<Action['type'], PermissionKey> = {
  reply: 'tickets:reply_public', approve: 'tickets:reply_public', withdraw: 'tickets:reply_public',
  note: 'tickets:reply_internal', propose: 'tickets:reply_internal', reject: 'tickets:reply_internal', handoff: 'tickets:reply_internal',
  set: 'tickets:update_status', undo: 'tickets:update_status', claim: 'tickets:update_status', release: 'tickets:update_status',
};

export const isAction = (a: Action | null | undefined): a is Action => !!a && Object.hasOwn(PERMISSION, a.type);
export const permissionFor = (action: Action): PermissionKey => PERMISSION[action.type];

export const answer = (result: ActResult): Response =>
  NextResponse.json(result, { status: result.ok ? 200 : { not_found: 404, conflict: 409, invalid: 400 }[result.code] });

/** Only these are shown. Everything else, HTML and SVG above all, is handed over as a file. */
const PICTURES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** What a stranger sent, in a way that a browser runs nothing of it. */
export function fileAnswer(file: { name: string; type: string; bytes: Buffer }): Response {
  const shown = PICTURES.has(file.type);
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      'Content-Type': shown ? file.type : 'application/octet-stream',
      'Content-Disposition': `${shown ? 'inline' : 'attachment'}; filename="${file.name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600',
    },
  });
}
