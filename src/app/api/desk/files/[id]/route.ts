import { NextResponse, type NextRequest } from 'next/server';
import { withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** Only these are shown. Everything else, HTML and SVG above all, is handed over as a file. */
const PICTURES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** A file somebody sent to this desk. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withDesk(request, 'tickets:view', async (desk) => {
    const file = await desk.store.file(id);
    if (!file) return NextResponse.json({ ok: false, error: 'There is no such file.' }, { status: 404 });
    const shown = PICTURES.has(file.type);
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        'Content-Type': shown ? file.type : 'application/octet-stream',
        'Content-Disposition': `${shown ? 'inline' : 'attachment'}; filename="${file.name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, max-age=3600',
      },
    });
  });
}
