import { NextResponse, type NextRequest } from 'next/server';
import { writeArticle, type ArticleInput } from '@/lib/desk/articles';
import { bad, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => NextResponse.json({ articles: await desk.articles() }));
}

export async function POST(request: NextRequest) {
  const input = await readJson<ArticleInput>(request);
  return withDesk(request, 'kb:edit', async (desk) => {
    const done = await writeArticle(desk, input ?? {});
    return typeof done === 'object' && done ? NextResponse.json({ ok: true, article: done }, { status: 201 }) : bad(done ?? '');
  });
}
