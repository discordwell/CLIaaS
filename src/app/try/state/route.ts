import { NextResponse } from 'next/server';
import { visit, visitorId } from '@/lib/desk/visit';

export const dynamic = 'force-dynamic';

/** For the sample bar: what the visitor has done and what is left. */
export async function GET() {
  const id = await visitorId();
  return id ? NextResponse.json(await visit(id)) : NextResponse.json({ error: 'No sample desk is open.' }, { status: 404 });
}
