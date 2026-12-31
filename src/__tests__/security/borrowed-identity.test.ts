import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

const stranger = { 'x-user-id': '1', 'x-workspace-id': '2', 'x-user-role': 'owner' };

describe('an identity written into the request by its sender', () => {
  beforeEach(() => vi.stubEnv('DATABASE_URL', 'postgresql://nobody@localhost/none'));
  afterEach(() => vi.unstubAllEnvs());

  it('is taken off, also on the way to a file', async () => {
    const response = await middleware(new NextRequest('http://desk.local/customers/photo.png', { headers: stranger }));
    expect(response.headers.get('x-middleware-override-headers') ?? '').not.toContain('x-user-id');
    expect(response.headers.get('x-middleware-request-x-user-id')).toBeNull();
  });
});
