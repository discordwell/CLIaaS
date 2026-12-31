import { describe, it, expect, beforeEach } from 'vitest';
import { generateToken, cleanupExpiredTokens } from '@/lib/portal/magic-link';

// ---- Magic link cleanup ----

describe('magic-link cleanup on generate', () => {
  beforeEach(() => {
    global.__cliaasPortalTokens = undefined;
  });

  it('cleans up expired tokens when generating a new one', () => {
    // Create a token with expired timestamp
    const store = new Map();
    store.set('expired-token', {
      token: 'expired-token',
      email: 'old@test.com',
      createdAt: Date.now() - 20 * 60 * 1000,
      expiresAt: Date.now() - 5 * 60 * 1000, // expired 5 min ago
      used: false,
    });
    store.set('used-token', {
      token: 'used-token',
      email: 'used@test.com',
      createdAt: Date.now() - 10 * 60 * 1000,
      expiresAt: Date.now() + 5 * 60 * 1000, // not expired
      used: true,
    });
    global.__cliaasPortalTokens = store;

    // Generate new token — should trigger cleanup
    generateToken('new@test.com');

    // Expired and used tokens should be cleaned up
    expect(store.has('expired-token')).toBe(false);
    expect(store.has('used-token')).toBe(false);
    // New token should exist (store size = 1)
    expect(store.size).toBe(1);
  });
});
