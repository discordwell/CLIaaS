/** An import in a desk of plain files: in, again, with news, and out. The same for Postgres: src/__tests__/db-integration/import.test.ts */

import { mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Desk } from '../../desk/desk';
import { openLocalStore } from '../../desk/open';
import { fileImporter } from '../write-files';
import { importAgain, importLife } from './life';

const told = vi.hoisted(() => vi.fn());
vi.mock('../../events/dispatcher', () => ({ dispatch: told }));

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cliaas-import-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('comes in once, takes news, keeps work done here and goes out again', async () => {
  const store = openLocalStore(dir);
  await importLife(fileImporter(dir), new Desk(store, { me: { kind: 'person', name: 'You' }, sample: true }));
  // Only the ticket somebody worked on is left.
  expect(readdirSync(join(dir, 'imports'))).toHaveLength(1);
});

it('keeps what was decided, tells nobody, and knows people again', async () => {
  await importAgain(fileImporter(dir), new Desk(openLocalStore(dir), { me: { kind: 'person', name: 'You' }, sample: true, announce: true }), told);
});
