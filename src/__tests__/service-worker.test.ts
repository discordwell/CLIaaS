import { readFileSync } from 'fs';
import { join } from 'path';
import { runInNewContext } from 'vm';
import { expect, it, vi } from 'vitest';

it('leaves API calls to the browser, so that the inbox notices a lost connection', () => {
  const listeners: Record<string, (event: unknown) => void> = {};
  runInNewContext(readFileSync(join(process.cwd(), 'public/sw.js'), 'utf-8'), {
    self: { addEventListener: (name: string, run: (event: unknown) => void) => { listeners[name] = run; }, skipWaiting() {}, clients: { claim() {} } }, URL, caches: {}, fetch: vi.fn(), Response,
  });
  const respondWith = vi.fn();
  listeners.fetch({ request: { method: 'GET', url: 'http://localhost/api/desk/stream', mode: 'cors' }, respondWith });
  expect(respondWith).not.toHaveBeenCalled();
});

it('is not in the way of an answer that is sent while its page is left', () => {
  const listeners: Record<string, (event: unknown) => void> = {};
  runInNewContext(readFileSync(join(process.cwd(), 'public/sw.js'), 'utf-8'), {
    self: { addEventListener: (name: string, run: (event: unknown) => void) => { listeners[name] = run; }, skipWaiting() {} }, URLPattern: class { constructor(readonly parts: object) {} }, caches: { open: async () => ({ addAll() {} }) },
  });
  const addRoutes = vi.fn();
  listeners.install({ waitUntil() {}, addRoutes });
  // `*` also stands for slashes there.
  expect(addRoutes).toHaveBeenCalledWith({ condition: { urlPattern: { parts: { pathname: '/api/*' } } }, source: 'network' });
});
