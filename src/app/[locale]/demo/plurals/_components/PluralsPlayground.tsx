'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'

import Link from '@/shared/ui/Link'

const ROLES = ['admin', 'editor', 'guest'] as const
type Role = (typeof ROLES)[number]

// Client island: needs the `plurals` namespace, provided by <ClientMessages>
// in the page. Everything static stays in the Server Component (page.tsx).
export function PluralsPlayground() {
  const t = useTranslations('plurals')
  const [count, setCount] = useState(1)
  const [name, setName] = useState('Alex')
  const [role, setRole] = useState<Role>('admin')
  const countRef = useRef<HTMLInputElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const roleRef = useRef<HTMLSelectElement>(null)

  // The fields are in the static HTML, so they can be changed before hydration.
  // React doesn't call onChange for that: the field would show 3 next to the
  // text for 1, and the next render would put 1 back. Take the values over.
  useEffect(() => {
    if (countRef.current) setCount(Number(countRef.current.value))
    if (nameRef.current) setName(nameRef.current.value)
    if (roleRef.current) setRole(roleRef.current.value as Role)
  }, [])

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          {t('labels.count')}
          <input
            ref={countRef}
            type="number"
            autoComplete="off"
            min={0}
            value={count}
            onChange={(event) => setCount(Number(event.target.value))}
            className="border border-gray-300 rounded px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t('labels.name')}
          <input
            ref={nameRef}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="border border-gray-300 rounded px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t('labels.role')}
          <select
            ref={roleRef}
            autoComplete="off"
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
            className="border border-gray-300 rounded px-2 py-1"
          >
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* A text that changes has an element of its own: a browser translator
          replaces the text nodes, and React would update the ones it removed. */}
      <ul className="space-y-3 text-lg">
        <li>
          <span className="text-xs text-gray-500 block">{'plural'}</span>
          <span data-testid="items">{t('items', { count })}</span>
        </li>
        <li>
          <span className="text-xs text-gray-500 block">{'interpolation'}</span>
          <span>{t('greeting', { name })}</span>
        </li>
        <li>
          <span className="text-xs text-gray-500 block">{'rich text'}</span>
          {t.rich('terms', {
            // A query string still gets the localized pathname: /ru/o-nas?ref=terms.
            link: (chunks) => (
              <Link href="/about?ref=terms" className="text-blue-600 underline">
                {chunks}
              </Link>
            ),
            strong: (chunks) => <strong>{chunks}</strong>,
          })}
        </li>
        <li>
          <span className="text-xs text-gray-500 block">{'select'}</span>
          <span>{t('role', { role })}</span>
        </li>
      </ul>
    </div>
  )
}
