import { NextResponse, type NextRequest } from 'next/server';
import { writeArticle, type ArticleInput } from '@/lib/desk/articles';
import { bad, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const missing = () => NextResponse.json({ ok: false, code: 'not_found', error: 'There is no such article.' }, { status: 404 });

export async function PUT(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const input = await readJson<ArticleInput>(request);
  return withDesk(request, 'kb:edit', async (desk) => {
    const done = await writeArticle(desk, input ?? {}, id);
    if (!done) return missing();
    return typeof done === 'string' ? bad(done) : NextResponse.json({ ok: true, article: done });
  });
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const { id } = await params;
  return withDesk(request, 'kb:edit', async (desk) => {
    if (!(await desk.store.library()).some((a) => a.id === id)) return missing();
    await desk.store.removeArticle(id);
    return NextResponse.json({ ok: true });
  });
}
