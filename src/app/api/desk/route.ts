import { NextResponse, type NextRequest } from 'next/server';
import { withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** Everything the inbox needs to start: the tickets, who is here, and where to go on listening. */
export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk) => {
    // The cursor first: a change that comes in between is then seen twice, not lost.
    const { cursor } = await desk.changes(null);
    const [rows, people, policy] = await Promise.all([desk.rows(), desk.people(), desk.policy()]);
    return NextResponse.json({ me: desk.me, sample: desk.sample, people, policy, rows, cursor });
  });
}
