import { NextResponse } from 'next/server';
import { nameOf } from '@/lib/desk/open';
import { checked, Counted } from '@/lib/import/check';
import { collect, forget, isUpload, withImporter } from '@/lib/import/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Earlier imports, the newest first. */
export async function GET(request: Request) {
  return withImporter(request, async (importer) => NextResponse.json({ imports: await importer.list() }));
}

/** Takes in what was sent in parts before. All of it or nothing. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { upload?: string; parts?: number } | null;
  const about = Counted.safeParse(body);
  if (!about.success || !body?.upload || !isUpload(body.upload) || !Number.isInteger(body.parts) || body.parts! < 1 || body.parts! > 500) {
    return NextResponse.json({ error: 'Not an import.' }, { status: 400 });
  }
  const { upload, parts } = body as { upload: string; parts: number };
  return withImporter(request, async (importer, user) => {
    const sent = collect(user.workspaceId, upload, parts);
    const model = sent && checked(sent);
    if (!model) return NextResponse.json({ error: 'The upload is not complete. Please try again.' }, { status: 400 });
    const done = await importer.write(model, { ...about.data, by: process.env.DATABASE_URL ? await nameOf(user) : process.env.CLIAAS_USER?.trim() || 'You' });
    forget(user.workspaceId, upload);
    return NextResponse.json({ import: done });
  });
}
