import { NextResponse, type NextRequest } from 'next/server';
import { publicArticles } from '@/lib/portal/articles';
import { withPortal } from '@/lib/portal/desk';

export const dynamic = 'force-dynamic';

const AT_MOST = 200;

/** The articles a customer may read: `q` searches, `category`, `locale` and `brandId` narrow. */
export const GET = (request: NextRequest): Promise<Response> => withPortal(request, async (desk) => {
  const query = request.nextUrl.searchParams;
  const words = (query.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const [category, locale, brandId] = [query.get('category')?.toLowerCase(), query.get('locale'), query.get('brandId')];

  const all = (await publicArticles(desk.workspaceId)).filter((a) => (!locale || !a.locale || a.locale === locale) && (!brandId || a.brandId === brandId));
  const found = all
    .filter((a) => !category || a.categoryPath.some((c) => c.toLowerCase() === category))
    .filter((a) => { const text = [a.title, a.body, ...a.categoryPath].join('\n').toLowerCase(); return words.every((word) => text.includes(word)); });
  return NextResponse.json({
    articles: found.slice(0, AT_MOST).map((a) => ({
      id: a.id, title: a.title, body: a.body, categoryPath: a.categoryPath, locale: a.locale ?? 'en', slug: a.slug,
      snippet: a.body.slice(0, 200) + (a.body.length > 200 ? '...' : ''),
    })),
    categories: [...new Set(all.map((a) => a.categoryPath[0]).filter(Boolean))].sort(),
    total: found.length,
  });
});
