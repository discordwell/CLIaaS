import { Pool } from 'pg';
import { getPool as getMainPool } from '../../src/db/index.js';

let _ragPool: Pool | null = null;
let _ragInitFailed = false;

/**
 * Returns a pg Pool for the RAG database.
 * Uses RAG_DATABASE_URL if set, otherwise falls back to DATABASE_URL.
 * This allows running RAG storage on a dedicated pgvector database
 * while keeping the main app database vector-free.
 */
export function getRagPool(): Pool | null {
  if (_ragPool) return _ragPool;
  if (_ragInitFailed) return null;

  const connectionString = process.env.RAG_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    _ragInitFailed = true;
    return null;
  }

  try {
    _ragPool = new Pool({ connectionString, allowExitOnIdle: true });
    return _ragPool;
  } catch {
    _ragInitFailed = true;
    return null;
  }
}

/**
 * Returns the RAG pool or throws with a clear error message.
 */
export function requireRagPool(): Pool {
  const pool = getRagPool();
  if (!pool) {
    throw new Error(
      'No RAG database configured. Set RAG_DATABASE_URL (or DATABASE_URL) in your environment.',
    );
  }
  return pool;
}

/** Whose desk the command works on. */
export const getDefaultWorkspaceId = async (): Promise<string> => (await import('@/lib/workspace-in-hand')).workspaceInHand();

/**
 * Returns true if a separate RAG database is configured (RAG_DATABASE_URL is set).
 */
export function isRagDbSeparate(): boolean {
  return !!process.env.RAG_DATABASE_URL;
}
