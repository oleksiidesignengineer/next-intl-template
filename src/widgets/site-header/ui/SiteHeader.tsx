import { getTranslations } from 'next-intl/server'
import { Suspense } from 'react'

import { LangSwitcher } from '@/features/locale-switch'
import { LOCALE_NATIVE_NAMES } from '@/shared/config/locales'
import { routing } from '@/shared/i18n/routing'
import Link from '@/shared/ui/Link'

import { NavLink } from './NavLink'

const NAV_ITEMS = [
  { href: '/', key: 'home' },
  { href: '/about', key: 'about' },
  { href: '/blog', key: 'blog' },
  { href: '/contact', key: 'contact' },
  { href: '/demo/plurals', key: 'plurals' },
  { href: '/demo/formats', key: 'formats' },
] as const

export default async function SiteHeader() {
  const t = await getTranslations('header')
  const tCommon = await getTranslations('common')

  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="container mx-auto px-4 py-3 flex items-center justify-between gap-4">
        <nav aria-label={t('navLabel')} className="flex flex-wrap items-center gap-4 text-sm">
          {/* <Suspense>: NavLink reads the URL, see the switcher below. */}
          {NAV_ITEMS.map(({ href, key }) => (
            <Suspense key={href} fallback={<Link href={href}>{t(key)}</Link>}>
              <NavLink href={href}>{t(key)}</NavLink>
            </Suspense>
          ))}
        </nav>
        {/* Labels are passed from the server: the switcher needs no messages on
            the client, and native names are computed once, by the server's ICU.
            <Suspense>: the switcher reads the URL (usePathname, useParams). On
            pre-rendered pages it is in the HTML anyway, but with cacheComponents
            a dynamic route without generateStaticParams doesn't build without it. */}
        <Suspense>
          <LangSwitcher
            label={tCommon('languageSwitcher')}
            options={routing.locales.map((locale) => ({
              locale,
              name: LOCALE_NATIVE_NAMES[locale],
            }))}
          />
        </Suspense>
      </div>
    </header>
  )
}
