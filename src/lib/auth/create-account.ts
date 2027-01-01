import { eq } from 'drizzle-orm';
import { isPersonalEmail, extractDomain } from './personal-domains';

export interface CreateAccountInput {
  email: string;
  name: string;
  workspaceName: string;
  passwordHash: string | null;
}

export interface CreateAccountResult {
  user: { id: string; email: string; name: string; role: string };
  workspaceId: string;
  tenantId: string;
}

/**
 * Create a tenant, workspace, and owner user in a single transaction.
 * Used by both email signup and Google OAuth signup.
 */
export async function createAccount(input: CreateAccountInput): Promise<CreateAccountResult> {
  const { db } = await import('@/db');
  const schema = await import('@/db/schema');

  // Check if email already exists
  const existing = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, input.email))
    .limit(1);

  if (existing.length > 0) {
    throw new AccountExistsError('An account with this email already exists');
  }

  return db.transaction(async (tx) => {
    const plan = 'byoc';
    // Names are unique across all desks. The second "support" is "support 2", and nobody is turned away.
    let name = input.workspaceName;
    let tenant: { id: string } | undefined;
    for (let n = 2; !tenant; n++) {
      [tenant] = await tx.insert(schema.tenants).values({ name, plan }).onConflictDoNothing().returning({ id: schema.tenants.id });
      if (!tenant) name = `${input.workspaceName} ${n}`;
    }

    const [workspace] = await tx
      .insert(schema.workspaces)
      .values({ tenantId: tenant.id, name })
      .returning({ id: schema.workspaces.id });

    const [user] = await tx
      .insert(schema.users)
      .values({
        tenantId: tenant.id,
        workspaceId: workspace.id,
        email: input.email,
        passwordHash: input.passwordHash,
        name: input.name,
        role: 'owner',
        status: 'active',
      })
      .returning({
        id: schema.users.id,
        email: schema.users.email,
        name: schema.users.name,
        role: schema.users.role,
      });

    // For work emails, create an organization record with this domain
    const domain = extractDomain(input.email);
    if (domain && !isPersonalEmail(input.email)) {
      await tx
        .insert(schema.organizations)
        .values({
          workspaceId: workspace.id,
          name: domain.split('.')[0], // e.g. "acme" from "acme.com"
          domains: [domain],
        });
    }

    return {
      user: { id: user.id, email: user.email ?? input.email, name: user.name ?? input.name, role: user.role },
      workspaceId: workspace.id,
      tenantId: tenant.id,
    };
  });
}

/**
 * Sign-up always makes a desk of one's own. Nobody gets into an existing one
 * because of the domain of their address: an address that is only typed proves
 * nothing, and the companies on a desk are mostly its customers. Teammates come
 * in by invitation (invite.ts).
 */
export async function signUp(input: {
  email: string;
  name: string;
  workspaceName?: string;
  passwordHash: string | null;
}): Promise<CreateAccountResult> {
  const workspaceName = input.workspaceName?.trim() || (isPersonalEmail(input.email) ? '' : extractDomain(input.email)?.split('.')[0]);
  if (!workspaceName) throw new Error('Workspace name is required for personal email addresses');
  return createAccount({ ...input, workspaceName });
}

export class AccountExistsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountExistsError';
  }
}
