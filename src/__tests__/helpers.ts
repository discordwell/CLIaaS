/**
 * Integration test helpers for API route testing.
 * Provides JWT creation, request builders, and common fixtures.
 */

import { createHmac } from 'crypto';
import type { SessionUser } from '@/lib/auth';

// ---- Test Fixtures ----

export const TEST_USER: SessionUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'agent@cliaas.test',
  name: 'Test Agent',
  role: 'admin',
  workspaceId: 'ws-test-001',
  tenantId: 'tenant-test-001',
};

export const TEST_USER_AGENT: SessionUser = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'agent2@cliaas.test',
  name: 'Second Agent',
  role: 'agent',
  workspaceId: 'ws-test-001',
  tenantId: 'tenant-test-001',
};

// ---- Token Helpers ----

/** From now on the program knows this account, as if it had just asked the database. */
export function knowAccount(user: SessionUser, more: { active?: boolean; sessionVersion?: number } = {}): void {
  const known = (globalThis.__cliaasAccounts ??= new Map());
  known.set(user.id, { account: { active: true, sessionVersion: 0, ...user, ...more }, until: Infinity });
}

/** A session of this user (TEST_USER by default), whom the program then knows. */
export function createTestToken(user: SessionUser = TEST_USER): string {
  knowAccount(user);
  const part = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
  const said = `${part({ alg: 'HS256' })}.${part({ id: user.id, v: 0, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${said}.${createHmac('sha256', process.env.AUTH_SECRET || 'cliaas-dev-secret-change-in-production').update(said).digest('base64url')}`;
}

// ---- Request Builders ----

const BASE_URL = 'http://localhost:3000';

/**
 * Build a GET Request with optional auth token and query params.
 */
export function buildGetRequest(
  path: string,
  options?: {
    token?: string;
    params?: Record<string, string>;
    headers?: Record<string, string>;
  },
): Request {
  const url = new URL(path, BASE_URL);
  if (options?.params) {
    for (const [key, value] of Object.entries(options.params)) {
      url.searchParams.set(key, value);
    }
  }

  const headers: Record<string, string> = {
    ...options?.headers,
  };
  if (options?.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
    headers['Cookie'] = `cliaas-session=${options.token}`;
  }

  return new Request(url.toString(), {
    method: 'GET',
    headers,
  });
}

/**
 * Build a POST Request with JSON body and optional auth token.
 */
export function buildPostRequest(
  path: string,
  body: unknown,
  options?: {
    token?: string;
    headers?: Record<string, string>;
  },
): Request {
  const url = new URL(path, BASE_URL);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...options?.headers,
  };
  if (options?.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
    headers['Cookie'] = `cliaas-session=${options.token}`;
  }

  return new Request(url.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

/**
 * Build a PATCH Request with JSON body and optional auth token.
 */
export function buildPatchRequest(
  path: string,
  body: unknown,
  options?: {
    token?: string;
    headers?: Record<string, string>;
  },
): Request {
  const url = new URL(path, BASE_URL);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...options?.headers,
  };
  if (options?.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
    headers['Cookie'] = `cliaas-session=${options.token}`;
  }

  return new Request(url.toString(), {
    method: 'PATCH',
    headers,
    body: JSON.stringify(body),
  });
}

/** The headers of a request by this user. */
export const buildAuthHeaders = (user: Partial<SessionUser> = TEST_USER): Record<string, string> =>
  ({ cookie: `cliaas-session=${createTestToken({ ...TEST_USER, ...user })}` });

/**
 * Build a DELETE Request with optional auth token.
 */
export function buildDeleteRequest(
  path: string,
  options?: {
    token?: string;
    headers?: Record<string, string>;
  },
): Request {
  const url = new URL(path, BASE_URL);

  const headers: Record<string, string> = {
    ...options?.headers,
  };
  if (options?.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
    headers['Cookie'] = `cliaas-session=${options.token}`;
  }

  return new Request(url.toString(), {
    method: 'DELETE',
    headers,
  });
}

/**
 * Build a POST Request with FormData (for Twilio webhooks, etc.).
 */
export function buildFormPostRequest(
  path: string,
  formFields: Record<string, string>,
  options?: {
    headers?: Record<string, string>;
  },
): Request {
  const url = new URL(path, BASE_URL);
  const formData = new FormData();
  for (const [key, value] of Object.entries(formFields)) {
    formData.set(key, value);
  }

  return new Request(url.toString(), {
    method: 'POST',
    headers: options?.headers,
    body: formData,
  });
}
