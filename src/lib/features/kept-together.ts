/**
 * Older parts that keep what they know in files or in memory, one heap for the
 * whole installation. With several companies on it each would read the others':
 * then they are closed, until they are moved to the database. No page that is
 * switched on uses them.
 */

import { holdsConnectors } from '../workspace-in-hand';

const PARTS = [
  '/api/agents', '/api/ai/qa', '/api/ai/route', '/api/automations', '/api/business-hours', '/api/channels', '/api/chat', '/api/chat/sessions',
  '/api/custom-fields', '/api/custom-forms', '/api/groups', '/api/holidays', '/api/push', '/api/routing', '/api/sandbox', '/api/time', '/api/wfm',
];
/** What works with the keys of another helpdesk, which belong to one desk. */
const CONNECTORS = ['/api/connectors', '/api/zendesk/sync'];
/** Under one of them, but apart. */
const NOT = ['/api/chat/suggest-articles'];

const under = (path: string, start: string): boolean => path === start || path.startsWith(`${start}/`);

const ASK_EVERY_MS = 60_000;
let several: { yes: boolean; until: number } | null = null;

async function severalDesks(): Promise<boolean> {
  if (several && several.until > Date.now()) return several.yes;
  const [{ db }, { workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  several = { yes: (await db.select({ id: workspaces.id }).from(workspaces).limit(2)).length > 1, until: Date.now() + ASK_EVERY_MS };
  return several.yes;
}

export async function closedHere(request: Request, workspaceId: string): Promise<boolean> {
  if (!process.env.DATABASE_URL) return false;
  const { pathname } = new URL(request.url);
  if (CONNECTORS.some((p) => under(pathname, p))) return !(await holdsConnectors(workspaceId));
  return PARTS.some((p) => under(pathname, p)) && !NOT.some((p) => under(pathname, p)) && severalDesks();
}
