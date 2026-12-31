import { NextResponse } from 'next/server';
import { withImporter } from '@/lib/import/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Takes an import out again. `?keep=worked`: tickets somebody worked on stay. */
export async function DELETE(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const keepWorked = new URL(request.url).searchParams.get('keep') === 'worked';
  return withImporter(request, async (importer) => {
    const result = await importer.undo(name, keepWorked);
    return NextResponse.json(result, { status: result.ok ? 200 : result.code === 'not_found' ? 404 : 409 });
  });
}
