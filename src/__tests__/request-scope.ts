/**
 * Calls a route as Next does: what it asks of `next/headers` is the request it
 * got, and cookies it sets come back with the next call. In a test:
 * `vi.mock('next/headers', async () => (await import('@/__tests__/request-scope')).nextHeaders);`
 */

import { NextRequest } from 'next/server';

type Route = (request: NextRequest, context: { params: Promise<never> }) => Promise<Response>;

let current = new Headers();
let set: (name: string, value: string | null) => void = () => undefined;

const cookiesIn = (headers: Headers): Map<string, string> =>
  new Map((headers.get('cookie') ?? '').split(/;\s*/).filter(Boolean).map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)]));

export const nextHeaders = {
  headers: async () => current,
  cookies: async () => {
    const sent = cookiesIn(current);
    return {
      get: (name: string) => (sent.has(name) ? { name, value: sent.get(name) } : undefined),
      has: (name: string) => sent.has(name),
      set: (name: string, value: string) => set(name, value),
      delete: (name: string) => set(name, null),
    };
  },
};

/** The whole answer; of a live stream, which never ends, the first moment. */
async function beginning(response: Response): Promise<string> {
  if (!/event-stream/.test(response.headers.get('content-type') ?? '') || !response.body) return response.text();
  const reader = response.body.getReader();
  let text = '';
  for (const end = Date.now() + 700; Date.now() < end;) {
    const part = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), 100))]);
    if (part?.done) break;
    if (part) text += Buffer.from(part.value).toString('utf-8');
  }
  void reader.cancel().catch(() => undefined);
  return text;
}

/** A browser, or a program: keeps its cookies. */
export class Visitor {
  constructor(readonly cookies: Record<string, string> = {}, readonly headers: Record<string, string> = {}) {}

  async call(route: unknown, { path = '/api/x', method = 'POST', body, params = {}, headers = {} }: {
    path?: string; method?: string; body?: unknown; params?: Record<string, string>; headers?: Record<string, string>;
  } = {}): Promise<{ status: number; json: Record<string, never> & { error?: string }; text: string; response: Response }> {
    const abort = new AbortController();
    const request = new NextRequest(new URL(path, 'http://desk.local'), {
      method, signal: abort.signal, ...(body === undefined || method === 'GET' ? {} : { body: JSON.stringify(body) }),
      headers: { host: 'desk.local', 'content-type': 'application/json', cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '), ...this.headers, ...headers },
    });
    current = request.headers;
    set = (name, value) => { if (value === null) delete this.cookies[name]; else this.cookies[name] = value; };
    const response = await (route as Route)(request, { params: Promise.resolve(params as never) });
    const text = await beginning(response);
    abort.abort();
    let json;
    try { json = JSON.parse(text); } catch { json = {}; }
    return { status: response.status, json, text, response };
  }
}
