/** Passwords of mailboxes at rest: AES-256-GCM. The key comes from AUTH_SECRET, or lies beside the files of a desk without accounts. */

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { dataDir } from '../desk/paths';

function key(): Buffer {
  if (process.env.DATABASE_URL) {
    const secret = process.env.AUTH_SECRET;
    if (!secret && process.env.NODE_ENV === 'production') throw new Error('AUTH_SECRET is not set.');
    return Buffer.from(hkdfSync('sha256', secret || 'cliaas-dev', '', 'cliaas mailbox password', 32));
  }
  const file = join(dataDir(), 'mail', 'key');
  try {
    mkdirSync(join(dataDir(), 'mail'), { recursive: true, mode: 0o700 });
    writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  return Buffer.from(readFileSync(file, 'utf-8').trim(), 'hex');
}

export function seal(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64');
}

/** Null when it was sealed with another key. */
export function unseal(sealed: string): string | null {
  const bytes = Buffer.from(sealed, 'base64');
  try {
    const open = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
    open.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([open.update(bytes.subarray(28)), open.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** The same words always give the same id. */
export function idFrom(...words: string[]): string {
  const h = createHash('sha256').update(words.join('\n')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
