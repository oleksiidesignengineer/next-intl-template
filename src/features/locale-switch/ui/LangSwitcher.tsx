'use client'

import type { Locale } from 'next-intl'
import { useLocale } from 'next-intl'
import { useParams } from 'next/navigation'
import { useEffect, useId, useRef, useTransition } from 'react'

import { Link, usePathname, useRouter } from '@/shared/i18n/navigation'

type Props = {
  /** Accessible name of the control, translated on the server. */
  label: string
  /** Each language in its own language ('Русский', 'Українська'), computed on the server. */
  options: ReadonlyArray<{ locale: Locale; name: string }>
}

// Every locale has its own copy of the layout. Next.js hides the old one, and the
// focus would be lost with it: the button of the new copy takes it over. The
// locale, not `true`: a switch can be abandoned with the Back button.
let takeFocus: Locale | undefined

/**
 * A button with a menu of links. The links work without JavaScript and before
 * hydration, and a keyboard user can look through the languages without leaving
 * the page: a <select> would switch on the first key press (WCAG 3.2.2).
 */
export default function LangSwitcher({ label, options }: Props) {
  const router = useRouter()
  // usePathname from @/shared/i18n/navigation returns the canonical path
  // without the locale prefix and without the localized pathname segment
  // ('/about' on /ru/o-nas) — needed for switching with `pathnames` mapping.
  const pathname = usePathname()
  const params = useParams()
  const current = useLocale()
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  // Not startTransition from 'react': only this one hands an error of the router
  // over to global-error.tsx.
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (takeFocus === current) buttonRef.current?.focus({ preventScroll: true })
    takeFocus = undefined
  }, [current])

  return (
    // translate="no": a browser translator must not turn "Русский" into "Russian".
    <div translate="no" className="text-sm">
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        // No second choice while the first one is on its way. Not `disabled`: the
        // button would lose the focus.
        aria-disabled={pending || undefined}
        onClick={(event) => {
          if (pending) event.preventDefault()
        }}
        className="px-2 py-1 border border-gray-300 rounded bg-white whitespace-nowrap aria-disabled:opacity-60"
      >
        <span className="sr-only">{label}: </span>
        {options.find(({ locale }) => locale === current)?.name} <span aria-hidden>▾</span>
      </button>
      {/* Under the button where the browser can position it (position-area),
          otherwise in the middle of the window. */}
      <ul
        id={menuId}
        popover="auto"
        className="m-auto max-h-[70dvh] overflow-y-auto rounded border border-gray-300 bg-white py-1 shadow [position-area:block-end_span-inline-start] supports-[position-area:block-end]:m-0 supports-[position-area:block-end]:mt-1"
      >
        {options.map(({ locale, name }) => (
          <li key={locale}>
            <Link
              // @ts-expect-error -- TypeScript validates that only known params
              // are used with a given pathname. Since we're on the current route,
              // they always match at runtime.
              href={{ pathname, params }}
              locale={locale}
              lang={locale}
              prefetch={false}
              aria-current={locale === current || undefined}
              className="block px-3 py-1.5 hover:bg-gray-100 aria-[current]:font-semibold"
              onClick={(event) => {
                // A new tab or window opens the link as it is.
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                // `?.()`: without the Popover API the menu is always open.
                event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover?.()
                if (locale === current) return
                takeFocus = locale
                // The query is read at the moment of switching: useSearchParams()
                // would opt the switcher out of static rendering. The #hash is not
                // kept: next-intl's router ignores it. A workaround is described
                // in docs/06-navigation.md.
                const query = window.location.search
                startTransition(() => {
                  // @ts-expect-error -- see href
                  router.replace({ pathname, params, query }, { locale })
                })
              }}
            >
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
