import { type Locale, createTranslator } from 'next-intl'

import { TEXT_DIRECTION } from '@/shared/config/locales'
import { absoluteUrl } from '@/shared/config/site'
import { TIME_ZONE, formats } from '@/shared/i18n/formats'
import { loadMessages } from '@/shared/i18n/load-messages'

/**
 * Confirmation email in the language of the recipient.
 *
 * createTranslator doesn't need a Next.js request, unlike getTranslations from
 * next-intl/server. So the same builder works in a Server Action, a cron job
 * and a queue worker: only the locale (e.g. from the user's profile) is needed.
 */
export async function buildConfirmationEmail(locale: Locale, receivedAt: Date) {
  const t = createTranslator({
    locale,
    messages: await loadMessages(locale),
    namespace: 'contactEmail',
    // Nothing comes from request.ts here. Without them the date below would be
    // in the zone of the server and in the built-in ICU style.
    formats,
    timeZone: TIME_ZONE,
    // Better a failed job than an email with a message key instead of the text.
    onError(error) {
      throw error
    },
  })
  const body = t.markup('body', {
    date: receivedAt,
    p: (chunks) => `<p>${chunks}</p>`,
    // Always with the locale prefix, also for the default locale: /en makes the
    // proxy store the language and drop the prefix, while a bare / would open
    // in the language of the recipient's browser.
    link: (chunks) => `<a href="${absoluteUrl(`/${locale}`)}">${chunks}</a>`,
    // t.markup doesn't escape values: escape user input before passing it here.
  })

  // Twice, because some webmail clients drop <html> and <body>.
  const lang = `lang="${locale}" dir="${TEXT_DIRECTION[locale]}"`

  return {
    subject: t('subject'),
    html: `<!doctype html><html ${lang}><body><div ${lang}>${body}</div></body></html>`,
  }
}
