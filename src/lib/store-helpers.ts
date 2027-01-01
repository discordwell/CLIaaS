/**
 * Shared helpers for dual-path (DB + JSONL) stores.
 * Both chatbot and workflow stores use these.
 */

import { sql } from 'drizzle-orm';
import type { AppDb } from '@/db';
import { ofWorkspace } from '@/db/of-workspace';
import { workspaceInHand } from './workspace-in-hand';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Schema = typeof import('@/db/schema');

/**
 * Runs a store operation for one workspace. With DATABASE_APP_ROLE_URL Postgres
 * itself keeps the workspaces apart (row level security; SET LOCAL, so that the
 * pool stays clean); otherwise `ofWorkspace` does. Null without a database, or
 * when `workspaceId` is none.
 */
export async function withRls<T>(
  workspaceId: string,
  fn: (ctx: { db: AppDb; schema: Schema }) => Promise<T>,
  tenantId?: string,
): Promise<T | null> {
  if (!UUID_RE.test(workspaceId)) return null;
  if (tenantId && !UUID_RE.test(tenantId)) return null;
  const { getDb, getRlsDb } = await import('@/db');
  const rls = getRlsDb();
  const db = rls ?? getDb();
  if (!db) return null;
  const schema = await import('@/db/schema');
  if (!rls) return fn({ db: ofWorkspace(db, workspaceId), schema });
  try {
    return await rls.transaction(async (tx) => {
      // SET LOCAL doesn't support parameterized values ($1), so we use sql.raw().
      // UUID format is validated above to prevent SQL injection.
      await tx.execute(sql`SET LOCAL app.current_workspace_id = '${sql.raw(workspaceId)}'`);
      if (tenantId) {
        await tx.execute(sql`SET LOCAL app.current_tenant_id = '${sql.raw(tenantId)}'`);
      }
      return fn({ db: tx as unknown as AppDb, schema });
    });
  } catch {
    return null;
  }
}

/** The database, narrowed to the desk in hand. Null without a database; nobody signed in is an error and no reason to take the files. */
export async function tryDb(): Promise<{ db: AppDb; schema: Schema } | null> {
  const { getDb } = await import('@/db');
  const db = getDb();
  if (!db) return null;
  return { db: ofWorkspace(db, await workspaceInHand()), schema: await import('@/db/schema') };
}

/** The database as a whole, for what is asked before anybody is signed in. Say there why it is safe. */
export async function wholeDb(): Promise<{ db: AppDb; schema: Schema } | null> {
  const { getDb } = await import('@/db');
  const db = getDb();
  return db && { db, schema: await import('@/db/schema') };
}

/** Whose desk this is: see workspace-in-hand.ts. */
export const getDefaultWorkspaceId = (..._asked: unknown[]): Promise<string> => workspaceInHand();
