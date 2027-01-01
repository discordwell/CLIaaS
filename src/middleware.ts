import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { getSecurityHeaders } from '@/lib/security/headers';
import { checkRateLimit, getRateLimitHeaders } from '@/lib/security/rate-limiter';
import { createLogger } from '@/lib/logger';
import { getJwtSecret, COOKIE_NAME } from '@/lib/auth';
import { unfinishedAt, unfinishedOn } from '@/lib/features/unfinished';
import { SAMPLE_COOKIE, SAMPLE_HEADER, isSampleId } from '@/lib/desk/sample-id';

const logger = createLogger('middleware');

const PUBLIC_PATHS = [
  '/',
  '/sign-in',
  '/sign-up',
  '/docs',
  '/demo',
  '/try',
  '/portal',
  '/offline',
  '/api/health',
  '/api/metrics',
  '/api/auth/signin',
  '/api/auth/signup',
  '/api/auth/signout',
  '/api/auth/me',
  '/api/auth/mfa/verify',
  '/api/auth/sso/saml/callback',
  '/api/auth/sso/saml/metadata',
  '/api/auth/sso/saml/login',
  '/api/auth/sso/oidc/callback',
  '/api/auth/sso/oidc/login',
  '/api/email/inbound',
  '/api/portal',
  '/api/csat',
  '/api/docs',
  '/help',
  '/api/chat/widget.js',
  '/api/scim/v2',
  // SMS/WhatsApp webhook (Twilio)
  '/api/channels/sms/inbound',
  // Voice webhooks (Twilio)
  '/api/channels/voice/inbound',
  '/api/channels/voice/status',
  // Social media webhooks
  '/api/channels/facebook/webhook',
  '/api/channels/instagram/webhook',
  '/api/channels/twitter/webhook',
  // Google OAuth (unauthenticated users must reach these to start the flow)
  '/api/auth/google/login',
  '/api/auth/google/callback',
  '/api/auth/google/complete',
  // Google OAuth workspace step (new users pick a workspace name after Google auth)
  '/sign-up/workspace',
  // Zendesk webhook (has its own ZENDESK_WEBHOOK_SECRET verification)
  '/api/zendesk/webhook',
  // Stripe webhook (verified via stripe-signature header)
  '/api/stripe/webhook',
];

/**
 * What a visitor of the sample desk may reach. Everything else belongs to real
 * workspaces: the sample desk is a file of its own and must never touch them.
 */
// The import page reads an export in the browser alone; its API stays out of reach.
const SAMPLE_PAGES = ['/tickets', '/customers', '/kb', '/reports', '/import'];
const SAMPLE_API = ['/api/desk'];

const API_KEY_PREFIX = 'cliaas_';
const API_KEY_RATE_LIMIT = { windowMs: 60_000, maxRequests: 600 };
// Somebody at work opens a ticket every second. Pages that anybody can reach
// (sign-in, portal, webhooks) keep the tight default.
const WORK_RATE_LIMIT = { windowMs: 60_000, maxRequests: 900 };
const MAX_REQUEST_BODY_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_BASE_URL || 'https://cliaas.com',
  'https://www.cliaas.com',
].filter(Boolean);

const isUnder = (pathname: string, paths: string[]): boolean =>
  paths.some(p => pathname === p || pathname.startsWith(p + '/'));

function isPublic(pathname: string): boolean {
  return isUnder(pathname, PUBLIC_PATHS);
}

/** Files of `public/`. Nothing else may pass on its looks: /customers/jane@shop.com ends like a file, too. */
function isStaticAsset(pathname: string): boolean {
  return isUnder(pathname, ['/_next', '/ra', '/icons']) || /^\/[^/]+\.[a-z0-9]{2,5}$/i.test(pathname);
}

function applySecurityHeaders(response: NextResponse): void {
  const headers = getSecurityHeaders();
  for (const [key, value] of Object.entries(headers)) {
    response.headers.set(key, value);
  }
}

