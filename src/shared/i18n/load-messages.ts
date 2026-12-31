import type { Locale, Messages } from 'next-intl'

import { routing } from './routing'

type Dictionary = Record<string, unknown>

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Deep-merge translation dictionaries: values from `override` win, but any key
 * missing or empty there falls back to `base`. Recurses into nested namespaces so the
 * fallback is PER-KEY, not per-namespace — a shallow `{ ...base, ...override }`
 * would drop sibling keys whenever a namespace is only partially translated.
 */
export function mergeMessages(base: Dictionary, override: Dictionary): Dictionary {
  const result: Dictionary = { ...base }
  for (const [key, value] of Object.entries(override)) {
    // Translation services can export an untranslated string as ''.
    if (value === '' && key in base) continue
    const baseValue = result[key]
    result[key] =
      isDictionary(baseValue) && isDictionary(value) ? mergeMessages(baseValue, value) : value
  }
  return result
}

/**
 * Load messages for `locale`, falling back to the default locale for any key
 * the target locale is missing or has as an empty string. So a key present in en.json but absent from
 * ru.json renders its English text on /ru instead of the raw key path.
 *
 * next-intl does NOT perform cross-locale fallback on its own (it loads only
 * the active locale to keep the bundle lean). We opt in here by merging the
 * default-locale dictionary underneath the active one.
 *
 * Kept apart from request.ts, which only runs inside a Next.js render (it reads
 * next/root-params): emails, cron jobs, queue workers and unit tests load the
 * same messages from here.
 */
export async function loadMessages(locale: Locale): Promise<Messages> {
  const messages = (await import(`./messages/${locale}.json`)).default
  if (locale === routing.defaultLocale) return messages

  const fallback = (await import(`./messages/${routing.defaultLocale}.json`)).default
  return mergeMessages(fallback, messages) as Messages
}
