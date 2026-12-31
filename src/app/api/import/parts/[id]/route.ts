import { NextResponse } from 'next/server';
import { isUpload, keepPart, withImporter } from '@/lib/import/http';

export const dynamic = 'force-dynamic';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const part = Number(new URL(request.url).searchParams.get('part'));
  if (!isUpload(id) || !Number.isInteger(part) || part < 0 || part > 500) return NextResponse.json({ error: 'Not a part of an import.' }, { status: 400 });
  return withImporter(request, async (_importer, user) => {
    const kept = keepPart(user.workspaceId, id, part, Buffer.from(await request.arrayBuffer()));
    return kept ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'This is too much for one import. Take only the open tickets, or those of the last year.' }, { status: 413 });
  });
}
