import type { NextRequest } from 'next/server';
import { decide } from '@/lib/ai/decide';
import { readJson } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** `{ body }` sends an edited text. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const input = await readJson<{ body?: string }>(request);
  return decide(request, (await params).id, { type: 'approve', body: input?.body });
}
