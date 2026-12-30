import type { Locale, useFormatter, useTranslations } from 'next-intl'

/**
 * Checked by `npm run typecheck` and `next build`, never executed. If the types
 * get loose (createMessagesDeclaration in next.config.ts, AppConfig in
 * src/global.d.ts), nothing else fails: the unused `@ts-expect-error` does.
 */
export function strictTypes(
  t: ReturnType<typeof useTranslations<'plurals'>>,
  format: ReturnType<typeof useFormatter>
) {
  // @ts-expect-error -- unknown key
  t('itms')
  // @ts-expect-error -- {count, plural, …} takes a number
  t('items', { count: '1' })
  // @ts-expect-error -- unknown format name
  format.dateTime(new Date(0), 'shrt')
  // @ts-expect-error -- unknown locale
  const locale: Locale = 'xx'
  return locale
}
