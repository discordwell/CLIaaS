/** For the /api/import routes: who may import, into which desk, and where the parts wait until all are there. */

import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { NextResponse } from 'next/server';
import type { AuthUser } from '../api-auth';
import { requirePerm } from '../rbac';
import type { Importer } from './merge';
import { emptyModel, type ImportModel } from './types';
import { unpackInto } from './wire';

export async function withImporter(request: Request, run: (importer: Importer, user: AuthUser) => Promise<Response>): Promise<Response> {
  // An import makes customers and teammates: that is for whoever runs the workspace.
  const auth = await requirePerm(request, 'admin:settings', 'admin');
  if ('error' in auth) return auth.error;
  try {
    return await run(await importerFor(auth.user.workspaceId), auth.user);
  } catch (err) {
    console.error('[import]', err);
    return NextResponse.json({ error: 'The import did not work. Nothing was changed.' }, { status: 500 });
  }
}

/** Without a workspace: the desk of plain files on this machine. */
export async function importerFor(workspaceId?: string, dir?: string): Promise<Importer> {
  if (dir || !process.env.DATABASE_URL) return (await import('./write-files')).fileImporter(dir);
  const [{ getDb }, { databaseImporter }] = await Promise.all([import('@/db'), import('./write-db')]);
  const db = getDb();
  if (!db || !workspaceId) throw new Error('The database cannot be reached.');
  return databaseImporter(db, workspaceId);
}

const KEEP_HOURS = 6;
/** Unpacked, of one part and of all together. */
const PART_LIMIT = 40_000_000;
const LIMIT = 500_000_000;
/** Packed, everything of one workspace that waits. */
const WAITING = 500_000_000;

export const isUpload = (id: string): boolean => /^[a-z0-9-]{20,40}$/.test(id);

function waiting(workspaceId: string | undefined): string {
  const root = join(tmpdir(), 'cliaas-import', (workspaceId || 'local').replace(/[^a-z0-9-]/gi, ''));
  mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    if (Date.now() - statSync(path).mtimeMs > KEEP_HOURS * 3_600_000) rmSync(path, { recursive: true, force: true });
  }
  return root;
}

/** False: this workspace has more waiting than any export needs. */
export function keepPart(workspaceId: string | undefined, id: string, part: number, bytes: Buffer): boolean {
  const root = waiting(workspaceId);
  const there = readdirSync(root).flatMap((name) => readdirSync(join(root, name)).map((file) => statSync(join(root, name, file)).size));
  if (there.reduce((sum, size) => sum + size, bytes.length) > WAITING) return false;
  const folder = join(root, id);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(join(folder, String(part)), bytes);
  return true;
}

/** All parts together; null when one is missing or is not what it should be. */
export function collect(workspaceId: string | undefined, id: string, parts: number): ImportModel | null {
  const folder = join(waiting(workspaceId), id);
  const model = emptyModel();
  let size = 0;
  try {
    for (let i = 0; i < parts; i++) {
      const text = gunzipSync(readFileSync(join(folder, String(i))), { maxOutputLength: PART_LIMIT }).toString('utf-8');
      size += text.length;
      if (size > LIMIT) return null;
      unpackInto(model, text);
    }
    return model;
  } catch {
    return null;
  }
}

export const forget = (workspaceId: string | undefined, id: string): void => rmSync(join(waiting(workspaceId), id), { recursive: true, force: true });
