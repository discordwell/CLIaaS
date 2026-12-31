import { expect, it } from 'vitest';
import { extractTicketId } from '../parser';

const id = '7d9c2f7e-0a4b-4c1e-9f7a-123456789012';

// The mails we send say ticket-<id>@, the parser wanted a number behind it: every answer became a new ticket.
it('finds the ticket in the answer to a mail of ours', () => {
  expect(extractTicketId(`<ticket-${id}@cliaas.example>`)).toBe(id);
  expect(extractTicketId(undefined, `<x@mail.example> <ticket-${id}-1767225600000@cliaas.example>`)).toBe(id);
  expect(extractTicketId('<something-else@mail.example>')).toBeNull();
});
