import { NextResponse, type NextRequest } from 'next/server';
import { requirePerm } from '@/lib/rbac';
import { askModel, connectedModel } from '@/lib/ai/agent';
import { takeQuestion } from '@/lib/ai/per-day';
import { getAgentConfig, getResolutionStats } from '@/lib/ai/store';
import { bad, readJson, withDesk } from '@/lib/desk/http';
import { nearestArticles } from '@/lib/desk/draft-articles';

export const dynamic = 'force-dynamic';

/** Which model is connected, how it is set up, and what became of its drafts. */
export async function GET(request: NextRequest) {
  const auth = await requirePerm(request, 'automation:view');
  if ('error' in auth) return auth.error;
  const { workspaceId } = auth.user;
  const [config, stats] = await Promise.all([getAgentConfig(workspaceId), getResolutionStats(workspaceId)]);
  const model = connectedModel(config);
  return NextResponse.json({ config, model: model && { provider: model.provider, name: model.name, model: model.model }, stats });
}

/** What would the model answer? Nothing is written. */
export async function POST(request: NextRequest) {
  const ticketId = (await readJson<{ ticketId?: string }>(request))?.ticketId;
  if (!ticketId) return bad('ticketId is required');
  return withDesk(request, 'automation:edit', async (desk) => {
    const thread = await desk.thread(ticketId);
    if (!thread) return NextResponse.json({ error: `Ticket "${ticketId}" not found` }, { status: 404 });
    const model = connectedModel(await getAgentConfig(desk.options.workspaceId ?? 'demo-workspace'));
    if (!model) return NextResponse.json({ error: 'No model is connected. Set ANTHROPIC_API_KEY, OPENAI_API_KEY or OPENCLAW_BASE_URL.' }, { status: 503 });
    if (!takeQuestion()) return NextResponse.json({ error: 'The model has answered as often as it may today.' }, { status: 429 });
    try {
      return NextResponse.json({ result: await askModel(model, thread, nearestArticles(thread, await desk.articles(), 12)) });
    } catch (err) {
      return NextResponse.json({ error: `${model.name} gave no answer: ${err instanceof Error ? err.message : err}` }, { status: 502 });
    }
  });
}
