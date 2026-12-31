import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { buildConfirmationEmail } from '../../src/features/contact/api/confirmation-email'
import { TIME_ZONE, formats } from '../../src/shared/i18n/formats'
import { loadMessages, mergeMessages } from '../../src/shared/i18n/load-messages'
import { routing } from '../../src/shared/i18n/routing'

describe('message fallback', () => {
  test('is per key: a partially translated namespace keeps its other keys', () => {
    const en = { blog: { title: 'Blog', intro: 'Intro', labels: { a: 'A', b: 'B' } }, site: 'Site' }
    const ru = { blog: { title: 'Блог', labels: { b: 'Б' } } }
    assert.deepEqual(mergeMessages(en, ru), {
      blog: { title: 'Блог', intro: 'Intro', labels: { a: 'A', b: 'Б' } },
      site: 'Site',
    })
    // The shared, cached dictionaries must not be modified.
    assert.equal(en.blog.title, 'Blog')
  })

  test('loadMessages takes a missing key from the default locale, also outside of Next.js', async (t) => {
    const { title } = (await loadMessages(routing.defaultLocale)).notFound
    for (const locale of routing.locales.filter((other) => other !== routing.defaultLocale)) {
      // The imported JSON is shared with loadMessages, so the key is put back.
      const { notFound } = (await import(`../../src/shared/i18n/messages/${locale}.json`)).default
      const own = { ...notFound }
      t.after(() => Object.assign(notFound, own))
      assert.equal((await loadMessages(locale)).notFound.title, own.title, locale)
      delete notFound.title
      const merged = (await loadMessages(locale)).notFound
      assert.deepEqual(merged, { ...own, title }, locale)
    }
  })
})

describe('confirmation email', () => {
  // Late evening in UTC, already the next day in TIME_ZONE.
  const receivedAt = new Date('2026-03-15T22:30:00Z')

  for (const locale of routing.locales) {
    test(`is in the language of the recipient: ${locale}`, async () => {
      const { subject, html } = await buildConfirmationEmail(locale, receivedAt)
      const messages = await loadMessages(locale)
      assert.equal(subject, messages.contactEmail.subject)
      assert.match(html, new RegExp(`<html lang="${locale}" dir="(ltr|rtl)">`))
      assert.match(html, new RegExp(`<a href="[^"]+/${locale}">`))
      // The day in TIME_ZONE, whatever the zone of the machine. Not just "16":
      // Farsi has digits and a calendar of its own.
      const day = new Intl.DateTimeFormat(locale, { ...formats.dateTime.long, timeZone: TIME_ZONE })
      assert.ok(html.includes(day.format(receivedAt)), html)
      // Every tag of the message is replaced, none is left as text.
      assert.doesNotMatch(html, /<\/?link>|contactEmail/)
    })
  }
})
