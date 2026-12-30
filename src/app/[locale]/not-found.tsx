import { useTranslations } from 'next-intl'

import Link from '@/shared/ui/Link'

/**
 * Localized 404 inside [locale]: rendered for notFound() from pages of this
 * segment and, via [...rest]/page.tsx, for every unknown URL inside a locale:
 * /ru/foo.
 *
 * A Server Component: next-intl's useTranslations works in non-async Server
 * Components too, so the `notFound` namespace never ships to the client.
 *
 * The tab title comes from generateMetadata of the page that called notFound()
 * ([...rest] or blog/[slug]): metadata exported here would not reach it. The
 * page is noindex, Next.js adds that itself.
 */
export default function NotFound() {
  const t = useTranslations('notFound')
  return (
    <section className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4">
      <div className="text-8xl font-bold text-gray-500">404</div>
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-gray-500">{t('description')}</p>
      <Link href="/" className="text-blue-600 hover:underline">
        {t('home')}
      </Link>
    </section>
  )
}
