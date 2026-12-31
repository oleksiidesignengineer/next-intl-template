'use client'

import { useTranslations } from 'next-intl'
import { unstable_rethrow } from 'next/navigation'
import { useActionState, useEffect, useRef } from 'react'
import { toast } from 'sonner'

import type { ContactFormState } from '../api/actions'

const INITIAL_STATE: ContactFormState = { status: 'idle' }

type Props = {
  /**
   * submitContact with the locale already bound — bind it in a Server
   * Component (contact/page.tsx). Calling .bind while rendering the component
   * that calls useActionState hangs the server on a no-JS submission: React
   * suspends on a new bound-arguments promise on every render (Next.js 16.5).
   */
  action: (state: ContactFormState, formData: FormData) => Promise<ContactFormState>
}

export function ContactForm({ action }: Props) {
  const t = useTranslations('contactForm')
  const formRef = useRef<HTMLFormElement>(null)
  // The HTML from the server needs the bare Server Action, or the form would not
  // work without JavaScript. The browser calls it through send().
  const [state, formAction, pending] = useActionState(
    typeof window === 'undefined' ? action : send,
    INITIAL_STATE
  )

  async function send(previous: ContactFormState, formData: FormData): Promise<ContactFormState> {
    try {
      const next = await action(previous, formData)
      // Not in an effect: Next.js hides a page the visitor leaves and runs its
      // effects again when they come back, so the toast would appear once more.
      if (next.status === 'success') toast.success(t('successToast'))
      return next
    } catch (error) {
      unstable_rethrow(error) // redirect() and notFound() of an action
      // The request failed before the action ran: no network, a new deployment,
      // a body over the limit. Uncaught, the error would replace the page with
      // error.tsx, and the text of the visitor would be gone.
      console.error(error)
      return {
        status: 'error',
        formError: t('failed'),
        values: {
          email: String(formData.get('email') ?? ''),
          message: String(formData.get('message') ?? ''),
        },
      }
    }
  }

  // The disabled button has lost the focus. In the field a screen reader reads
  // the error, also when it is the same as before.
  useEffect(() => {
    if (state.status === 'error') {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus()
    }
  }, [state])

  const fieldErrors = state.status === 'error' ? state.fieldErrors : undefined
  const formError = state.status === 'error' ? state.formError : undefined
  // React resets the form after every action; defaultValue restores the
  // submitted values on error, and an empty form after success.
  const values = state.status === 'error' ? state.values : undefined

  return (
    <form ref={formRef} action={formAction} className="space-y-4" noValidate>
      <div className="space-y-1">
        <label htmlFor="email" className="block text-sm font-medium">
          {t('labels.email')}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          // Left to right in any language: on an Arabic page 'alex+news@' would
          // be drawn as '@alex+news' while it is typed.
          dir="ltr"
          autoComplete="email"
          required
          readOnly={pending}
          defaultValue={values?.email}
          placeholder={t('placeholders.email')}
          aria-invalid={Boolean(fieldErrors?.email) || undefined}
          aria-describedby={fieldErrors?.email ? 'email-error' : undefined}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm rtl:text-right"
        />
        {fieldErrors?.email && (
          <p id="email-error" role="alert" className="text-sm text-red-600">
            {fieldErrors.email}
          </p>
        )}
      </div>

      <div className="space-y-1">
        <label htmlFor="message" className="block text-sm font-medium">
          {t('labels.message')}
        </label>
        <textarea
          id="message"
          name="message"
          rows={5}
          required
          readOnly={pending}
          defaultValue={values?.message}
          placeholder={t('placeholders.message')}
          aria-invalid={Boolean(fieldErrors?.message) || undefined}
          aria-describedby={fieldErrors?.message ? 'message-error' : undefined}
          // `plaintext`: each paragraph takes the direction of its own text. Not
          // for the placeholder, which stays aligned with the page.
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm not-placeholder-shown:[unicode-bidi:plaintext]"
        />
        {fieldErrors?.message && (
          <p id="message-error" role="alert" className="text-sm text-red-600">
            {fieldErrors.message}
          </p>
        )}
      </div>

      {formError && (
        <p role="alert" className="text-sm text-red-600">
          {formError}
        </p>
      )}

      {/* Rendered on the server too, so the confirmation also shows without
          JavaScript (the toast above is client-only); role="status" makes
          screen readers announce it. */}
      {state.status === 'success' && (
        <p role="status" className="text-sm text-green-700">
          {t('successToast')}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 disabled:opacity-60"
      >
        {pending ? t('submitting') : t('submit')}
      </button>
    </form>
  )
}
