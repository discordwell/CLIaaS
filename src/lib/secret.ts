/** What this installation signs with: one secret, and a key of its own for each purpose, so that nothing signed for one passes as another. */

import { createHmac, randomBytes } from 'crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { dataDir } from './desk/paths';

let ofFiles: { path: string; secret: string } | null = null;

/** A desk of plain files has nobody who would set AUTH_SECRET: it makes its own and keeps it beside the files. */
function secretOfFiles(): string {
  const path = join(dataDir(), 'secret.key');
  if (ofFiles?.path === path) return ofFiles.secret;
  mkdirSync(dataDir(), { recursive: true });
  try {
    // `wx`: of two processes that start together one writes, both read.
    writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  ofFiles = { path, secret: readFileSync(path, 'utf-8') };
  return ofFiles.secret;
}

function secret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (!process.env.DATABASE_URL) return secretOfFiles();
  if (process.env.NODE_ENV === 'production') throw new Error('AUTH_SECRET environment variable is required in production');
  return 'cliaas-dev-secret-change-in-production';
}

export const keyFor = (purpose: string): Buffer => createHmac('sha256', secret()).update(purpose).digest();
