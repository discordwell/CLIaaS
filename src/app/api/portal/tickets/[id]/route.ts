import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { loadTickets, loadMessages } from '@/lib/data';
import { getPortalEmail } from '@/lib/portal/get-portal-email';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { openWorkspace } from '@/lib/desk/open';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const email = getPortalEmail(request);
    if (!email) {
      return NextResponse.json(
        { error: 'Not authenticated. Please sign in to the portal.' },
        { status: 401 }
      );
    }

    const { id } = await params;

    // Try DB
    if (process.env.DATABASE_URL) {
      try {
        const { db } = await import('@/db');
        const schema = await import('@/db/schema');
        const { eq, and } = await import('drizzle-orm');

        // Find customer
        const customers = await db
          .select({ id: schema.customers.id })
          .from(schema.customers)
          .where(eq(schema.customers.email, email))
          .limit(1);

        if (customers.length > 0) {
          const customerId = customers[0].id;

          // Fetch ticket ensuring it belongs to the customer
          const ticketRows = await db
            .select({
              id: schema.tickets.id,
              subject: schema.tickets.subject,
              status: schema.tickets.status,
              priority: schema.tickets.priority,
              createdAt: schema.tickets.createdAt,
              updatedAt: schema.tickets.updatedAt,
            })
            .from(schema.tickets)
            .where(
              and(
                eq(schema.tickets.id, id),
                eq(schema.tickets.requesterId, customerId)
              )
            )
            .limit(1);

          if (ticketRows.length === 0) {
            return NextResponse.json(
              { error: 'Ticket not found' },
              { status: 404 }
            );
          }

          const ticket = ticketRows[0];

          // Load messages (only public ones for portal)
          const messageRows = await db
            .select({
              id: schema.messages.id,
              body: schema.messages.body,
              authorType: schema.messages.authorType,
              authorId: schema.messages.authorId,
              visibility: schema.messages.visibility,
              createdAt: schema.messages.createdAt,
            })
            .from(schema.messages)
            .innerJoin(
              schema.conversations,
              eq(schema.conversations.id, schema.messages.conversationId)
            )
            .where(
              and(
                eq(schema.conversations.ticketId, id),
                eq(schema.messages.visibility, 'public'),
                eq(schema.conversations.kind, 'primary')
              )
            )
            .orderBy(schema.messages.createdAt);

          const messages = messageRows.map((m) => ({
            id: m.id,
            body: m.body,
            authorType: m.authorType,
            isCustomer: m.authorType === 'customer',
            createdAt: m.createdAt.toISOString(),
          }));

          // Load ticket events
          const eventRows = await db
            .select({
              id: schema.ticketEvents.id,
              eventType: schema.ticketEvents.eventType,
              fromStatus: schema.ticketEvents.fromStatus,
              toStatus: schema.ticketEvents.toStatus,
              actorType: schema.ticketEvents.actorType,
              actorLabel: schema.ticketEvents.actorLabel,
              note: schema.ticketEvents.note,
              createdAt: schema.ticketEvents.createdAt,
            })
            .from(schema.ticketEvents)
            .where(eq(schema.ticketEvents.ticketId, id))
            .orderBy(schema.ticketEvents.createdAt);

          const events = eventRows.map((e) => ({
            id: e.id,
            eventType: e.eventType,
            fromStatus: e.fromStatus,
            toStatus: e.toStatus,
            actorType: e.actorType,
            actorLabel: e.actorLabel,
            note: e.note,
            createdAt: e.createdAt.toISOString(),
          }));

          return NextResponse.json({
            ticket: {
              id: ticket.id,
              subject: ticket.subject,
              status: ticket.status,
              priority: ticket.priority,
              createdAt: ticket.createdAt.toISOString(),
              updatedAt: ticket.updatedAt.toISOString(),
            },
            messages,
            events,
          });
        }
      } catch {
        // DB unavailable, fall through
      }
    }

    // JSONL fallback
    const allTickets = await loadTickets();
    const ticket = allTickets.find(
      (t) =>
        (t.id === id || t.externalId === id) &&
        t.requester.toLowerCase() === email.toLowerCase()
    );

    if (!ticket) {
      return NextResponse.json(
        { error: 'Ticket not found' },
        { status: 404 }
      );
    }

    const allMessages = await loadMessages(ticket.id);
    // Only show public messages to customers
    const messages = allMessages
      .filter((m) => m.type !== 'note')
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      )
      .map((m) => ({
        id: m.id,
        body: m.body,
        authorType: m.type === 'system' ? 'system' : 'agent',
        isCustomer: m.author.toLowerCase() === email.toLowerCase(),
        createdAt: m.createdAt,
      }));

    return NextResponse.json({
      ticket: {
        id: ticket.id,
        subject: ticket.subject,
        status: ticket.status,
        priority: ticket.priority,
        createdAt: ticket.createdAt,
        updatedAt: ticket.updatedAt,
      },
      messages,
      events: [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to load ticket') },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const email = getPortalEmail(request);
    if (!email) {
      return NextResponse.json(
        { error: 'Not authenticated. Please sign in to the portal.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const parsed = await parseJsonBody<{ message?: string }>(request);
    if ('error' in parsed) return parsed.error;
    const { message } = parsed.data;

    if (!message?.trim()) {
      return NextResponse.json(
        { error: 'Message is required' },
        { status: 400 }
      );
    }

    // Try DB
    if (process.env.DATABASE_URL) {
      try {
        const { db } = await import('@/db');
        const schema = await import('@/db/schema');
        const { eq, and } = await import('drizzle-orm');

        // Verify customer owns this ticket
        const customers = await db
          .select({ id: schema.customers.id })
          .from(schema.customers)
          .where(eq(schema.customers.email, email))
          .limit(1);

        if (customers.length === 0) {
          return NextResponse.json(
            { error: 'Customer not found' },
            { status: 404 }
          );
        }

        const customerId = customers[0].id;

        const ticketRows = await db
          .select({ id: schema.tickets.id, status: schema.tickets.status, workspaceId: schema.tickets.workspaceId })
          .from(schema.tickets)
          .where(
            and(
              eq(schema.tickets.id, id),
              eq(schema.tickets.requesterId, customerId)
            )
          )
          .limit(1);

        if (ticketRows.length === 0) {
          return NextResponse.json(
            { error: 'Ticket not found' },
            { status: 404 }
          );
        }

        const desk = await openWorkspace(ticketRows[0].workspaceId);
        const newMessage = (await desk.receive(id, message))!.messages.at(-1)!;

        // Record replied event
        const ticketData = ticketRows[0];
        await db.insert(schema.ticketEvents).values({
          ticketId: id,
          workspaceId: ticketData.workspaceId,
          eventType: 'replied' as const,
          actorType: 'customer' as const,
          actorLabel: email,
        });

        const oldStatus = ticketData.status;
        if (oldStatus === 'solved' || oldStatus === 'closed') {
          await db.insert(schema.ticketEvents).values({
            ticketId: id,
            workspaceId: ticketData.workspaceId,
            eventType: 'reopened' as const,
            fromStatus: oldStatus,
            toStatus: 'open',
            actorType: 'customer' as const,
            actorLabel: email,
          });
        }

        return NextResponse.json({
          message: {
            id: newMessage.id,
            body: newMessage.body,
            createdAt: newMessage.at,
          },
        });
      } catch (err) {
        return NextResponse.json({ error: safeErrorMessage(err, 'Failed to add reply') }, { status: 500 });
      }
    }

    const desk = await openWorkspace();
    const requester = (await desk.thread(id))?.ticket.requester.email;
    if (requester?.toLowerCase() !== email.toLowerCase()) return NextResponse.json({ error: 'Ticket not found' }, { status: 404 });
    const { id: messageId, body, at } = (await desk.receive(id, message))!.messages.at(-1)!;
    return NextResponse.json({ message: { id: messageId, body, createdAt: at } });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to add reply') },
      { status: 500 }
    );
  }
}