// Internal headers that must not be set by clients
const INTERNAL_HEADERS = ['x-auth-type', 'x-user-id', 'x-workspace-id', 'x-user-role', 'x-user-email', 'x-tenant-id', 'x-user-permissions', SAMPLE_HEADER];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Strip internal headers from incoming requests to prevent injection
  const requestHeaders = new Headers(request.headers);
  for (const header of INTERNAL_HEADERS) {
    requestHeaders.delete(header);
  }

  // Always allow static assets, but never with an identity somebody wrote into the request
  if (isStaticAsset(pathname)) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // Subdomain-based help center routing: help.cliaas.com → /help/[brandSlug]
  const host = request.headers.get('host') ?? '';
  const baseDomain = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? 'cliaas.com').replace(/^www\./, '');
  if (host !== baseDomain && host !== `www.${baseDomain}` && host.endsWith(`.${baseDomain}`)
    && !pathname.startsWith('/help/') && !pathname.startsWith('/api/')) {
    const url = request.nextUrl.clone();
    url.pathname = `/help/${host.replace(`.${baseDomain}`, '')}${pathname}`;
    return NextResponse.rewrite(url, { headers: requestHeaders });
  }

  // Pages of parts that nobody can really use yet: in the code, but switched off (lib/features/unfinished.ts)
  const part = unfinishedOn() ? undefined : unfinishedAt(pathname);
  if (part) {
    const response = NextResponse.redirect(new URL(part.instead ?? '/settings', request.url));
    applySecurityHeaders(response);
    return response;
  }

  // Generate/propagate request correlation ID
  const requestId = request.headers.get('x-request-id') || crypto.randomUUID();
  requestHeaders.set('x-request-id', requestId);

  // Attach request timing header for downstream duration calculation
  requestHeaders.set('x-request-start', Date.now().toString());

  logger.info({ method: request.method, pathname, requestId }, 'Incoming request');

  // CORS setup for API routes
  const requestOrigin = pathname.startsWith('/api/') ? request.headers.get('origin') : null;
  const isAllowedOrigin = requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin);
  const applyCors = (response: NextResponse) => {
    if (isAllowedOrigin && requestOrigin) {
      response.headers.set('Access-Control-Allow-Origin', requestOrigin);
      response.headers.set('Vary', 'Origin');
    }
  };

  // Request body size validation for API routes
  if (pathname.startsWith('/api/')) {
    const contentLength = parseInt(request.headers.get('content-length') || '0', 10);
    if (contentLength > MAX_REQUEST_BODY_SIZE) {
      const response = NextResponse.json(
        { error: 'Request body too large' },
        { status: 413 }
      );
      applyCors(response);
      applySecurityHeaders(response);
      return response;
    }
  }

  // CORS preflight handling
  if (pathname.startsWith('/api/')) {
    if (request.method === 'OPTIONS') {
      const response = new NextResponse(null, { status: 204 });
      if (isAllowedOrigin) {
        response.headers.set('Access-Control-Allow-Origin', requestOrigin);
        response.headers.set('Vary', 'Origin');
      }
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-ID');
      response.headers.set('Access-Control-Max-Age', '86400');
      applySecurityHeaders(response);
      return response;
    }
  }

  // Rate limiting for API routes
  if (pathname.startsWith('/api/')) {
    // Determine rate limit key: API key prefix or client IP
    const authHeader = request.headers.get('authorization') || '';
    const isApiKeyAuth = authHeader.startsWith(`Bearer ${API_KEY_PREFIX}`);
    let rateLimitKey: string;
    let rateLimitConfig = undefined;

    if (isApiKeyAuth) {
      // Extract prefix for rate limiting (e.g., "cliaas_ab12cd34")
      const rawKey = authHeader.replace(/^Bearer\s+/i, '');
      rateLimitKey = `apikey:${rawKey.slice(0, API_KEY_PREFIX.length + 8)}`;
      rateLimitConfig = API_KEY_RATE_LIMIT;
    } else {
      rateLimitKey = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        || request.headers.get('x-real-ip')
        || 'unknown';
      // All the mails of a provider come from the same few addresses.
      if (!isPublic(pathname) || pathname.startsWith('/api/email/inbound/')) {
        rateLimitKey = `work:${rateLimitKey}`;
        rateLimitConfig = WORK_RATE_LIMIT;
      }
    }

    const result = checkRateLimit(rateLimitKey, rateLimitConfig);
    if (!result.allowed) {
      const rateLimitResponse = NextResponse.json(
        { error: 'Too many requests', retryAfter: result.retryAfter },
        { status: 429 }
      );
      const rlHeaders = getRateLimitHeaders(result, rateLimitConfig);
      for (const [key, value] of Object.entries(rlHeaders)) {
        rateLimitResponse.headers.set(key, value);
      }
      applyCors(rateLimitResponse);
      applySecurityHeaders(rateLimitResponse);
      return rateLimitResponse;
    }
  }

  // On somebody's own machine the program begins with the work, not with its advertisement
  if (pathname === '/' && process.env.CLIAAS_MODE === 'local') return NextResponse.redirect(new URL('/tickets', request.url));

  // Allow public routes (with cleaned headers)
  if (isPublic(pathname)) {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    applyCors(response);
    applySecurityHeaders(response);
    return response;
  }

  // The sample desk: no account, and nothing else within reach
  const sample = request.cookies.get(SAMPLE_COOKIE)?.value;
  if (isSampleId(sample)) {
    const api = pathname.startsWith('/api/');
    if (!isUnder(pathname, api ? SAMPLE_API : SAMPLE_PAGES)) {
      const response = api
        ? NextResponse.json({ error: 'Not part of the sample desk.' }, { status: 403 })
        : NextResponse.redirect(new URL('/tickets', request.url));
      applySecurityHeaders(response);
      return response;
    }
    requestHeaders.set(SAMPLE_HEADER, sample);
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    applySecurityHeaders(response);
    return response;
  }

  // In demo mode (no DB), skip auth entirely
  if (!process.env.DATABASE_URL) {
    // Nobody signs in here, so a page somewhere else must not work at this desk through the browser of whoever reads it.
    if (pathname.startsWith('/api/') && request.headers.get('sec-fetch-site') === 'cross-site') {
      return NextResponse.json({ error: 'Not from another site.' }, { status: 403 });
    }
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    applyCors(response);
    applySecurityHeaders(response);
    return response;
  }

  // API key bearer token passthrough — defer validation to route handler
  const authorizationHeader = requestHeaders.get('authorization') || '';
  if (authorizationHeader.startsWith(`Bearer ${API_KEY_PREFIX}`)) {
    requestHeaders.set('x-auth-type', 'api-key');
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    applyCors(response);
    applySecurityHeaders(response);
    return response;
  }

  // Check session cookie
  const token = request.cookies.get(COOKIE_NAME)?.value;
  const isApiRoute = pathname.startsWith('/api/');

  if (!token) {
    if (isApiRoute) {
      const response = NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
      applyCors(response);
      applySecurityHeaders(response);
      return response;
    }
    const signInUrl = new URL('/sign-in', request.url);
    signInUrl.searchParams.set('next', pathname);
    const response = NextResponse.redirect(signInUrl);
    applySecurityHeaders(response);
    return response;
  }

  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    // Reject intermediate MFA tokens — they cannot be used as full sessions
    if (payload.mfaPending) {
      if (isApiRoute) {
        const response = NextResponse.json(
          { error: 'MFA verification required' },
          { status: 401 }
        );
        response.cookies.delete(COOKIE_NAME);
        applyCors(response);
        applySecurityHeaders(response);
        return response;
      }
      const signInUrl = new URL('/sign-in', request.url);
      signInUrl.searchParams.set('next', pathname);
      const response = NextResponse.redirect(signInUrl);
      response.cookies.delete(COOKIE_NAME);
      applySecurityHeaders(response);
      return response;
    }
    // Attach user info as headers for downstream use
    requestHeaders.set('x-user-id', payload.id as string);
    requestHeaders.set('x-workspace-id', payload.workspaceId as string);
    requestHeaders.set('x-user-role', (payload.role as string) || '');
    requestHeaders.set('x-user-email', (payload.email as string) || '');
    if (payload.tenantId) {
      requestHeaders.set('x-tenant-id', payload.tenantId as string);
    }
    // Propagate RBAC permissions bitfield from JWT
    if (payload.p) {
      requestHeaders.set('x-user-permissions', payload.p as string);
    }
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    applyCors(response);
    applySecurityHeaders(response);
    return response;
  } catch {
    // Invalid/expired token
    if (isApiRoute) {
      const response = NextResponse.json(
        { error: 'Invalid or expired token' },
        { status: 401 }
      );
      response.cookies.delete(COOKIE_NAME);
      applyCors(response);
      applySecurityHeaders(response);
      return response;
    }
    const signInUrl = new URL('/sign-in', request.url);
    signInUrl.searchParams.set('next', pathname);
    const response = NextResponse.redirect(signInUrl);
    response.cookies.delete(COOKIE_NAME);
    applySecurityHeaders(response);
    return response;
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
