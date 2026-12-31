import { getTranslations } from 'next-intl/server'
import { z } from 'zod'

const MESSAGE_MIN = 10
const MESSAGE_MAX = 1000

// The default pattern of z.email() with letters of any language: the original
// refuses user@пошта.укр, also in the form user@xn--80a1acn3a.xn--j1amh.
const EMAIL =
  /^(?:[\p{L}\p{M}\p{N}_'+-]+\.)*[\p{L}\p{M}\p{N}_'+-]*[\p{L}\p{M}\p{N}_+-]@(?:[\p{L}\p{N}][\p{L}\p{M}\p{N}-]*\.)+(?:\p{L}[\p{L}\p{M}]+|xn--[a-z0-9-]+)$/iu

type ContactErrorsT = Awaited<ReturnType<typeof getTranslations<'contact.errors'>>>

/**
 * Builds the contact-form validation schema with translated error messages.
 *
 * It's a factory (not a static export) because the messages come from
 * `getTranslations`, which is async and only available inside the request —
 * there's no `t` at module-load time.
 *
 * @param t - the `contact.errors` translation function
 */
export function buildContactSchema(t: ContactErrorsT) {
  return z.object({
    email: z
      .string()
      .trim()
      .min(1, t('emailRequired'))
      .pipe(z.email({ pattern: EMAIL, error: t('emailInvalid') })),
    message: z
      .string()
      .trim()
      .min(MESSAGE_MIN, t('messageTooShort', { min: MESSAGE_MIN }))
      .max(MESSAGE_MAX, t('messageTooLong', { max: MESSAGE_MAX })),
  })
}
