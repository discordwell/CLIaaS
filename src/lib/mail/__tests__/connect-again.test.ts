/** A mailbox that was disconnected and comes back. What came in between was neither a ticket nor in the list of what was left out. */

import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { connectMailbox, disconnectMailbox, viewOf } from '../admin';
import { openMail } from '../store';

const now = { INBOX: { validity: '7', last: 90 } };
vi.mock('../connect', async (real) => ({ ...await real<object>(), tryBoth: async () => ({ imap: { ok: true, folders: now }, smtp: { ok: true } }) }));
vi.mock('../reader', () => ({ readers: () => ({ wake: async () => undefined }) }));

const home = mkdtempSync(join(tmpdir(), 'cliaas-again-'));
beforeAll(() => { vi.stubEnv('CLIAAS_DATA_DIR', home); vi.stubEnv('DATABASE_URL', ''); });
afterAll(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true }); });

const server = (host: string) => ({ imap: { host, port: 993, secure: true }, smtp: { host, port: 465, secure: true } });
const connect = async (more: object = {}) => connectMailbox(await openMail(), undefined, { address: 'support@werkhof.internal', password: 'x', ...server('mail.one.internal'), ...more });
const looked = '2026-12-31T10:00:00.000Z';

beforeEach(async () => {
  const mail = await openMail();
  await mail.connect(null, null);
  await connect();
  const { connection, reading } = await mail.box();
  await mail.connect(connection, { ...reading!, folders: { INBOX: { validity: '7', last: 40 } }, checkedAt: looked });
  await disconnectMailbox(mail, undefined);
});

it('goes on where it stopped, and says when that was', async () => {
  const mail = await openMail();
  expect((await viewOf(mail)).before).toEqual({ address: 'support@werkhof.internal', until: looked });
  expect(JSON.stringify((await mail.box()))).not.toContain('password');
  await connect();
  expect((await mail.box()).reading?.folders.INBOX).toEqual({ validity: '7', last: 40 });
});

it('begins anew for somebody who wants that, and for another address', async () => {
  const mail = await openMail();
  await connect({ fresh: true });
  expect((await mail.box()).reading?.folders.INBOX.last).toBe(90);
  await disconnectMailbox(mail, undefined);
  await connect({ address: 'help@werkhof.internal' });
  expect((await mail.box()).reading?.folders.INBOX.last).toBe(90);
});

it('goes by the date on another server, which counts its mails in its own way', async () => {
  await connect(server('mail.two.internal'));
  const { reading } = await (await openMail()).box();
  expect(reading).toMatchObject({ since: looked, folders: { INBOX: { validity: '' } } });
});
