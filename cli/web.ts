/** For the few commands that ask a running web app instead of the desk. */

import { Unknown } from './desk.js';

export async function web(path: string, init: RequestInit = {}): Promise<Response> {
  const base = (process.env.CLIAAS_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const key = process.env.CLIAAS_API_KEY;
  try {
    const response = await fetch(`${base}${path}`, { ...init, headers: { ...init.headers, ...(key ? { Authorization: `Bearer ${key}` } : {}) } });
    if (response.status === 404 && !response.headers.get('content-type')?.includes('json')) throw new Unknown(`The web app at ${base} does not have this part (${path}).`);
    return response;
  } catch (err) {
    if (err instanceof Unknown) throw err;
    throw new Unknown(`This needs the web app, and it does not answer at ${base}. Start it (pnpm dev), or set CLIAAS_API_URL.`);
  }
}
