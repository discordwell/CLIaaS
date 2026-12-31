import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/queue/dispatch', () => ({ enqueueWebhookDelivery: async () => false }));

describe('who hears of a ticket', () => {
  let dir: string;
  const posted = vi.fn(async (_url: string) => new Response('ok'));
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'hooks-'));
    vi.stubEnv('CLIAAS_DATA_DIR', dir);
    vi.stubGlobal('fetch', posted);
    vi.resetModules();
    posted.mockClear();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });

  const tell = async (data: Record<string, unknown>) => (await import('@/lib/webhooks')).dispatchWebhook({ type: 'ticket.created', timestamp: new Date().toISOString(), data });

  // Three invented webhooks were switched on in every new installation and got every real ticket.
  it('nobody, as long as nobody was named', async () => {
    await tell({ subject: 'private' });
    expect(posted).not.toHaveBeenCalled();
    expect((await import('@/lib/webhooks')).listWebhooks()).toEqual([]);
  });

  it('only webhooks of the same workspace', async () => {
    const { createWebhook } = await import('@/lib/webhooks');
    const hook = (url: string, workspace: string) => createWebhook({ url, events: ['ticket.created'], secret: 's', enabled: true, retryPolicy: { maxAttempts: 1, delaysMs: [] } }, workspace);
    hook('https://a.example.com/in', 'a');
    hook('https://b.example.com/in', 'b');
    await tell({ subject: 'private', workspaceId: 'a' });
    await tell({ subject: 'from who knows where' });
    expect(posted.mock.calls.map(([url]) => url)).toEqual(['https://a.example.com/in']);
  });
});
