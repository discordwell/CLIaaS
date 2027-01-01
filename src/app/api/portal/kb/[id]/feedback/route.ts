import { NextResponse, type NextRequest } from 'next/server';
import { parseJsonBody } from '@/lib/parse-json-body';
import { publicArticles } from '@/lib/portal/articles';
import { withPortal } from '@/lib/portal/desk';
import { getClientIp } from '@/lib/security/client-ip';
import { checkRateLimit } from '@/lib/security/rate-limiter';
import { tryDb } from '@/lib/store-helpers';

export const dynamic = 'force-dynamic';

/** POST /api/portal/kb/:idOrSlug/feedback — did this article help? Anybody may say so, once per article and hour. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const parsed = await parseJsonBody<{ helpful?: boolean; comment?: string; sessionId?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const { helpful, comment, sessionId } = parsed.data;
  if (typeof helpful !== 'boolean') return NextResponse.json({ error: 'helpful (boolean) is required' }, { status: 400 });

  return withPortal(request, async (desk) => {
    const article = (await publicArticles(desk.workspaceId)).find((a) => a.id === id || (!!a.slug && a.slug === id));
    if (!article) return NextResponse.json({ error: 'Article not found' }, { status: 404 });
    const conn = await tryDb();
    if (conn && checkRateLimit(`helpful:${article.id}:${getClientIp(request)}`, { windowMs: 3_600_000, maxRequests: 1 }).allowed) {
      const { eq, sql } = await import('drizzle-orm');
      const { kbArticles: a, kbArticleFeedback } = conn.schema;
      await conn.db.transaction(async (tx) => {
        await tx.insert(kbArticleFeedback).values({
          articleId: article.id, helpful, comment: typeof comment === 'string' ? comment.slice(0, 5_000) : null, sessionId: typeof sessionId === 'string' ? sessionId.slice(0, 100) : null,
        } as typeof kbArticleFeedback.$inferInsert);
        await tx.update(a).set(helpful ? { helpfulCount: sql`coalesce(${a.helpfulCount}, 0) + 1` } : { notHelpfulCount: sql`coalesce(${a.notHelpfulCount}, 0) + 1` }).where(eq(a.id, article.id));
      });
    }
    return NextResponse.json({ ok: true, helpful });
  });
}
