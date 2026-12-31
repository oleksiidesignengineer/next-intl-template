import { getLocale, getTranslations } from 'next-intl/server'

import { getPosts } from '@/entities/post'
import { absoluteUrl } from '@/shared/config/site'
import { blogFeedPath } from '@/shared/seo/feed'
import { buildPageMetadata } from '@/shared/seo/metadata'
import Link from '@/shared/ui/Link'

export async function generateMetadata() {
  const locale = await getLocale()
  const t = await getTranslations('blog')
  const metadata = await buildPageMetadata({
    href: '/blog',
    title: t('title'),
    description: t('intro'),
  })
  // <link rel="alternate" type="application/rss+xml">: feed readers find the
  // feed of this language from the page URL.
  const types = { 'application/rss+xml': [{ url: absoluteUrl(blogFeedPath(locale)), title: t('title') }] }
  return { ...metadata, alternates: { ...metadata.alternates, types } }
}

export default async function BlogIndexPage() {
  const t = await getTranslations('blog')
  // Only posts translated into this locale.
  const posts = getPosts(await getLocale())

  return (
    <section className="space-y-6 max-w-2xl">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        <p className="text-gray-600">{t('intro')}</p>
      </header>

      {posts.length === 0 && <p className="text-gray-500">{t('noResults')}</p>}

      <ul className="space-y-6">
        {posts.map((post) => (
          <li key={post.slug} className="border-b border-gray-200 pb-6">
            <p className="text-xs text-gray-500 mb-1">
              {t('publishedOn', { date: new Date(post.publishedAt) })}
            </p>
            <h2 className="text-xl font-semibold">
              {/* By default only the part shared by all posts is prefetched
                  (partialPrefetching). A post is static, so load it whole. */}
              <Link href={post.href} prefetch className="text-blue-600 hover:underline">
                {post.title}
              </Link>
            </h2>
            <p className="text-gray-700 mt-1">{post.excerpt}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
