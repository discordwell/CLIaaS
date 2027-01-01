/**
 * Shared MFA helpers to reduce boilerplate across MFA routes.
 * - requireDatabase() checks DATABASE_URL and returns a 503 response if missing.
 * - getMfaRecord(userId) fetches the userMfa row for a given user.
 */

import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/rate-limiter';
import { decryptSecret, verifyBackupCode, verifyTotp, type BackupCode } from './totp';

/**
 * Returns a 503 NextResponse if DATABASE_URL is not set, or null if the DB is available.
 */
export function requireDatabase(): NextResponse | null {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: 'MFA requires a database. Set DATABASE_URL to enable.' },
      { status: 503 },
    );
  }
  return null;
}

/**
 * Dynamically import database dependencies for MFA operations.
 * Centralizes the 3-line import block used across all MFA routes.
 */
export async function getMfaDeps() {
  const { db } = await import('@/db');
  const { userMfa } = await import('@/db/schema');
  const { eq } = await import('drizzle-orm');
  return { db, userMfa, eq };
}

/**
 * Fetch the MFA record for a user. Returns null if no record exists.
 * Uses dynamic imports to avoid hard dependency on drizzle at module load time.
 */
export async function getMfaRecord(userId: string) {
  const { db, userMfa, eq } = await getMfaDeps();

  const rows = await db
    .select()
    .from(userMfa)
    .where(eq(userMfa.userId, userId))
    .limit(1);

  return rows[0] ?? null;
}

export const hasSecondFactor = async (userId: string): Promise<boolean> => !!(await getMfaRecord(userId))?.enabledAt;

/** True, or what to tell the person. A backup code works once. */
export async function codeIsRight(userId: string, code: string): Promise<true | string> {
  // Per-user MFA rate limiting: 5 attempts per 15 minutes (NIST SP 800-63B aligned)
  const rate = checkRateLimit(`mfa:${userId}`, { windowMs: 900_000, maxRequests: 5 });
  if (!rate.allowed) {
    const minutes = Math.ceil((rate.retryAfter ?? 60_000) / 60_000);
    return `Too many MFA attempts. Try again in ${minutes} minute${minutes !== 1 ? 's' : ''}.`;
  }
  const record = await getMfaRecord(userId);
  if (!record) return 'MFA is not configured for this user';
  if (verifyTotp(decryptSecret(record.totpSecret), code)) return true;
  const backup = verifyBackupCode(record.backupCodes as BackupCode[], code);
  if (!backup.valid) return 'Invalid verification code';
  const { db, userMfa, eq } = await getMfaDeps();
  await db.update(userMfa).set({ backupCodes: backup.updatedCodes }).where(eq(userMfa.userId, userId));
  return true;
}
