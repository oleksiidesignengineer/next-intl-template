import type { Locale } from 'next-intl'

import { absoluteUrl } from '@/shared/config/site'
import { localizePath } from '@/shared/i18n/navigation'
import { routing } from '@/shared/i18n/routing'

/**
 * Canonical internal href of a page: '/about'. A page whose href differs by
 * locale (slugs from a CMS) or that exists only in some locales passes a map:
 * { en: '/blog/hello-world', ru: '/blog/privet-mir' }.
 */
export type LocalizedHref = string | Partial<Record<Locale, string>>

/**
 * Absolute URL of the page in every locale it exists in, plus `x-default` (the
 * variant for users whose language matches none of the locales — the default
 * locale; left out when the page doesn't exist in it).
 * Shared by page metadata and sitemap.xml so both emit identical hreflang sets.
 *
 * The `pathnames` mapping is applied per locale ('/about' → '/ru/o-nas').
 */
export function buildLanguageUrls(
  href: LocalizedHref
): Partial<Record<Locale | 'x-default', string>> {
  const urls: Partial<Record<Locale | 'x-default', string>> = {}
  for (const locale of routing.locales) {
    const localeHref = typeof href === 'string' ? href : href[locale]
    if (localeHref) urls[locale] = absoluteUrl(localizePath(locale, localeHref))
  }
  const fallback = urls[routing.defaultLocale]
  return fallback ? { ...urls, 'x-default': fallback } : urls
}

/** `alternates` for Metadata: self-referencing canonical + hreflang for all language versions. */
export function buildAlternates(locale: Locale, href: LocalizedHref) {
  const languages = buildLanguageUrls(href)
  return { canonical: languages[locale], languages }
}
