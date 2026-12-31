import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { loadTickets } from '@/lib/data';
import { getPortalEmail } from '@/lib/portal/get-portal-email';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { openWorkspace } from '@/lib/desk/open';
import type { Priority } from '@/lib/desk/types';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const email = getPortalEmail(request);
    if (!email) {
      return NextResponse.json(
        { error: 'Not authenticated. Please sign in to the portal.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const scope = searchParams.get('scope'); // 'org' for organization view
    const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));
    const offset = (page - 1) * limit;

    // Try DB first
    if (process.env.DATABASE_URL) {
      try {
        const { db } = await import('@/db');
        const schema = await import('@/db/schema');
        const { eq, and, inArray, desc, sql } = await import('drizzle-orm');

        // Find the customer by email
        const customerRows = await db
          .select({
            id: schema.customers.id,
            orgId: schema.customers.orgId,
            workspaceId: schema.customers.workspaceId,
            email: schema.customers.email,
          })
          .from(schema.customers)
          .where(eq(schema.customers.email, email))
          .limit(1);

        if (customerRows.length > 0) {
          const customer = customerRows[0];
          let requesterFilter: ReturnType<typeof eq>;

          if (scope === 'org' && customer.orgId) {
            // Get all customer IDs in the same org, scoped to workspace
            const orgCustomerRows = await db
              .select({ id: schema.customers.id })
              .from(schema.customers)
              .where(and(
                eq(schema.customers.orgId, customer.orgId),
                eq(schema.customers.workspaceId, customer.workspaceId),
              ));

            const orgCustomerIds = orgCustomerRows.map((c) => c.id);
            requesterFilter = inArray(schema.tickets.requesterId, orgCustomerIds);
          } else {
            requesterFilter = eq(schema.tickets.requesterId, customer.id);
          }

          // Count total
          const [{ count: total }] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(schema.tickets)
            .where(requesterFilter);

          // Fetch tickets with optional SLA data
          const rows = await db
            .select({
              id: schema.tickets.id,
              subject: schema.tickets.subject,
              status: schema.tickets.status,
              priority: schema.tickets.priority,
              customerEmail: schema.tickets.customerEmail,
              requesterId: schema.tickets.requesterId,
              createdAt: schema.tickets.createdAt,
              updatedAt: schema.tickets.updatedAt,
              slaDueAt: schema.slaEvents.dueAt,
              slaBreachedAt: schema.slaEvents.breachedAt,
            })
            .from(schema.tickets)
            .leftJoin(
              schema.slaEvents,
              eq(schema.tickets.id, schema.slaEvents.ticketId),
            )
            .where(requesterFilter)
            .orderBy(desc(schema.tickets.updatedAt))
            .limit(limit)
            .offset(offset);

          // For org scope, resolve requester emails
          const requesterEmailMap: Record<string, string> = {};
          if (scope === 'org') {
            const requesterIds = [...new Set(rows.map((r) => r.requesterId).filter(Boolean))] as string[];
            if (requesterIds.length > 0) {
              const emailRows = await db
                .select({ id: schema.customers.id, email: schema.customers.email })
                .from(schema.customers)
                .where(inArray(schema.customers.id, requesterIds));
              for (const row of emailRows) {
                if (row.email) requesterEmailMap[row.id] = row.email;
              }
            }
          }

          const tickets = rows.map((row) => ({
            id: row.id,
            subject: row.subject,
            status: row.status,
            priority: row.priority,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            ...(row.slaDueAt && { slaDueAt: row.slaDueAt.toISOString() }),
            ...(row.slaBreachedAt && { slaBreachedAt: row.slaBreachedAt.toISOString() }),
            ...(scope === 'org' && row.requesterId && {
              requesterEmail: requesterEmailMap[row.requesterId],
            }),
          }));

          return NextResponse.json({ tickets, total, page, limit });
        }
      } catch {
        // DB unavailable, fall through
      }
    }

    // JSONL fallback: filter tickets by requester email
    const allTickets = await loadTickets();
    const filtered = allTickets
      .filter((t) => t.requester.toLowerCase() === email.toLowerCase())
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );

    const total = filtered.length;
    const tickets = filtered
      .slice(offset, offset + limit)
      .map((t) => ({
        id: t.id,
        subject: t.subject,
        status: t.status,
        priority: t.priority,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }));

    return NextResponse.json({ tickets, total, page, limit });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to load tickets') },
      { status: 500 }
    );
  }
}

/** Where this customer is known, otherwise the first workspace. Undefined without a database. */
async function workspaceOf(email: string): Promise<string | undefined> {
  if (!process.env.DATABASE_URL) return undefined;
  const [{ db }, schema, { eq }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  const [customer] = await db.select({ workspaceId: schema.customers.workspaceId }).from(schema.customers).where(eq(schema.customers.email, email)).limit(1);
  if (customer) return customer.workspaceId;
  const [first] = await db.select({ id: schema.workspaces.id }).from(schema.workspaces).limit(1);
  if (!first) throw new Error('No workspace configured');
  return first.id;
}

export async function POST(request: NextRequest) {
  try {
    const email = getPortalEmail(request);
    if (!email) {
      return NextResponse.json(
        { error: 'Not authenticated. Please sign in to the portal.' },
        { status: 401 }
      );
    }

    const parsed = await parseJsonBody<{
      subject?: string;
      description?: string;
      priority?: string;
    }>(request);
    if ('error' in parsed) return parsed.error;
    const { subject, description, priority } = parsed.data;

    if (!subject?.trim() || !description?.trim()) {
      return NextResponse.json(
        { error: 'Subject and description are required' },
        { status: 400 }
      );
    }

    const validPriorities = ['low', 'normal', 'high', 'urgent'];
    const ticketPriority = priority && validPriorities.includes(priority) ? priority : 'normal';

    const workspaceId = await workspaceOf(email);
    const desk = await openWorkspace(workspaceId);
    const { ticket } = await desk.create(
      { subject, body: description, requester: { email }, priority: ticketPriority as Priority, channel: 'form' },
      { kind: 'customer', name: email },
    );
    if (workspaceId) {
      const [{ db }, schema] = await Promise.all([import('@/db'), import('@/db/schema')]);
      await db.insert(schema.ticketEvents).values({
        ticketId: ticket.id, workspaceId, eventType: 'opened', toStatus: 'open', actorType: 'customer', actorLabel: email,
      });
    }
    const { id, status, createdAt } = ticket;
    return NextResponse.json({ ticket: { id, subject: ticket.subject, status, priority: ticket.priority, createdAt } }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to create ticket') },
      { status: 500 }
    );
  }
}
