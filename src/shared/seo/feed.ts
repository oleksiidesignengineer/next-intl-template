import type { Locale } from 'next-intl'

/**
 * Path of the localized RSS feed from src/app/[locale]/blog/rss.xml/route.ts.
 * Always prefixed, even for the default locale: the proxy skips paths with a
 * dot (src/proxy.ts), so there is no rewrite from /blog/rss.xml to /en/….
 */
export function blogFeedPath(locale: Locale): string {
  return `/${locale}/blog/rss.xml`
}
