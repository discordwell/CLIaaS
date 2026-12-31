import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';
import { contextOf, runsHere } from '@/lib/desk/rules';
import { evaluateRule, type Rule } from '@/lib/automation/engine';

export const dynamic = 'force-dynamic';

const LOOK_AT = 50;

/** Which of the newest tickets would this rule have caught when they arrived? Changes nothing. */
export async function POST(request: NextRequest) {
  const input = await readJson<Partial<Rule>>(request);
  const rule: Rule = { id: 'try', type: 'trigger', name: 'try', enabled: true, conditions: input?.conditions ?? {}, actions: input?.actions ?? [] };
  if (!runsHere(rule)) return bad('The rule is not complete yet.');
  return withDesk(request, 'automation:view', async (desk) => {
    const newest = (await desk.rows()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, LOOK_AT);
    const threads = await Promise.all(newest.map((t) => desk.store.thread(t.id)));
    // Whether it was a new ticket or a later message does not matter here: the text decides.
    const said = [...(rule.conditions.all ?? [])].find((c) => c.field === 'event')?.value;
    const event = said === 'reply' || said === 'update' ? said : 'create';
    const caught = threads.flatMap((t) => {
      if (!t) return [];
      const texts = t.messages.filter((m) => m.from.kind === 'customer').map((m) => m.body);
      const seen = event === 'create' ? texts.slice(0, 1) : event === 'reply' ? texts.slice(1) : [texts.at(-1) ?? ''];
      return seen.some((text) => evaluateRule(rule, contextOf(t.ticket, event, text)).matched) ? [{ number: t.ticket.number, subject: t.ticket.subject }] : [];
    });
    return NextResponse.json({ of: newest.length, caught });
  });
}
