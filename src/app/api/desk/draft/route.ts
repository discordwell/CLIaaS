import { type NextRequest } from 'next/server';
import { bad, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** Ask an agent to look at a ticket: `{ ref }`, or the next one that waits. Answers with an `ActResult`. */
export async function POST(request: NextRequest) {
  return withDesk(request, 'tickets:reply_internal', async () => bad('No agent is connected.'));
}
