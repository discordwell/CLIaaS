import { existsSync } from 'fs';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ENTRIES } from '@/components/shell/entries';
import { UNFINISHED, unfinishedAt } from '@/lib/features/unfinished';
import { middleware } from '@/middleware';

const get = (path: string) => middleware(new NextRequest(`http://desk.local${path}`));

describe('what is not finished', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is out of sight: its pages lead to something that works', async () => {
    expect((await get('/campaigns/12')).headers.get('location')).toBe('http://desk.local/settings');
    expect((await get('/dashboards')).headers.get('location')).toBe('http://desk.local/reports');
    // The report builder is under /reports, the reports themselves work.
    expect((await get('/reports')).headers.get('location')).toBeNull();
  });

  it('goes on for whoever is connected from outside', async () => {
    for (const path of ['/chat/embed', '/help/default', '/portal/survey/abc', '/portal/forums', '/api/chat/widget.js', '/api/scim/v2/Users', '/api/auth/sso/saml/metadata',
      '/api/channels/sms/inbound', '/api/campaigns', '/api/surveys', '/api/sdk/session', '/api/plugins', '/api/audit']) {
      const response = await get(path);
      expect([response.status, response.headers.get('location')], path).toEqual([200, null]);
    }
  });

  it('is there with CLIAAS_UNFINISHED=1', async () => {
    vi.stubEnv('CLIAAS_UNFINISHED', '1');
    expect((await get('/campaigns/12')).headers.get('location')).toBeNull();
  });

  it('names only what exists, and nothing of the menu', () => {
    const missing = UNFINISHED.flatMap((u) => u.pages.filter((p) => !p.startsWith('/dashboard'))).filter((path) => !existsSync(join(process.cwd(), 'src/app', path)));
    expect(missing).toEqual([]);
    expect(ENTRIES.filter((e) => unfinishedAt(e.href))).toEqual([]);
    expect(UNFINISHED.flatMap((u) => unfinishedAt(u.instead ?? '/settings') ?? [])).toEqual([]);
  });
});
