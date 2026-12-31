import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';
import { newId } from '@/lib/desk/plan';
import { runsHere } from '@/lib/desk/rules';
import type { Rule } from '@/lib/automation/engine';

export const dynamic = 'force-dynamic';

/** `runs: false`: came with an import and says things this desk does not know. */
export async function GET(request: NextRequest) {
  return withDesk(request, 'automation:view', async (desk) => {
    const [rules, { events }] = await Promise.all([desk.store.rules(), desk.store.activity(new Date(Date.now() - 30 * 86_400_000))]);
    const type = request.nextUrl.searchParams.get('type');
    return NextResponse.json({
      rules: rules.filter((r) => !type || r.type === type).map((r) => {
        // One run can leave several lines on a ticket, all of the same moment.
        const runs = new Set(events.filter((e) => e.actor.kind === 'rule' && e.actor.id === r.id).map((e) => `${e.ticketId} ${e.at}`));
        return { ...r, runs: runsHere(r), ranIn30Days: runs.size };
      }),
    });
  });
}

export async function POST(request: NextRequest) {
  const input = await readJson<Partial<Rule>>(request);
  if (!input?.name?.trim()) return bad('The rule needs a name.');
  return withDesk(request, 'automation:edit', async (desk) => {
    const rule: Rule = {
      id: newId(), type: input.type ?? 'trigger', name: input.name!.trim(), enabled: input.enabled ?? true,
      conditions: input.conditions ?? {}, actions: input.actions ?? [],
    };
    if (!runsHere(rule)) return bad('This rule would never run: it needs a condition and an action that this desk knows.');
    await desk.store.saveRule(rule);
    return NextResponse.json({ rule }, { status: 201 });
  });
}
