import { NextResponse, type NextRequest } from 'next/server';
import { articleSeen, publicArticles } from '@/lib/portal/articles';
import { withPortal } from '@/lib/portal/desk';

export const dynamic = 'force-dynamic';

/** GET /api/portal/kb/:idOrSlug — one article for customers, and one view more on its count. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return withPortal(request, async (desk) => {
    const article = (await publicArticles(desk.workspaceId)).find((a) => a.id === id || (!!a.slug && a.slug === id));
    if (!article) return NextResponse.json({ error: 'Article not found' }, { status: 404 });
    await articleSeen(article.id);
    return NextResponse.json({
      article: {
        id: article.id, title: article.title, body: article.body, categoryPath: article.categoryPath, slug: article.slug, locale: article.locale ?? 'en',
        metaTitle: article.metaTitle ?? article.title, metaDescription: article.metaDescription ?? article.body.slice(0, 160).replace(/\n/g, ' '),
        seoKeywords: article.seoKeywords ?? [], helpfulCount: article.helpfulCount ?? 0, notHelpfulCount: article.notHelpfulCount ?? 0, updatedAt: article.updatedAt,
      },
    });
  });
}
