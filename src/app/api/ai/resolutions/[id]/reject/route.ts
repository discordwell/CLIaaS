import type { NextRequest } from 'next/server';
import { decide } from '@/lib/ai/decide';
import { readJson } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** `{ why }` tells the agent what was wrong. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const input = await readJson<{ why?: string }>(request);
  return decide(request, (await params).id, { type: 'reject', why: input?.why });
}
