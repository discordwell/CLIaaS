import type { Ticket } from '../schema/types.js';

/** The answer of a tool. An `error` in it is a failure for the caller too, not a success that mentions one. */
export function textResult(data: unknown): { content: Array<{ type: 'text'; text: string }>; isError?: true } {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  const failed = !!data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string';
  return { content: [{ type: 'text', text }], ...(failed ? { isError: true } : {}) };
}

/** Build an MCP tool error result. */
export function errorResult(msg: string) {
  return { content: [{ type: 'text' as const, text: msg }], isError: true as const };
}

/** Find a ticket by ID or external ID. */
export function findTicket(tickets: Ticket[], ticketId: string): Ticket | undefined {
  return tickets.find(t => t.id === ticketId || t.externalId === ticketId);
}

/** Mask API keys in config for safe display. */
export function maskConfig(config: Record<string, unknown>): Record<string, unknown> {
  const masked = { ...config };
  for (const key of ['claude', 'openai', 'openclaw']) {
    const section = config[key] as { apiKey?: string } | undefined;
    if (section?.apiKey) {
      masked[key] = { ...section, apiKey: section.apiKey.slice(0, 8) + '...' };
    }
  }
  return masked;
}
