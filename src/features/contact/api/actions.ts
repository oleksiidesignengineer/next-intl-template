'use server'

import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'

import { routing } from '@/shared/i18n/routing'

import { buildContactSchema } from '../model/schema'

import { buildConfirmationEmail } from './confirmation-email'

type ContactValues = z.input<ReturnType<typeof buildContactSchema>>

export type ContactFormState =
  | { status: 'idle' }
  | { status: 'success' }
  | {
      status: 'error'
      fieldErrors?: Partial<Record<keyof ContactValues, string>>
      formError?: string
      // Echoed back so the form can keep what the user typed: React resets a
      // <form action> after EVERY submission, including failed ones.
      values: ContactValues
    }

/**
 * The locale is the first, bound argument: next/root-params is not available
 * in Server Actions, so the page binds it — submitContact.bind(null, locale)
 * in contact/page.tsx. Bound arguments travel through the client, so validate.
 */
export async function submitContact(
  requestedLocale: string,
  _prevState: ContactFormState,
  formData: FormData
): Promise<ContactFormState> {
  const locale = hasLocale(routing.locales, requestedLocale)
    ? requestedLocale
    : routing.defaultLocale
  const t = await getTranslations({ locale, namespace: 'contact.errors' })

  const values: ContactValues = {
    email: readText(formData, 'email'),
    message: readText(formData, 'message'),
  }
  const parsed = buildContactSchema(t).safeParse(values)

  if (!parsed.success) {
    // First message per field; the messages are already translated.
    const { fieldErrors } = z.flattenError(parsed.error)
    return {
      status: 'error',
      fieldErrors: { email: fieldErrors.email?.[0], message: fieldErrors.message?.[0] },
      values,
    }
  }

  try {
    // The action runs on the server, so secrets stay on the server. In a real
    // project add a rate limit or captcha: the address is not verified.
    await saveMessage(parsed.data)
  } catch (error) {
    console.error('[contact] message not saved', error)
    return { status: 'error', formError: t('unknown'), values }
  }

  try {
    const email = await buildConfirmationEmail(locale, new Date())
    await sendEmail({ to: parsed.data.email, ...email })
  } catch (error) {
    // The message is stored. An error here would make the visitor send it twice.
    console.error('[contact] confirmation not sent', error)
  }
  return { status: 'success' }
}

/** Browsers send a line break of a <textarea> as CRLF: one character for the visitor, two for the limit. */
function readText(formData: FormData, name: string) {
  const value = formData.get(name)
  return typeof value === 'string' ? value.replaceAll('\r\n', '\n') : ''
}

/** Stub: store the message or forward it to your team, or it is lost. */
async function saveMessage(message: ContactValues) {
  if (process.env.NODE_ENV === 'development') console.info('[contact]', message)
}

/** Stub: replace it with your email provider. In dev it prints the email. */
async function sendEmail(email: { to: string; subject: string; html: string }) {
  if (process.env.NODE_ENV === 'development') console.info('[email]', email)
  await new Promise((resolve) => setTimeout(resolve, 500))
}
