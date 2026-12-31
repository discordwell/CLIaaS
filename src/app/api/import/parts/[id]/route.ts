import { NextResponse } from 'next/server';
import { isUpload, keepPart, withImporter } from '@/lib/import/http';

export const dynamic = 'force-dynamic';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const part = Number(new URL(request.url).searchParams.get('part'));
  if (!isUpload(id) || !Number.isInteger(part) || part < 0 || part > 500) return NextResponse.json({ error: 'Not a part of an import.' }, { status: 400 });
  return withImporter(request, async (_importer, user) => {
    keepPart(user.workspaceId, id, part, Buffer.from(await request.arrayBuffer()));
    return NextResponse.json({ ok: true });
  });
}
