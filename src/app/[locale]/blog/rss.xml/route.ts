import { notFound } from 'next/navigation'
import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'

import { getPosts } from '@/entities/post'
import { absoluteUrl } from '@/shared/config/site'
import { localizePath } from '@/shared/i18n/navigation'
import { routing } from '@/shared/i18n/routing'
import { blogFeedPath } from '@/shared/seo/feed'

/**
 * One RSS feed per locale — /en/blog/rss.xml, /ru/blog/rss.xml, … — and the
 * pattern for any localized Route Handler: next/root-params is not available
 * here, so the locale comes from `params`, is validated and passed explicitly.
 *
 * A Route Handler is outside of [locale]/layout.tsx: without its own
 * generateStaticParams the feed would be built on every request.
 */
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export async function GET(_request: Request, { params }: RouteContext<'/[locale]/blog/rss.xml'>) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) notFound()

  const t = await getTranslations({ locale, namespace: 'blog' })
  const tSite = await getTranslations({ locale, namespace: 'site' })

  const items = getPosts(locale).map((post) => {
    const url = absoluteUrl(localizePath(locale, post.href))
    return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(url)}</link>
      <guid>${escapeXml(url)}</guid>
      <pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>
      <description>${escapeXml(post.excerpt)}</description>
    </item>`
  })

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(`${t('title')} | ${tSite('name')}`)}</title>
    <link>${escapeXml(absoluteUrl(localizePath(locale, '/blog')))}</link>
    <description>${escapeXml(t('intro'))}</description>
    <language>${locale}</language>
    <atom:link href="${escapeXml(absoluteUrl(blogFeedPath(locale)))}" rel="self" type="application/rss+xml"/>
${items.join('\n')}
  </channel>
</rss>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } })
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}
