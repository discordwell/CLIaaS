/** Finding the desk: for a web request, or for a program started on this machine. */

import { Desk } from './desk';
import { localDesk, openFileStore } from './file-store';
import { SAMPLE_HEADER, isSampleId, openSample } from './sample';
import type { Actor } from './types';
import type { AuthUser } from '../api-auth';
import { workspaceInHand } from '../workspace-in-hand';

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

/** For the CLI and the MCP server, which say who is asking (cli/desk.ts). Null: a person who has not said their name. */
export async function openDesk(me: Actor | null, dir?: string): Promise<Desk> {
  if (dir || !process.env.DATABASE_URL) return new Desk(openLocalStore(dir), { me: me ?? localPerson(), sample: false, announce: false });
  const workspaceId = await workspaceInHand();
  return new Desk(await databaseStore(workspaceId), { me: me?.kind === 'agent' ? me : await teammate(workspaceId, me?.name), sample: false, workspaceId, announce: true });
}

/** An answer carries a name the customer reads. So nobody signs as a colleague because nobody asked. */
async function teammate(workspaceId: string, called: string | undefined): Promise<Actor> {
  const [{ getDb }, { users }, { and, eq, sql }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  const team = (await getDb()?.select({ id: users.id, name: users.name, email: users.email, account: sql<boolean>`${users.passwordHash} is not null or ${users.role} = 'owner'` }).from(users).where(and(eq(users.workspaceId, workspaceId), eq(users.status, 'active'))).orderBy(users.createdAt)) ?? [];
  const wanted = called?.toLowerCase();
  // An import brings colleagues who have never signed in. Where only one person has an account, it is them.
  const fits = team.filter((u) => (wanted ? u.name.toLowerCase() === wanted || u.email?.toLowerCase() === wanted : u.account));
  if (fits.length === 1) return { kind: 'person', id: fits[0].id, name: fits[0].name || fits[0].email || 'You' };
  if (!team.length) return { kind: 'person', name: called ?? 'You' };
  const names = `${team.slice(0, 12).map((u) => u.name || u.email).join(', ')}${team.length > 12 ? ' ...' : ''}`;
  throw new Error(!called ? `${team.length} people work at this desk. Say once which one you are, with CLIAAS_USER in ${process.env.CLIAAS_ENV_FILE ?? '.env'}: ${names}`
    : fits.length ? `Several people here are called ${called}. Put the e-mail address into CLIAAS_USER.`
      : `Nobody at this desk is called ${called} (CLIAAS_USER). There are: ${names}`);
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
