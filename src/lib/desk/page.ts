/** The desk for a page that is rendered on the server. The middleware has checked who asks. */

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuthUser } from '../api-auth';
import type { Desk } from './desk';
import { deskFor } from './open';

export async function deskOfPage(): Promise<Desk> {
  const sent = await headers();
  const user = await getAuthUser(new Request('http://page.local/', { headers: sent }));
  if (!user) redirect('/sign-in');
  return deskFor(user, sent);
}
