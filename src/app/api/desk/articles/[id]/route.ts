import { NextResponse, type NextRequest } from 'next/server';
import { ONLY_ADMINS, writeArticle, type ArticleInput } from '@/lib/desk/articles';
import { HOUSE_RULES } from '@/lib/desk/types';
import { may } from '@/lib/rbac';
import { bad, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const missing = () => NextResponse.json({ ok: false, code: 'not_found', error: 'There is no such article.' }, { status: 404 });

export async function PUT(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const input = await readJson<ArticleInput>(request);
  return withDesk(request, 'kb:edit', async (desk, user) => {
    const done = await writeArticle(desk, input ?? {}, { id, mayRule: await may(user, 'automation:edit') });
    if (!done) return missing();
    return typeof done === 'string' ? bad(done) : NextResponse.json({ ok: true, article: done });
  });
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const { id } = await params;
  return withDesk(request, 'kb:edit', async (desk, user) => {
    const article = (await desk.store.library()).find((a) => a.id === id);
    if (!article) return missing();
    if (article.category === HOUSE_RULES && !(await may(user, 'automation:edit'))) return bad(ONLY_ADMINS);
    await desk.store.removeArticle(id);
    return NextResponse.json({ ok: true });
  });
}
