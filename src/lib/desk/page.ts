/** The desk for a page that is rendered on the server. The middleware has checked who asks. */

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ROLE_HIERARCHY, getAuthUser, type AuthUser } from '../api-auth';
import type { Desk } from './desk';
import { ShutOut, deskFor } from './open';

/** Also who asks: some pages show more to an admin. */
export async function visitorOfPage(): Promise<{ desk: Desk; user: AuthUser; accounts: boolean }> {
  const sent = await headers();
  const user = await getAuthUser(new Request('http://page.local/', { headers: sent }));
  if (!user) redirect('/sign-in');
  const desk = await deskFor(user, sent).catch((err: Error) => { if (err instanceof ShutOut) return null; throw err; });
  if (!desk) redirect('/sign-in');
  return { desk, user, accounts: !!process.env.DATABASE_URL };
}

export const deskOfPage = async (): Promise<Desk> => (await visitorOfPage()).desk;

export const mayAdminister = (user: AuthUser): boolean => ROLE_HIERARCHY[user.role] >= ROLE_HIERARCHY.admin;
