import type { Formats } from 'next-intl'

/**
 * Global formats and the time zone, shared across the whole app. Used by
 * request.ts for pages and passed explicitly to createTranslator for emails:
 * request.ts can't be imported outside of a Next.js render.
 *
 * The type augments `AppConfig['Formats']` in src/global.d.ts — that makes
 * named format strings ('short', 'currency', …) type-checked and autocompleted
 * at every `format.dateTime(date, 'short')` call site.
 *
 * A name that matches a built-in ICU style (`short`, `long`, `currency`,
 * `percent`, …) is also applied to that style inside messages (merged with it
 * field by field), e.g. `{date, date, long}` in blog.publishedOn uses `long`
 * below.
 */
export const formats = {
  dateTime: {
    short: { day: 'numeric', month: 'short', year: 'numeric' },
    long: { day: 'numeric', month: 'long', year: 'numeric' },
    // The styles of the locale: "8:05 PM" in en, "08:05" in ru/uk. With hour:
    // 'numeric' Node writes "8:05" there and Firefox "08:05": a hydration error.
    withTime: { dateStyle: 'long', timeStyle: 'short' },
  },
  number: {
    currency: { style: 'currency', currency: 'EUR' },
    percent: { style: 'percent', maximumFractionDigits: 1 },
  },
} satisfies Formats

/** Without it dates follow the zone of the server, which is usually UTC. */
export const TIME_ZONE = 'Europe/Kyiv'
