import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractTicketId } from '../parser';

const send = vi.hoisted(() => vi.fn(async (_mail: { headers?: Record<string, string> }) => ({ success: true, provider: 'test' })));
vi.mock('../provider', () => ({ getProvider: () => ({ name: 'test', send }) }));
vi.mock('../../queue/dispatch', () => ({ enqueueEmailSend: async () => false }));

describe('a customer answers our mail', () => {
  beforeEach(() => send.mockClear());

  // The parser wanted a number behind the ticket's id that the sender never wrote: every answer opened a new ticket.
  it('and the answer belongs to the same ticket', async () => {
    const { sendTicketReply } = await import('../sender');
    const ticketId = '0b9c4c1e-5a53-4d1c-9d0a-3f7a2b1c4d5e';
    await sendTicketReply({ ticketId, customerEmail: 'bo@shop.example', subject: 'Help', body: 'Here you are.' });
    const { headers } = send.mock.calls[0][0];
    // A mail program answers with our references and the id our mail got on its way.
    expect(extractTicketId('<abc123@mail.example>', `${headers!.References} <abc123@mail.example>`)).toBe(ticketId);
    expect(extractTicketId(undefined, '<something-else@mail.example>')).toBeNull();
  });
});
