import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_USER, knowAccount } from '@/__tests__/helpers';

// The secret is read once: a module of its own for each case.
describe('sessions', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('DATABASE_URL', 'postgres://nobody@localhost/none');
    globalThis.__cliaasIntermediateTokens = new Map();
    knowAccount(TEST_USER);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('open the account they were made for, and say nothing else about it', async () => {
    const { createToken, verifyToken } = await import('@/lib/auth');
    const token = await createToken(TEST_USER);
    expect(await verifyToken(token)).toEqual(TEST_USER);
    expect(Object.keys(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())).sort()).toEqual(['exp', 'iat', 'id', 'v']);
  });

  it('open nothing when they are made up or changed', async () => {
    const { createToken, verifyToken } = await import('@/lib/auth');
    const [head, body, signature] = (await createToken(TEST_USER)).split('.');
    for (const token of ['', 'not.a.jwt', `${head}.${body}x.${signature}`]) expect(await verifyToken(token)).toBeNull();
  });

  it('are not to be had without a secret in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AUTH_SECRET', '');
    const { createToken } = await import('@/lib/auth');
    await expect(createToken(TEST_USER)).rejects.toThrow('AUTH_SECRET environment variable is required in production');
  });

  it('do not begin with the password alone when a second factor is on', async () => {
    const { createIntermediateToken, createToken, verifyIntermediateToken, verifyToken } = await import('@/lib/auth');
    const halfway = await createIntermediateToken(TEST_USER);
    expect(await verifyToken(halfway)).toBeNull();
    expect(await verifyIntermediateToken(halfway)).toEqual({ id: TEST_USER.id });
    expect(await verifyIntermediateToken(halfway)).toBeNull(); // once
    expect(await verifyIntermediateToken(await createToken(TEST_USER))).toBeNull();
  });
});
