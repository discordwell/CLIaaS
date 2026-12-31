import { type NextRequest } from 'next/server';
import { draft } from '@/lib/desk/draft';
import { answer, readJson, withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** Ask an agent to look at a ticket: `{ ref }`, or work on the next one that waits. Answers with an `ActResult`. */
export async function POST(request: NextRequest) {
  const ref = (await readJson<{ ref?: unknown }>(request))?.ref;
  return withDesk(request, 'tickets:reply_internal', async (desk) => answer(await draft(desk, typeof ref === 'string' && ref ? ref : undefined)));
}
