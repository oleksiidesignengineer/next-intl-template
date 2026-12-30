'use client'

import { useFormatter, useNow } from 'next-intl'
import { use } from 'react'
import { browser } from 'react-dom'

/**
 * Relative time to a fixed date that stays current on the client — the
 * pattern from next-intl's useNow docs. No messages needed: formatting only
 * uses locale, timeZone and formats, which NextIntlClientProvider inherits
 * from src/shared/i18n/request.ts.
 *
 * Only the browser renders it: use(browser()) suspends on the server, so the
 * HTML holds the fallback of the nearest <Suspense>, which is required. A time
 * rendered by the server is already outdated when the browser hydrates it, and
 * the different text breaks hydration.
 */
export function LiveRelativeTime({ date }: { date: Date }) {
  use(browser())
  const format = useFormatter()
  const now = useNow({ updateInterval: 1000 })

  return <time dateTime={date.toISOString()}>{format.relativeTime(date, now)}</time>
}
