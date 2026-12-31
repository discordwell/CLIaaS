import { NextResponse, type NextRequest } from 'next/server';
import { withDesk } from '@/lib/desk/http';
import { samePerson } from '@/lib/desk/plan';

export const dynamic = 'force-dynamic';

const DAYS = 7;

export interface News {
  id: string;
  at: string;
  who: string;
  agent: boolean;
  /** `handoff`: an agent stopped. `assign`: somebody gave it to you. */
  what: 'handoff' | 'assign';
  why?: string;
  number: string;
  subject: string;
}

/** What waits for the person who asks: an agent handed over, or a teammate gave them a ticket. */
export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => {
    const [rows, { events }] = await Promise.all([desk.rows(), desk.store.activity(new Date(Date.now() - DAYS * 86_400_000))]);
    const ticket = new Map(rows.map((r) => [r.id, r]));
    const news = events.flatMap((e): News[] => {
      const row = ticket.get(e.ticketId);
      if (!row || samePerson(e.actor, desk.me)) return [];
      // Only while it is still so: what has been dealt with is no news.
      const what = e.type === 'handoff' && row.handoff?.at === e.at ? 'handoff'
        : e.type === 'assign' && e.to === desk.me.name && samePerson(row.assignee, desk.me) ? 'assign' : null;
      return what ? [{ id: e.id, at: e.at, who: e.actor.name, agent: e.actor.kind === 'agent', what, why: e.why, number: row.number, subject: row.subject }] : [];
    });
    return NextResponse.json({ news: news.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 20) });
  });
}
