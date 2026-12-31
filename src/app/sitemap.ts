import type { MetadataRoute } from 'next'

import { getAllPosts, getPostHrefs } from '@/entities/post'
import { routing } from '@/shared/i18n/routing'
import { type LocalizedHref, buildLanguageUrls } from '@/shared/seo/alternates'

// Demo routes (/demo/*) are excluded — they're showcase scaffolding and
// carry `noindex` (see buildPageMetadata({ noindex: true })).
const STATIC_PAGES = ['/', '/about', '/blog', '/contact'] as const

/**
 * One <url> per page per locale it exists in, each listing the full hreflang set
 * (including itself and x-default) — the shape Google documents for
 * localized sitemaps. Uses the same URLs as the pages' <link rel="alternate">.
 */
function entriesFor(href: LocalizedHref): MetadataRoute.Sitemap {
  const languages = buildLanguageUrls(href)
  return routing.locales.flatMap((locale) => {
    const url = languages[locale]
    return url ? [{ url, alternates: { languages } }] : []
  })
}

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...STATIC_PAGES.flatMap(entriesFor),
    ...getAllPosts().flatMap((post) => entriesFor(getPostHrefs(post))),
  ]
}
