import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** Sample desk only: the visitor plays the customer and writes back. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const input = await readJson<{ body?: string }>(request);
  const body = input?.body?.trim();
  if (!body) return bad('The message is empty.');
  return withDesk(request, 'tickets:view', async (desk) => {
    if (!desk.sample) return NextResponse.json({ ok: false, error: 'Only customers write as customers.' }, { status: 403 });
    const thread = await desk.receive(ref, body);
    return thread ? NextResponse.json(thread) : NextResponse.json({ ok: false, error: `There is no ticket ${ref}.` }, { status: 404 });
  });
}
