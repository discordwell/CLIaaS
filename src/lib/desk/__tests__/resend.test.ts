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
let slow = 0;
vi.mock('../deliver', () => ({
  route: async () => ({ via: 'email', to: 'ivo@shop.test' }), mirror: async () => null,
  deliverReply: async (_: unknown, m: { body: string }): Promise<Delivery> => { sent.push(m.body); await new Promise((resolve) => setTimeout(resolve, slow)); return works ? { via: 'email', ok: true, to: 'ivo@shop.test' } : { via: 'email', ok: false, error: 'The server is away.' }; },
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

// The browser asks for the answer it held at the moment the desk hands it over. It was told "did not go out" for every mail that did.
it('whoever asks while an answer is being handed over hears what came of it', async () => {
  works = true;
  slow = 400;
  const desk = new Desk(openLocalStore(mkdtempSync(join(tmpdir(), 'handing-'))), { me: { kind: 'person', name: 'Mara' }, sample: false });
  const { ticket } = await desk.create({ subject: 'Torque', body: 'How much?', requester: { name: 'Ivo', email: 'ivo@shop.test' } });
  const ask = () => desk.act(ticket.id, { type: 'reply', body: '50 Nm.', hold: { id, seconds: 0 } });
  const id = newId();
  expect(await ask()).toMatchObject({ ok: true, did: 'hold' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await ask()).toMatchObject({ ok: true, delivery: { ok: true } });
  expect(sent.filter((body) => body === '50 Nm.')).toHaveLength(1);
});
