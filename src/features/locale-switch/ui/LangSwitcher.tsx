'use client'

import type { Locale } from 'next-intl'
import { useLocale } from 'next-intl'
import { useParams } from 'next/navigation'
import { useEffect, useRef, useTransition } from 'react'

import { usePathname, useRouter } from '@/shared/i18n/navigation'

type Props = {
  /** Accessible name of the <select>, translated on the server. */
  label: string
  /** Each language in its own language ('Русский', 'Українська'), computed on the server. */
  options: ReadonlyArray<{ locale: Locale; name: string }>
}

export default function LangSwitcher({ label, options }: Props) {
  const router = useRouter()
  // usePathname from @/shared/i18n/navigation returns the canonical path
  // without the locale prefix and without the localized pathname segment
  // ('/about' on /ru/o-nas) — needed for switching with `pathnames` mapping.
  const pathname = usePathname()
  const params = useParams()
  const current = useLocale()
  const [pending, startTransition] = useTransition()
  const selectRef = useRef<HTMLSelectElement>(null)

  // The <select> is in the static HTML, so a language can be chosen before
  // hydration. React doesn't replay that event: the page would keep its language
  // while the control shows another one. Repeat the event for it.
  useEffect(() => {
    const select = selectRef.current
    if (select && select.value !== current) {
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }, [current])

  return (
    <select
      ref={selectRef}
      value={current}
      disabled={pending}
      // Firefox restores the last choice on reload: "Русский" on a Ukrainian page.
      autoComplete="off"
      aria-label={label}
      onChange={(event) => {
        const next = event.target.value as Locale
        // The event repeated above can be followed by the original one.
        if (next === current) return
        // Read the query at the moment of switching instead of via
        // useSearchParams(): that hook would opt the switcher out of static
        // rendering (it'd render only on the client, inside a Suspense boundary).
        // The #hash is not kept: next-intl's router ignores it. A workaround
        // is described in docs/06-navigation.md.
        const query = window.location.search
        startTransition(() => {
          router.replace(
            // @ts-expect-error -- TypeScript validates that only known params
            // are used with a given pathname. Since we're on the current route,
            // they always match at runtime.
            { pathname, params, query },
            { locale: next }
          )
        })
      }}
      className="px-2 py-1 border border-gray-300 rounded text-sm bg-white disabled:opacity-60"
    >
      {options.map(({ locale, name }) => (
        <option key={locale} value={locale} lang={locale}>
          {name}
        </option>
      ))}
    </select>
  )
}
