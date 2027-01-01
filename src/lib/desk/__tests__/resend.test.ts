import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { expect, it, vi } from 'vitest';
import { Desk } from '../desk';
import { openLocalStore } from '../open';
import { newId } from '../plan';
import type { Delivery } from '../types';

const sent: string[] = [];
let works = false;
vi.mock('../deliver', () => ({
  route: async () => ({ via: 'email', to: 'ivo@shop.test' }), mirror: async () => null,
  deliverReply: async (_: unknown, m: { body: string }): Promise<Delivery> => { sent.push(m.body); return works ? { via: 'email', ok: true, to: 'ivo@shop.test' } : { via: 'email', ok: false, error: 'The server is away.' }; },
}));

// "Send it again" mailed an answer as often as it was pressed, also one that had arrived.
it('an answer that failed is sent again until it has gone out, and not once more', async () => {
  const desk = new Desk(openLocalStore(mkdtempSync(join(tmpdir(), 'resend-'))), { me: { kind: 'person', name: 'Mara' }, sample: false });
  const { ticket, messages } = await desk.create({ subject: 'Torque', body: 'How much?', requester: { name: 'Ivo', email: 'ivo@shop.test' } });
  const id = newId();
  const at = new Date().toISOString();
  await desk.store.transact(ticket.id, () => ({ id: newId(), ticketId: ticket.id, at, events: [], message: { id, ticketId: ticket.id, at, from: desk.me, kind: 'reply', body: '40 Nm.' } }));
  expect(await desk.resend(ticket.id, messages[0].id)).toBeNull(); // what the customer wrote is not ours to send
  expect((await desk.resend(ticket.id, id))?.ok).toBe(false);
  works = true;
  expect((await desk.resend(ticket.id, id))?.ok).toBe(true);
  expect((await desk.resend(ticket.id, id))?.ok).toBe(true);
  expect(sent).toEqual(['40 Nm.', '40 Nm.']);
});
