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
  /** `handoff`: an agent stopped. `assign`: somebody gave it to you. `mention`: a note names you. */
  what: 'handoff' | 'assign' | 'mention';
  why?: string;
  number: string;
  subject: string;
}

async function mentionsOf(userId: string) {
  const [{ getDb }, { notifications: n }, { and, eq, gte }] = await Promise.all([import('@/db'), import('@/db/schema'), import('drizzle-orm')]);
  return (await getDb()?.select({ id: n.id, at: n.createdAt, title: n.title, body: n.body, ticketId: n.resourceId }).from(n)
    .where(and(eq(n.userId, userId), eq(n.type, 'mention'), gte(n.createdAt, new Date(Date.now() - DAYS * 86_400_000))))) ?? [];
}

/** What waits for the person who asks: an agent handed over, a teammate gave them a ticket or named them in a note. */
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
    if (desk.options.workspaceId && desk.me.id) {
      for (const m of await mentionsOf(desk.me.id)) {
        const row = ticket.get(m.ticketId ?? '');
        if (row) news.push({ id: m.id, at: m.at.toISOString(), who: m.title.replace(/ mentioned you$/, ''), agent: false, what: 'mention', why: m.body ?? undefined, number: row.number, subject: row.subject });
      }
    }
    return NextResponse.json({ news: news.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 20) });
  });
}
