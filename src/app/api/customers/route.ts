import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { loadCustomers, loadOrganizations } from '@/lib/data';
import { searchable, searchWords } from '@/lib/desk/searchable';
import { requirePerm } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requirePerm(request, 'customers:view');
  if ('error' in auth) return auth.error;

  const { searchParams } = new URL(request.url);
  const words = searchWords(searchParams.get('q') ?? '');
  const source = searchParams.get('source');

  let customers = await loadCustomers();
  const organizations = await loadOrganizations();

  if (source) {
    customers = customers.filter(c => c.source === source);
  }

  if (words.length) {
    customers = customers.filter(c => {
      const text = searchable(`${c.name ?? ''}\n${c.email ?? ''}`);
      return words.every(w => text.includes(w));
    });
  }

  return NextResponse.json({ customers, organizations });
}
