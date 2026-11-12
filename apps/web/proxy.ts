import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import createNextIntlMiddleware from 'next-intl/middleware';

import { routing } from '@kit/i18n/routing';
import { getSafeRedirectPath } from '@kit/shared/utils';
import { createMiddlewareClient } from '@kit/supabase/middleware-client';

import pathsConfig from '~/config/paths.config';

const NEXT_ACTION_HEADER = 'next-action';

// The sites that may show the widget's chat (/embed) in an iframe, space separated, read
// when the server starts (deploy/RUNBOOK.md). No other page may be framed by anyone.
const EMBED_ORIGINS = (process.env.EMBED_ORIGINS ?? '')
  .split(/\s+/)
  .filter(Boolean);

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|images|locales|assets|sitemap.xml|robots.txt|api/*).*)',
  ],
};

// create i18n middleware once at module scope
const handleI18nRouting = createNextIntlMiddleware(routing);

// In another site's iframe the browser keeps the language cookie back, so a guess from the
// browser's languages would overrule the widget's choice and its EN switch. The address decides.
const handleEmbedI18nRouting = createNextIntlMiddleware({
  ...routing,
  localeDetection: false,
});

const getUser = (request: NextRequest, response: NextResponse) => {
  const supabase = createMiddlewareClient(request, response);

  return supabase.auth.getClaims();
};

export default async function proxy(request: NextRequest) {
  const embed = getNormalizedPathname(request.nextUrl.pathname) === '/embed';
  const secureHeaders = await createSecureHeaders(embed ? EMBED_ORIGINS : []);

  // Next.js finds the nonce in the request's policy and puts it on its own scripts, and
  // the layout reads x-nonce. next-intl copies the request headers when it forwards, so
  // both go on the request before it runs.
  if (secureHeaders) {
    for (const name of ['content-security-policy', 'x-nonce']) {
      const value = secureHeaders.get(name);

      if (value) {
        request.headers.set(name, value);
      }
    }
  }

  // run next-intl middleware first to get the i18n-aware response
  const response = (embed ? handleEmbedI18nRouting : handleI18nRouting)(
    request,
  );

  // the browser gets every security header on the i18n response
  for (const [key, value] of secureHeaders?.entries() ?? []) {
    response.headers.set(key, value);
  }

  // set a unique request ID for each request
  // this helps us log and trace requests
  setRequestId(request);

  // handle patterns for specific routes
  const handlePattern = await matchUrlPattern(request);

  // if a pattern handler exists, call it
  if (handlePattern) {
    const patternHandlerResponse = await handlePattern(request, response);

    // if a pattern handler returns a response, return it
    if (patternHandlerResponse) {
      return patternHandlerResponse;
    }
  }

  // append the action path to the request headers
  // which is useful for knowing the action path in server actions
  if (isServerAction(request)) {
    response.headers.set('x-action-path', request.nextUrl.pathname);
  }

  // if no pattern handler returned a response,
  // return the session response
  return response;
}

function isServerAction(request: NextRequest) {
  const headers = new Headers(request.headers);

  return headers.has(NEXT_ACTION_HEADER);
}

/**
 * Define URL patterns and their corresponding handlers.
 */
async function getPatterns() {
  let URLPattern = globalThis.URLPattern;

  if (!URLPattern) {
    const { URLPattern: polyfill } = await import('urlpattern-polyfill');
    URLPattern = polyfill as typeof URLPattern;
  }

  return [
    {
      pattern: new URLPattern({ pathname: '/auth/*?' }),
      handler: async (req: NextRequest, res: NextResponse) => {
        const { data } = await getUser(req, res);

        // the user is logged out, so we don't need to do anything
        if (!data?.claims) {
          return;
        }

        const nextPath = getSafeRedirectPath(
          req.nextUrl.searchParams.get('next'),
          pathsConfig.app.home,
        );

        return NextResponse.redirect(
          new URL(nextPath, req.nextUrl.origin).href,
        );
      },
    },
    {
      pattern: new URLPattern({ pathname: '/home/*?' }),
      handler: async (req: NextRequest, res: NextResponse) => {
        const { data } = await getUser(req, res);
        const { origin, pathname: next } = req.nextUrl;

        // If user is not logged in, redirect to sign in page.
        if (!data?.claims) {
          const signIn = pathsConfig.auth.signIn;
          const redirectPath = `${signIn}?next=${next}`;

          return NextResponse.redirect(new URL(redirectPath, origin).href);
        }
      },
    },
  ];
}

/**
 * Match URL patterns to specific handlers.
 * @param request
 */
async function matchUrlPattern(request: NextRequest) {
  const patterns = await getPatterns();
  const input = getNormalizedPathname(request.nextUrl.pathname);

  for (const pattern of patterns) {
    const patternResult = pattern.pattern.exec(input, request.nextUrl.origin);

    if (patternResult !== null && 'pathname' in patternResult) {
      return pattern.handler;
    }
  }
}

function getNormalizedPathname(pathname: string) {
  const localePrefix = getLocalePrefix(pathname);

  if (!localePrefix) {
    return pathname;
  }

  const normalizedPathname = pathname.slice(localePrefix.length);

  return normalizedPathname || '/';
}

function getLocalePrefix(pathname: string) {
  for (const locale of routing.locales) {
    const prefix = `/${locale}`;

    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return prefix;
    }
  }

  return null;
}

/**
 * Set a unique request ID for each request.
 * @param request
 */
function setRequestId(request: Request) {
  request.headers.set('x-correlation-id', crypto.randomUUID());
}

/**
 * Content Security Policy with a nonce, plus the other security headers (NFR-SEC-07).
 * On unless ENABLE_STRICT_CSP=false, so a missing setting can never turn them off.
 */
async function createSecureHeaders(frameAncestors: string[]) {
  if (process.env.ENABLE_STRICT_CSP === 'false') {
    return null;
  }

  const { createCspResponse } = await import('./lib/create-csp-response');
  const cspResponse = await createCspResponse(frameAncestors);

  return cspResponse?.headers ?? null;
}
