import { NextResponse } from 'next/server';
import { cameOld, needsReply } from '@/lib/desk/due';
import { deskFor, nameOf } from '@/lib/desk/open';
import { checked, Counted } from '@/lib/import/check';
import { collect, forget, isUpload, withImporter } from '@/lib/import/http';
import type { ImportRecord } from '@/lib/import/types';

/** What the page shows when it is done: the import, and how many tickets of the desk wait for a reply, old ones apart, and who of the team has not come in yet. */
export interface Imported { import: ImportRecord; waiting?: number; old?: number; invited?: number }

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
    // It is in; whether it can also be counted changes nothing about that.
    const now = await deskFor(user, request.headers).then(async (desk) => {
      const [rows, people] = await Promise.all([desk.rows(), desk.people()]);
      const waiting = rows.filter(needsReply);
      return { waiting: waiting.length, old: waiting.filter(cameOld).length, invited: people.filter((p) => p.invited).length };
    }).catch(() => ({}));
    return NextResponse.json({ import: done, ...now } satisfies Imported);
  });
}
