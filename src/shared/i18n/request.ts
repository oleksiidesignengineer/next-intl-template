import { notFound } from 'next/navigation'
import * as rootParams from 'next/root-params'
import { IntlErrorCode, hasLocale } from 'next-intl'
import { getRequestConfig } from 'next-intl/server'

import { TIME_ZONE, formats } from './formats'
import { loadMessages } from './load-messages'
import { routing } from './routing'

export default getRequestConfig(async ({ locale }) => {
  // `locale` is an explicit override from the caller — e.g.
  // getTranslations({ locale, namespace }) in a Server Action or Route
  // Handler, where next/root-params is not available (Next.js plans support
  // for Route Handlers only).
  if (!locale) {
    // The value of the [locale] segment of the root layout. Works during
    // static rendering — no setRequestLocale needed in pages/layouts.
    const param = await rootParams.locale()
    if (!hasLocale(routing.locales, param)) notFound()
    locale = param
  }

  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: TIME_ZONE,
    // No global `now`: with cacheComponents new Date() during prerendering fails
    // the build, and on a static page it would be the time of the build anyway.
    // Relative times get an explicit reference date on the server, or useNow()
    // inside <Suspense> on the client (see demo/formats).
    formats,
    onError(error) {
      if (error.code === IntlErrorCode.MISSING_MESSAGE) {
        // Missing keys are already backfilled from the default locale (see
        // loadMessages), so reaching this means the key is missing in en.json
        // too — a real bug, not an untranslated string.
        console.error('[next-intl] Missing message:', error.message)
        return
      }
      // Wire both branches to your error tracker (Sentry, etc.) in production.
      console.error('[next-intl]', error)
    },
    // Only applies to Server Components: functions can't cross to the client,
    // so Client Components use next-intl's default (`namespace.key`).
    getMessageFallback({ namespace, key }) {
      const path = [namespace, key].filter(Boolean).join('.')
      return process.env.NODE_ENV === 'development' ? `[!${path}]` : path
    },
  }
})
