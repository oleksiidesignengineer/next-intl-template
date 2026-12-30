import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { NextIntlClientProvider } from 'next-intl'
import { renderToStaticMarkup } from 'react-dom/server'

import { ContactForm } from '../../src/features/contact/ui/ContactForm'
import { loadMessages } from '../../src/shared/i18n/load-messages'
import { routing } from '../../src/shared/i18n/routing'

// A Client Component outside of Next.js: the provider gets everything that
// request.ts supplies in the app. Clicks and effects are covered by e2e.
describe('ContactForm', () => {
  for (const locale of routing.locales) {
    test(`needs only the contactForm namespace: ${locale}`, async () => {
      const { contactForm } = await loadMessages(locale)
      const html = renderToStaticMarkup(
        <NextIntlClientProvider
          locale={locale}
          messages={{ contactForm }}
          timeZone="UTC"
          // Without it a missing message only prints an error.
          onError={(error) => {
            throw error
          }}
        >
          <ContactForm action={async (state) => state} />
        </NextIntlClientProvider>
      )
      assert.ok(html.includes(`>${contactForm.labels.message}</label>`))
      assert.ok(html.includes(`>${contactForm.submit}</button>`))
    })
  }
})
