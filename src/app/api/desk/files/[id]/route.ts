import { NextResponse, type NextRequest } from 'next/server';
import { fileAnswer, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** A file somebody sent to this desk. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withDesk(request, 'tickets:view', async (desk) => {
    const file = await desk.store.file(id);
    return file ? fileAnswer(file) : NextResponse.json({ ok: false, error: 'There is no such file.' }, { status: 404 });
  });
}
