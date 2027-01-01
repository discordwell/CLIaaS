import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { type ConnectorName, getAuth } from '@/lib/connector-auth';
import { zendeskCreateTicket } from '@cli/connectors/zendesk';
import { helpcrunchCreateChat } from '@cli/connectors/helpcrunch';
import { freshdeskCreateTicket } from '@cli/connectors/freshdesk';
import { grooveCreateTicket } from '@cli/connectors/groove';
import { ticketCreated } from '@/lib/events';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { requirePerm } from '@/lib/rbac';
import { withDesk } from '@/lib/desk/http';
import type { Priority } from '@/lib/desk/types';
import { holdsConnectors } from '@/lib/workspace-in-hand';
import { checkQuota, incrementUsage } from '@/lib/billing/usage';

export async function POST(request: NextRequest) {
  const authResult = await requirePerm(request, 'tickets:create');
  if ('error' in authResult) return authResult.error;

  // Quota enforcement: check ticket creation limit
  const tenantId = authResult.user.tenantId;
  if (tenantId) {
    const quota = await checkQuota(tenantId, 'ticket');
    if (!quota.allowed) {
      return NextResponse.json(
        { error: 'Ticket quota exceeded', current: quota.current, limit: quota.limit },
        { status: 429 },
      );
    }
  }

  const parsed = await parseJsonBody<{
    source?: ConnectorName;
    subject?: string;
    message: string;
    priority?: string;
    to?: string; // email for Groove, customer ID for HelpCrunch
  }>(request);
  if ('error' in parsed) return parsed.error;
  const { source, subject, message, priority, to } = parsed.data;

  // No other helpdesk named: the ticket begins here.
  if (!source) {
    if (!message?.trim()) return NextResponse.json({ error: 'message is required' }, { status: 400 });
    return withDesk(request, 'tickets:create', async (desk) => {
      const { ticket } = await desk.create({
        subject: subject?.trim() || message.trim().split('\n', 1)[0].slice(0, 120), body: message, priority: priority as Priority | undefined,
        requester: to?.includes('@') ? { email: to } : { name: to },
      });
      if (tenantId) void incrementUsage(tenantId, 'ticket').catch(() => {});
      return NextResponse.json({ status: 'ok', id: ticket.id, number: ticket.number });
    });
  }

  const VALID_SOURCES = ['zendesk', 'helpcrunch', 'freshdesk', 'groove'];

  if (!message?.trim()) {
    return NextResponse.json({ error: 'message is required' }, { status: 400 });
  }
  if (!VALID_SOURCES.includes(source)) {
    return NextResponse.json({ error: `Invalid source: ${source}` }, { status: 400 });
  }

  const auth = (await holdsConnectors(authResult.user.workspaceId)) ? getAuth(source) : null;
  if (!auth) {
    return NextResponse.json({ error: `${source} not configured` }, { status: 400 });
  }

  try {
    let result: Record<string, unknown> = {};

    switch (source) {
      case 'zendesk':
        result = await zendeskCreateTicket(
          auth as Parameters<typeof zendeskCreateTicket>[0],
          subject ?? 'New ticket',
          message,
          priority ? { priority } : undefined,
        );
        break;
      case 'helpcrunch': {
        const customerId = to ? parseInt(to, 10) : 0;
        if (!customerId) {
          return NextResponse.json({ error: 'HelpCrunch requires a customer ID (to)' }, { status: 400 });
        }
        result = await helpcrunchCreateChat(
          auth as Parameters<typeof helpcrunchCreateChat>[0],
          customerId,
          message,
        );
        break;
      }
      case 'freshdesk':
        result = await freshdeskCreateTicket(
          auth as Parameters<typeof freshdeskCreateTicket>[0],
          subject ?? 'New ticket',
          message,
          priority ? { priority: parseInt(priority, 10) } : undefined,
        );
        break;
      case 'groove':
        if (!to) {
          return NextResponse.json({ error: 'Groove requires a recipient email (to)' }, { status: 400 });
        }
        result = await grooveCreateTicket(
          auth as Parameters<typeof grooveCreateTicket>[0],
          to,
          message,
          subject ? { subject } : undefined,
        );
        break;
    }

    ticketCreated({ source, subject, ...result });
    // Fire-and-forget usage increment
    if (tenantId) {
      void incrementUsage(tenantId, 'ticket').catch(() => {});
    }
    return NextResponse.json({ status: 'ok', ...result });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Create failed') },
      { status: 500 },
    );
  }
}
