import { NextResponse, type NextRequest } from 'next/server';
import { withDesk } from '@/lib/desk/http';
import { samePerson } from '@/lib/desk/plan';
import type { DeskEvent, DeskRow } from '@/lib/desk/types';
import { isUnhappy } from '@/lib/portal/rating-words';

export const dynamic = 'force-dynamic';

const DAYS = 7;

export interface News {
  id: string;
  at: string;
  who: string;
  agent: boolean;
  /** `handoff`: an agent stopped. `assign`: somebody gave it to you. `mention`: a note names you. `rated`: a customer is not happy. */
  what: 'handoff' | 'assign' | 'mention' | 'rated';
  why?: string;
  number: string;
  subject: string;
}

async function mentionsOf(userId: string) {
  const [{ getDb }, { notifications: n }, { and, eq, gte }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  return (await getDb()?.select({ id: n.id, at: n.createdAt, title: n.title, body: n.body, ticketId: n.resourceId }).from(n)
    .where(and(eq(n.userId, userId), eq(n.type, 'mention'), gte(n.createdAt, new Date(Date.now() - DAYS * 86_400_000))))) ?? [];
}

/** What waits for the person who asks: an agent handed over, a teammate gave them a ticket or named them in a note, a customer was not happy. */
export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => {
    const [rows, { events }, people] = await Promise.all([desk.rows(), desk.store.activity(new Date(Date.now() - DAYS * 86_400_000)), desk.store.people()]);
    const ticket = new Map(rows.map((r) => [r.id, r]));
    /** Nobody has written on it since, and it is for whoever has the ticket, or for everybody. */
    const unhappy = (e: DeskEvent, row: DeskRow): boolean => e.type === 'rated' && isUnhappy(e.to)
      && !events.some((x) => x.ticketId === e.ticketId && x.at > e.at && (x.type === 'rated' || (['reply', 'approve', 'note'].includes(x.type) && x.actor.kind !== 'customer')))
      && (samePerson(row.assignee, desk.me) || row.assignee?.kind !== 'person' || !people.some((p) => samePerson(p, row.assignee)));
    const news = events.flatMap((e): News[] => {
      const row = ticket.get(e.ticketId);
      if (!row || samePerson(e.actor, desk.me)) return [];
      // Only while it is still so: what has been dealt with is no news.
      const what = e.type === 'handoff' && row.handoff?.at === e.at ? 'handoff'
        : e.type === 'assign' && e.to === desk.me.name && samePerson(row.assignee, desk.me) ? 'assign'
          : unhappy(e, row) ? 'rated' : null;
      return what ? [{ id: e.id, at: e.at, who: e.actor.name, agent: e.actor.kind === 'agent', what, why: e.why, number: row.number, subject: row.subject }] : [];
    });
    if (desk.options.workspaceId && desk.me.id) {
      for (const m of await mentionsOf(desk.me.id)) {
        const row = ticket.get(m.ticketId ?? '');
        if (row) news.push({ id: m.id, at: m.at.toISOString(), who: m.title.replace(/ mentioned you$/, ''), agent: false, what: 'mention', why: m.body ?? undefined, number: row.number, subject: row.subject });
      }
    }
    return NextResponse.json({ news: news.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 20) });
  });
}
