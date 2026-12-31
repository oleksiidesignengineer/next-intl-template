import type { NextRequest } from 'next/server'
import createMiddleware from 'next-intl/middleware'

import { routing } from './shared/i18n/routing'

const byVisitor = createMiddleware(routing)
const byUrl = createMiddleware({ ...routing, localeDetection: false })

/**
 * Only a page load follows the visitor's language. Requests of the client router
 * (prefetches, navigations, Server Actions) keep the language of their URL: if
 * NEXT_LOCALE changes in another tab, a redirect to the other language makes the
 * router of an open page repeat its prefetches forever. Not for `localePrefix:
 * 'never'`: a URL says nothing about the language there (docs/08-pathnames.md).
 */
function handleI18nRouting(request: NextRequest) {
  return request.headers.get('sec-fetch-dest') === 'empty' ? byUrl(request) : byVisitor(request)
}

export default handleI18nRouting

export const config = {
  // Run on every page path EXCEPT:
  // - the /api segment (/api, /api/… — but not /apiary), /_next…, /_vercel…;
  // - paths with a dot: /favicon.ico, /sitemap.xml, /robots.txt;
  // - an `opengraph-image` segment at any depth (/en/opengraph-image): served
  //   as-is, so `as-needed` doesn't redirect /en/… away (src/shared/seo/og-image.ts).
  // Excluded paths skip ALL proxy logic — keep that in mind when composing
  // auth or CSP into this file. tests/unit/proxy-matcher.test.ts pins it down.
  matcher: '/((?!api(?:/|$)|_next|_vercel|(?:.*/)?opengraph-image(?:/|$)|.*\\..*).*)',
}
