import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { buildConfirmationEmail } from '../../src/features/contact/api/confirmation-email'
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

  test('messages load outside of Next.js', async () => {
    assert.equal((await loadMessages('ru')).blog.title, 'Блог')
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
      // The day in TIME_ZONE, whatever the zone of the machine.
      assert.match(html, /16/)
      assert.doesNotMatch(html, /15/)
      // Every tag of the message is replaced, none is left as text.
      assert.doesNotMatch(html, /<\/?link>|contactEmail/)
    })
  }
})
