/**
 * Who a customer is, after they opened a link we mailed them: the address, signed.
 * Cookie format: <base64url-email>.<hmac-sha256-hex-prefix-32chars>
 */

import { createHmac, timingSafeEqual } from 'crypto';
import { keyFor } from '../secret';

export const PORTAL_COOKIE_NAME = 'cliaas-portal-auth';

const hmac = (data: string): string => createHmac('sha256', keyFor('portal-cookie')).update(data).digest('hex').slice(0, 32);

/** Sign an email into a cookie value. */
export function sign(email: string): string {
  const encoded = Buffer.from(email).toString('base64url');
  return `${encoded}.${hmac(encoded)}`;
}

/** Verify a signed cookie value. Returns the email or null. */
export function verify(raw: string): string | null {
  const [encoded, sig] = raw.split('.');
  if (!encoded || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(hmac(encoded));
  return a.length === b.length && timingSafeEqual(a, b) ? Buffer.from(encoded, 'base64url').toString('utf8') : null;
}
