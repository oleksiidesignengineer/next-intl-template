'use client'

// Global error boundary. Catches errors thrown while rendering the root
// layout — [locale]/layout.tsx, including SiteHeader and the client parts in
// it — which [locale]/error.tsx CANNOT catch, because an error boundary never
// wraps the layout of its own segment. (Pages are static: an error there at
// build time fails `next build` instead; this covers request-time renders and
// client-side errors in the layout.)
//
// When active this file REPLACES the root layout, so it must render its own
// <html>/<body>, and useTranslations has no messages here (NextIntlClientProvider
// lives below it) — hence the texts in this file. The locale is still in the
// URL. Error boundaries must be Client Components, and `metadata` is unsupported
// here. See docs/09-error-pages.md.

import { type Locale, hasLocale } from 'next-intl'
import type { ErrorInfo } from 'next/error'
import { useParams } from 'next/navigation'
import { useEffect } from 'react'

import { TEXT_DIRECTION } from '@/shared/config/locales'
import { routing } from '@/shared/i18n/routing'

// A Record: a new locale is a type error until it has its texts.
const TEXT: Record<Locale, { title: string; description: string; retry: string }> = {
  en: {
    title: 'Something went wrong',
    description: 'An unexpected error occurred. Please try again.',
    retry: 'Try again',
  },
  ru: {
    title: 'Что-то пошло не так',
    description: 'Произошла непредвиденная ошибка. Попробуй ещё раз.',
    retry: 'Попробовать снова',
  },
  uk: {
    title: 'Щось пішло не так',
    description: 'Сталася неочікувана помилка. Спробуй ще раз.',
    retry: 'Спробувати знову',
  },
}

// `retry` is stable since Next.js 16.3 (was `unstable_retry`).
export default function GlobalError({ error, retry }: Pick<ErrorInfo, 'error' | 'retry'>) {
  useEffect(() => {
    // Wire this to your error tracker (Sentry, etc.) in production.
    console.error(error)
  }, [error])

  const { locale: param } = useParams<{ locale?: string }>()
  const locale = hasLocale(routing.locales, param) ? param : routing.defaultLocale
  const text = TEXT[locale]

  return (
    <html lang={locale} dir={TEXT_DIRECTION[locale]}>
      <title>{text.title}</title>
      <body
        style={{
          fontFamily:
            'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: 0,
        }}
      >
        <main style={{ textAlign: 'center', padding: '2rem' }}>
          {/* The page is replaced without a load: only role="alert" tells a
              screen reader about it. */}
          <div role="alert">
            <h1 style={{ fontSize: '2rem', margin: 0 }}>{text.title}</h1>
            <p style={{ color: '#4b5563' }}>{text.description}</p>
            <button
              type="button"
              onClick={() => retry()}
              style={{
                marginTop: '1rem',
                padding: '0.5rem 1rem',
                background: '#2563eb',
                color: '#fff',
                border: 0,
                borderRadius: '0.375rem',
                cursor: 'pointer',
              }}
            >
              {text.retry}
            </button>
          </div>
        </main>
      </body>
    </html>
  )
}
