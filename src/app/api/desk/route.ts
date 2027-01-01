import { promisify } from 'util';
import { constants, gzip } from 'zlib';
import { NextResponse, type NextRequest } from 'next/server';
import type { AuthUser } from '@/lib/api-auth';
import { withDesk } from '@/lib/desk/http';
import { openMail } from '@/lib/mail/store';
import { may } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

const pack = promisify(gzip);

/** What an empty desk offers, to those who may do it. */
export interface FirstDay {
  /** The address that is connected already. */
  mailbox?: string;
  mayConnect: boolean;
  mayInvite: boolean;
}

async function firstDay(user: AuthUser): Promise<FirstDay> {
  const accounts = !!process.env.DATABASE_URL;
  const [{ connection }, mayConnect, mayInvite] = await Promise.all([
    openMail(accounts ? user.workspaceId : undefined).then((mail) => mail.box()), may(user, 'admin:settings'), may(user, 'admin:users'),
  ]);
  return { ...(connection ? { mailbox: connection.address } : {}), mayConnect, mayInvite: accounts && mayInvite };
}

/** Everything the inbox needs to start: the tickets, who is here, and where to go on listening. */
export async function GET(request: NextRequest) {
  return withDesk(request, 'tickets:view', async (desk, user) => {
    // The cursor first: a change that comes in between is then seen twice, not lost.
    const { cursor } = await desk.changes(null);
    const [rows, people, policy] = await Promise.all([desk.rows(), desk.people(), desk.policy()]);
    const body = { ...(rows.length || desk.sample ? {} : { firstDay: await firstDay(user) }), me: desk.me, sample: desk.sample, readOnly: !(await may(user, 'tickets:reply_internal')), people, policy, rows, cursor };
    if (rows.length < 100 || !/\bgzip\b/.test(request.headers.get('accept-encoding') ?? '')) return NextResponse.json(body);
    // Next leaves answers of routes as they are; ten thousand tickets are 6.7 MB, packed 1.3.
    return new NextResponse(new Uint8Array(await pack(JSON.stringify(body), { level: constants.Z_BEST_SPEED })), {
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Cache-Control': 'private, no-store' },
    });
  });
}
