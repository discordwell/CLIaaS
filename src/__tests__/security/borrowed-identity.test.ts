import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

const stranger = { 'x-user-id': '1', 'x-workspace-id': '2', 'x-user-role': 'owner' };

describe('an identity written into the request by its sender', () => {
  beforeEach(() => vi.stubEnv('DATABASE_URL', 'postgresql://nobody@localhost/none'));
  afterEach(() => vi.unstubAllEnvs());

  // Every path that ended like a file was waved through as it came: /customers/bo@shop.com opened anybody's desk.
  it('does not open a page whose address looks like a file', async () => {
    const response = await middleware(new NextRequest('http://desk.local/customers/bo@shop.com', { headers: stranger }));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/sign-in');
  });

  it('is taken off real files too', async () => {
    const response = await middleware(new NextRequest('http://desk.local/customers/photo.png', { headers: stranger }));
    expect(response.headers.get('x-middleware-override-headers') ?? '').not.toContain('x-user-id');
    expect(response.headers.get('x-middleware-request-x-user-id')).toBeNull();
  });
});
