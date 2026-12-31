import type { Locale } from 'next-intl'

/**
 * Path of the localized RSS feed from src/app/[locale]/blog/rss.xml/route.ts.
 * Always prefixed, even for the default locale: the proxy skips paths with a
 * dot (src/proxy.ts), so there is no rewrite from /blog/rss.xml to /en/….
 */
export function blogFeedPath(locale: Locale): string {
  return `/${locale}/blog/rss.xml`
}

/**
 * Text for an XML element or attribute. Control characters are dropped: XML 1.0
 * can't express them even as &#11;, and one vertical tab pasted from Word into a
 * CMS title would make the whole feed unreadable.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}
