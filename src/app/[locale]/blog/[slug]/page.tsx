import { notFound } from 'next/navigation'
import { getFormatter, getLocale, getTranslations } from 'next-intl/server'

import { findPost, getAllSlugs } from '@/entities/post'
import { TEXT_DIRECTION } from '@/shared/config/locales'
import { redirect } from '@/shared/i18n/navigation'
import { buildPageMetadata } from '@/shared/seo/metadata'
import Link from '@/shared/ui/Link'

type Props = PageProps<'/[locale]/blog/[slug]'>

// Every locale gets the slugs of ALL languages, not only its own. The proxy
// sends a Russian browser from the English /blog/hello-world to
// /ru/blog/hello-world, and the language switcher keeps the current slug too:
// without these pages both would end in a 404. The page redirects such a slug
// to its own one. The locale values come from [locale]/layout.tsx.
export function generateStaticParams() {
  return getAllSlugs().map((slug) => ({ slug }))
}

// An unknown slug is a real 404. By default the shell of the page is streamed
// first, and its status 200 is already sent when notFound() runs (a soft 404).
// 'navigation' makes Next.js wait for the finished static page; in return the
// page can't read cookies(), headers() or uncached data.
export const ensureStatic = 'navigation'

// The whole page depends on the slug, so `next dev` asks for <Suspense> around
// it. Not here: React moves a long <Suspense> content into a hidden <div> that
// only JavaScript reveals, and the article would be missing without it. The
// links in blog/page.tsx prefetch the finished page instead.
export const instant = false

// Next.js passes params percent-encoded ('%D0%BF…'), so a non-ASCII slug
// matches nothing until it is decoded. A slug with a literal percent sign
// (/blog/100%25) can also arrive decoded already and make decodeURIComponent
// throw: such a slug is used as it is, or the answer would be 500, not 404.
async function getSlug(params: Props['params']) {
  const { slug } = await params
  try {
    return decodeURIComponent(slug)
  } catch {
    return slug
  }
}

export async function generateMetadata({ params }: Props) {
  const post = findPost(await getLocale(), await getSlug(params))
  if (!post) {
    // The tab title of the localized 404 comes from the page that called
    // notFound() (see also [...rest]/page.tsx).
    const t = await getTranslations('notFound')
    return { title: t('title') }
  }

  return buildPageMetadata({
    href: post.hrefs,
    contentLocale: post.contentLocale,
    title: post.title,
    description: post.excerpt,
  })
}

export default async function BlogPostPage({ params }: Props) {
  const slug = await getSlug(params)
  const locale = await getLocale()
  const post = findPost(locale, slug)
  if (!post) notFound()
  // Slug of another language → the slug of this one. Untyped href: the same
  // deliberate cast as in @/shared/ui/Link.
  if (post.slug !== slug) redirect({ href: post.href as never, locale })

  const t = await getTranslations('blog')
  const format = await getFormatter()
  const { contentLocale } = post

  return (
    <article className="max-w-2xl space-y-6">
      <p className="text-xs text-gray-500">
        {t('publishedOn', { date: new Date(post.publishedAt) })}
      </p>

      {contentLocale !== locale && (
        <p role="note" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
          {t('notTranslated', { language: format.displayName(contentLocale, { type: 'language' }) })}
        </p>
      )}

      {/* The text may be in another language than <html lang>: screen readers,
          hyphenation and text direction follow the nearest lang/dir. */}
      <div lang={contentLocale} dir={TEXT_DIRECTION[contentLocale]} className="space-y-6">
        <header className="space-y-2">
          <h1 className="text-3xl font-bold">{post.title}</h1>
          <p className="text-lg text-gray-600">{post.excerpt}</p>
        </header>

        {post.body.split('\n\n').map((paragraph, idx) => (
          <p key={idx} className="text-gray-800 whitespace-pre-line">
            {paragraph}
          </p>
        ))}
      </div>

      <p>
        <Link href="/blog" className="text-blue-600 hover:underline">
          {/* Decorative arrow: mirrored in RTL, kept out of the link's name. */}
          <span aria-hidden className="inline-block rtl:-scale-x-100">
            ←
          </span>{' '}
          {t('title')}
        </Link>
      </p>
    </article>
  )
}
