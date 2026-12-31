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

  it('is off: its pages lead to something that works, its API says so', async () => {
    const page = await get('/campaigns/12');
    expect(page.headers.get('location')).toBe('http://desk.local/settings');
    expect((await get('/dashboards')).headers.get('location')).toBe('http://desk.local/reports');
    const api = await get('/api/campaigns');
    expect(api.status).toBe(404);
    expect((await api.json()).error).toContain('CLIAAS_UNFINISHED');
    // Neighbours stay: the report builder is under /reports, the reports themselves work.
    expect((await get('/reports')).headers.get('location')).toBeNull();
  });

  it('is there with CLIAAS_UNFINISHED=1', async () => {
    vi.stubEnv('CLIAAS_UNFINISHED', '1');
    expect((await get('/campaigns/12')).headers.get('location')).toBeNull();
    expect((await get('/api/campaigns')).status).toBe(200);
  });

  it('names only what exists, and nothing of the menu', () => {
    const missing = UNFINISHED.flatMap((u) => [...u.pages.filter((p) => !p.startsWith('/dashboard')), ...u.api]).filter((path) => !existsSync(join(process.cwd(), 'src/app', path)));
    expect(missing).toEqual([]);
    expect(ENTRIES.filter((e) => unfinishedAt(e.href))).toEqual([]);
    expect(UNFINISHED.flatMap((u) => unfinishedAt(u.instead ?? '/settings') ?? [])).toEqual([]);
  });
});
