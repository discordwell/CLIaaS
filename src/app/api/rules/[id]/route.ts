import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';
import { runsHere } from '@/lib/desk/rules';
import type { Rule } from '@/lib/automation/engine';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const missing = () => NextResponse.json({ error: 'There is no such rule.' }, { status: 404 });

export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params;
  return withDesk(request, 'automation:view', async (desk) => {
    const rule = (await desk.store.rules()).find((r) => r.id === id);
    return rule ? NextResponse.json({ rule }) : missing();
  });
}

export async function PATCH(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const input = await readJson<Partial<Rule>>(request);
  if (!input) return bad('Say what to change.');
  return withDesk(request, 'automation:edit', async (desk) => {
    const known = (await desk.store.rules()).find((r) => r.id === id);
    if (!known) return missing();
    const { name, enabled, conditions, actions } = input;
    const rule: Rule = {
      ...known, ...(name?.trim() ? { name: name.trim() } : {}), ...(enabled !== undefined ? { enabled } : {}),
      ...(conditions ? { conditions } : {}), ...(actions ? { actions } : {}),
    };
    if (rule.enabled && !runsHere(rule)) return bad('This rule would never run: it needs a condition and an action that this desk knows.');
    await desk.store.saveRule(rule);
    return NextResponse.json({ rule });
  });
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const { id } = await params;
  return withDesk(request, 'automation:edit', async (desk) => {
    if (!(await desk.store.rules()).some((r) => r.id === id)) return missing();
    await desk.store.removeRule(id);
    return NextResponse.json({ ok: true });
  });
}
