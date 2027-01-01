import { accountsAt, sameAddress } from './account';
import { freeSlug } from '../portal/slug';
import { timeZoneOf } from '../time-zone';

export interface CreateAccountResult {
  user: { id: string; email: string; name: string; role: string };
  workspaceId: string;
  tenantId: string;
}

/**
 * Sign-up always makes a desk of one's own. Nobody gets into an existing one
 * because of the domain of their address: an address that is only typed proves
 * nothing, and the companies on a desk are mostly its customers. Teammates come
 * in by invitation (link.ts).
 */
export async function signUp(input: {
  email: string;
  name: string;
  workspaceName: string;
  passwordHash: string | null;
  /** How this browser reached the program. */
  url?: string;
  /** Where they are: the desk tells customers the time of there. */
  timeZone?: unknown;
}): Promise<CreateAccountResult> {
  const workspaceName = input.workspaceName.trim();
  if (!workspaceName) throw new Error('What is your company called?');
  const email = sameAddress(input.email);
  // Somebody invited or imported by another company has no account of their own yet.
  if ((await accountsAt(email)).some((a) => a.status === 'active' && (a.passwordHash || a.role === 'owner'))) {
    throw new AccountExistsError('There is an account with this address already. Sign in.');
  }
  const [{ db }, schema] = await Promise.all([import('@/db'), import('@/db/schema')]);
  return db.transaction(async (tx) => {
    const slug = await freeSlug(tx, workspaceName);
    // A tenant's name is unique and nobody sees it. Never just what was typed: a sync from the command line finds its desk by that name.
    const [tenant] = await tx.insert(schema.tenants).values({ name: `desk ${slug}`, plan: 'byoc' }).returning({ id: schema.tenants.id });
    const [workspace] = await tx.insert(schema.workspaces)
      .values({ tenantId: tenant.id, name: workspaceName, slug, url: input.url, timezone: timeZoneOf(input.timeZone) ?? undefined })
      .returning({ id: schema.workspaces.id });
    const [user] = await tx.insert(schema.users).values({
      tenantId: tenant.id, workspaceId: workspace.id, email, passwordHash: input.passwordHash, name: input.name.trim(), role: 'owner', status: 'active',
    }).returning({ id: schema.users.id, name: schema.users.name, role: schema.users.role });
    return { user: { ...user, email }, workspaceId: workspace.id, tenantId: tenant.id };
  });
}

export class AccountExistsError extends Error {}
