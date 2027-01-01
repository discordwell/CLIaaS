import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as leave } from '../leave/route';
import { POST as open } from '../open/route';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'try-'));
  process.env.CLIAAS_DATA_DIR = dir;
  delete process.env.DATABASE_URL;
});

afterEach(() => {
  delete process.env.CLIAAS_DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, cookies: Record<string, string>) =>
  new NextRequest(`http://localhost${path}`, { method: 'POST', body: new FormData(), headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } });

// "Claude Code" in the bar ended the sample desk, and everything the visitor had done was gone.
it('opens the same sample desk again after the visitor has left it', async () => {
  const opened = await open(post('/try/open', {}));
  const desk = opened.cookies.get('cliaas-sample')!.value;
  const kept = opened.cookies.get('cliaas-sample-kept')!.value;

  const left = await leave(post('/try/leave', { 'cliaas-sample': desk, 'cliaas-sample-kept': kept }));
  expect(left.cookies.get('cliaas-sample')?.value).toBeFalsy();
  expect(left.cookies.get('cliaas-sample-kept')).toBeUndefined();

  const again = await open(post('/try/open', { 'cliaas-sample-kept': kept }));
  expect(again.cookies.get('cliaas-sample')?.value).toBe(desk);
});
