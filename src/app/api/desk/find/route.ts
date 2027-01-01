import { NextResponse, type NextRequest } from 'next/server';
import { customerRef } from '@/lib/desk/customers';
import { withDesk } from '@/lib/desk/http';
import { searchable, searchWords } from '@/lib/desk/searchable';

export const dynamic = 'force-dynamic';

export interface Found {
  tickets: Array<{ number: string; subject: string; who: string }>;
  customers: Array<{ ref: string; id?: string; name: string; email?: string; phone?: string; company?: string }>;
  articles: Array<{ id: string; title: string; category: string }>;
}

/** For Ctrl K: a few of each kind, titles before texts. */
export async function GET(request: NextRequest) {
  const words = searchWords(request.nextUrl.searchParams.get('q') ?? '').slice(0, 8);
  const none: Found = { tickets: [], customers: [], articles: [] };
  if (!words.length) return NextResponse.json(none);
  const has = (...parts: Array<string | undefined>) => {
    const text = searchable(parts.join('\n'));
    return words.every((w) => text.includes(w));
  };
  /** Called exactly so: first, or five others of the name could hide them. */
  const named = (c: { name: string }) => c.name.toLowerCase().split(/\s+/).join(' ') === words.join(' ');
  return withDesk(request, 'tickets:view', async (desk) => {
    const [rows, customers, articles] = await Promise.all([desk.rows(), desk.store.customers(), desk.store.library()]);
    const titled = articles.filter((a) => has(a.title, a.category));
    return NextResponse.json({
      tickets: rows.filter((t) => has(t.number, t.subject, t.requester.name, t.requester.email, t.requester.company, ...t.tags))
        .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1)).slice(0, 7).map((t) => ({ number: t.number, subject: t.subject, who: t.requester.name })),
      customers: customers.filter((c) => has(c.name, c.email, c.phone, c.company)).sort((a, b) => Number(named(b)) - Number(named(a))).slice(0, 5)
        .map((c) => ({ ref: customerRef(c), id: c.id, name: c.name, email: c.email, phone: c.phone, company: c.company })),
      articles: [...titled, ...articles.filter((a) => !titled.includes(a) && has(a.title, a.body))].slice(0, 5).map(({ id, title, category }) => ({ id, title, category })),
    } satisfies Found);
  });
}
