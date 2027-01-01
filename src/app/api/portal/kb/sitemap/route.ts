import { NextResponse, type NextRequest } from 'next/server';
import { linkBase, urlOf } from '@/lib/auth/url';
import { publicArticles } from '@/lib/portal/articles';
import { withPortal } from '@/lib/portal/desk';

export const dynamic = 'force-dynamic';

const inXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** GET /api/portal/kb/sitemap?desk=... — the articles of one desk for search engines. */
export const GET = (request: NextRequest): Promise<Response> => withPortal(request, async (desk) => {
  const base = (desk.workspaceId && (await linkBase(desk.workspaceId))) || urlOf(request) || '';
  const urls = (await publicArticles(desk.workspaceId)).map((a) => `  <url><loc>${inXml(`${base}/portal/${desk.slug}/kb/${encodeURIComponent(a.slug || a.id)}`)}</loc>${a.updatedAt ? `<lastmod>${a.updatedAt.split('T')[0]}</lastmod>` : ''}</url>`);
  return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600, s-maxage=3600' },
  });
});
