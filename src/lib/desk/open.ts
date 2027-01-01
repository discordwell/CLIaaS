/** Finding the desk: for a web request, or for a program started on this machine. */

import { Desk } from './desk';
import { localDesk, openFileStore } from './file-store';
import { SAMPLE_HEADER, isSampleId, openSample } from './sample';
import type { Actor } from './types';
import type { AuthUser } from '../api-auth';

const localPerson = (): Actor => ({ kind: 'person', name: process.env.CLIAAS_USER?.trim() || 'You' });

export const openLocalStore = (dir?: string) => openFileStore(`local:${dir ?? ''}`, () => localDesk(dir));

async function databaseStore(workspaceId: string) {
  const [{ getDb }, { DbStore }] = await Promise.all([import('@/db'), import('./db-store')]);
  const db = getDb();
  if (!db) throw new Error('The database cannot be reached.');
  return new DbStore(db, workspaceId);
}

/** For work that nobody clicked: the program itself opens the desk of a workspace. */
export async function openWorkspace(workspaceId?: string): Promise<Desk> {
  const me: Actor = { kind: 'system', name: 'CLIaaS' };
  if (!workspaceId || !process.env.DATABASE_URL) return new Desk(openLocalStore(), { me, sample: false, announce: true });
  return new Desk(await databaseStore(workspaceId), { me, sample: false, workspaceId, announce: true });
}

/** Sends the answers whose time came while no program was running or the database was away: looking at a ticket is enough. */
export async function catchUp(): Promise<void> {
  if (!process.env.DATABASE_URL) return void await (await openWorkspace()).rows();
  const [{ getDb }, { tickets }, { isNotNull }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  const held = (await getDb()?.select({ id: tickets.id, workspaceId: tickets.workspaceId }).from(tickets).where(isNotNull(tickets.outgoing))) ?? [];
  for (const { id, workspaceId } of held) await (await openWorkspace(workspaceId)).thread(id);
}

/** For the CLI and the MCP server. */
export async function openDesk(options: { dir?: string; me?: Actor } = {}): Promise<Desk> {
  if (options.dir || !process.env.DATABASE_URL) {
    return new Desk(openLocalStore(options.dir), { me: options.me ?? localPerson(), sample: false, announce: false });
  }
  const [{ getDb }, { getWorkspaceId }, schema] = await Promise.all([import('@/db'), import('../data-provider/db-provider'), import('@/db/schema')]);
  const workspaceId = await getWorkspaceId(getDb(), schema);
  if (!workspaceId) throw new Error('The database has no workspace yet. Sign up in the web app first.');
  const me = options.me?.kind === 'agent' ? options.me : await userOf(workspaceId, options.me?.name ?? process.env.CLIAAS_USER?.trim());
  return new Desk(await databaseStore(workspaceId), { me, sample: false, workspaceId, announce: true });
}

/** At the command line of a shared desk: the teammate named in CLIAAS_USER, otherwise the owner. */
async function userOf(workspaceId: string, called: string | undefined): Promise<Actor> {
  const [{ getDb }, { users }, { eq }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  const team = (await getDb()?.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(eq(users.workspaceId, workspaceId))) ?? [];
  const user = called
    ? team.find((u) => u.name === called || u.email === called)
    : team.find((u) => u.role === 'owner') ?? team.find((u) => u.role === 'admin') ?? team[0];
  if (!user && called) throw new Error(`Nobody in this workspace is called ${called} (CLIAAS_USER).`);
  if (!user) return { kind: 'person', name: 'You' };
  return { kind: 'person', id: user.id, name: user.name || user.email || 'You' };
}

/** Somebody whose session still lives although they were shut out. */
export class ShutOut extends Error {}

const KNOW_FOR_MS = 30_000;
const known = new Map<string, { name: string; active: boolean; until: number }>();

/** After somebody has changed their name. */
export const forgetName = (userId: string): void => void known.delete(userId);

export async function nameOf(user: AuthUser): Promise<string> {
  let person = known.get(user.id);
  if (!person || person.until < Date.now()) {
    const [{ getDb }, { users }, { eq }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
    const [row] = (await getDb()?.select({ name: users.name, status: users.status }).from(users).where(eq(users.id, user.id)).limit(1)) ?? [];
    person = { name: row?.name || user.email || 'Teammate', active: row?.status === 'active', until: Date.now() + KNOW_FOR_MS };
    known.set(user.id, person);
  }
  if (!person.active) throw new ShutOut('This account was closed.');
  return person.name;
}

/** The agent a program says it is. The session keeps two agents of the same name apart: they must not share a claim. */
function agentIn(headers: Headers): Actor | null {
  const sent = headers.get('x-cliaas-agent');
  if (!sent) return null;
  let name = sent;
  try { name = decodeURIComponent(sent); } catch { /* sent as it is */ }
  const session = headers.get('x-cliaas-session')?.slice(0, 40);
  return { kind: 'agent', name: name.slice(0, 60), ...(session ? { id: session } : {}) };
}

/** For a web request whose user is known already. Calls with an API key are software: an agent, never a person. */
export async function deskFor(user: AuthUser, headers: Headers): Promise<Desk> {
  const sample = headers.get(SAMPLE_HEADER);
  if (isSampleId(sample)) return new Desk(openSample(sample), { me: { kind: 'person', name: 'You' }, sample: true });
  if (!process.env.DATABASE_URL) return new Desk(openLocalStore(), { me: agentIn(headers) ?? localPerson(), sample: false, announce: true });
  const me: Actor = user.authType === 'api-key'
    ? agentIn(headers) ?? { kind: 'agent', name: user.name || 'Agent' }
    : { kind: 'person', id: user.id, name: await nameOf(user) };
  return new Desk(await databaseStore(user.workspaceId), { me, sample: false, workspaceId: user.workspaceId, announce: true });
}
