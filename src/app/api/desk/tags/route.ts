import { NextResponse, type NextRequest } from 'next/server';
import { bad, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

const AT_ONCE = 200;

/**
 * Gives every ticket with the tag `from` the tag `to` instead, or none. Two tags with the
 * same name are one afterwards. Does a part of the tickets and says how many are left: ask again until none is.
 */
export async function POST(request: NextRequest) {
  const input = await readJson<{ from?: string; to?: string | null }>(request);
  const from = input?.from?.trim();
  const to = input?.to?.trim() || null;
  if (!from) return bad('Say which tag.');
  if (to && (to.length > 60 || to.includes(','))) return bad('A tag has at most 60 characters and no comma.');
  if (from === to) return bad('That is the same tag.');
  return withDesk(request, 'tickets:update_status', async (desk) => {
    const tagged = (await desk.rows()).filter((t) => t.tags.includes(from));
    let done = 0;
    for (const ticket of tagged.slice(0, AT_ONCE)) {
      // Only the spelling changes: take the old one off first, or the desk takes both for the same tag.
      const same = to !== null && to.toLowerCase() === from.toLowerCase();
      if (same) await desk.act(ticket.id, { type: 'set', removeTags: [from] });
      const result = await desk.act(ticket.id, { type: 'set', ...(same ? {} : { removeTags: [from] }), ...(to ? { addTags: [to] } : {}) });
      if (result.ok) done++;
    }
    return NextResponse.json({ ok: true, done, left: tagged.length - done });
  });
}
