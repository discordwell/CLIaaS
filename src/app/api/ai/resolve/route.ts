import { type NextRequest } from 'next/server';
import { draft } from '@/lib/desk/draft';
import { answer, bad, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** The older address of POST /api/desk/draft. */
export async function POST(request: NextRequest) {
  const ticketId = (await readJson<{ ticketId?: string }>(request))?.ticketId;
  if (!ticketId) return bad('ticketId is required');
  return withDesk(request, 'automation:edit', async (desk) => answer(await draft(desk, ticketId)));
}
