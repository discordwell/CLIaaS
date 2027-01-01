import { gzipSync } from 'zlib';
import { NextResponse } from 'next/server';
import { withImporter } from '@/lib/import/http';

export const dynamic = 'force-dynamic';

/** What is here already of the records whose ids begin like this. The browser compares: the export stays with it until the button. */
export async function GET(request: Request) {
  const of = (new URL(request.url).searchParams.get('of') ?? '').split(',').filter((p) => /^[a-z0-9-]{1,40}$/i.test(p)).slice(0, 20);
  return withImporter(request, async (importer) => {
    const body = gzipSync(JSON.stringify(await importer.known(of)), { level: 1 });
    return new NextResponse(new Uint8Array(body), { headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'private, no-store' } });
  });
}
