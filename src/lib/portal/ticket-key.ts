/**
 * The private link of one ticket: /portal/<desk>/t/<key>. Whoever has it follows
 * the ticket, writes back and rates, without an account. The key names the ticket
 * and is signed for the desk, so nobody guesses one or takes it to another desk.
 */

import { createHmac, timingSafeEqual } from 'crypto';
import { keyFor } from '../secret';
import { type PortalDesk } from './desk';

const sign = (desk: PortalDesk, ticketId: string): string =>
  createHmac('sha256', keyFor('portal-ticket')).update(`${desk.workspaceId ?? 'files'}:${ticketId}`).digest('base64url').slice(0, 32);

export const ticketKey = (desk: PortalDesk, ticketId: string): string => `${Buffer.from(ticketId).toString('base64url')}.${sign(desk, ticketId)}`;

/** The id of the ticket, or null when this is no key of this desk. */
export function ticketOfKey(desk: PortalDesk, key: string): string | null {
  const [id, signature] = key.split('.');
  if (!id || !signature) return null;
  const ticketId = Buffer.from(id, 'base64url').toString('utf-8');
  const expected = Buffer.from(sign(desk, ticketId));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected) ? ticketId : null;
}
