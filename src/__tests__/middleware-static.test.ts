import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { middleware } from '../middleware';

const before = process.env.DATABASE_URL;
beforeEach(() => { process.env.DATABASE_URL = 'postgresql://nobody@localhost/none'; });
afterEach(() => {
  if (before === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = before;
});

const visit = (path: string, cookie = '') => middleware(new NextRequest(`https://cliaas.com${path}`, { headers: { host: 'cliaas.com', cookie } }));

// An address that ends like a file name was taken for a file of public/, and the page behind it was rendered for anybody, without a session.
it('asks for a session on a page whose address looks like a file', async () => {
  for (const path of ['/customers/jane@shop.com', '/tickets/1001.json', '/kb/x.html']) {
    expect((await visit(path)).headers.get('location'), path).toContain('/sign-in');
    expect((await visit(path, `cliaas-sample=${'a'.repeat(24)}`)).headers.get('x-middleware-request-x-user-id'), path).toBeNull();
  }
});

it('lets the files of public/ through', async () => {
  for (const path of ['/og.png', '/manifest.json', '/icons/icon-192.svg', '/ra/gamedata.js']) {
    expect((await visit(path)).headers.get('location'), path).toBeNull();
  }
});
