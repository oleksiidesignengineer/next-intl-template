'use client'

import type { ComponentProps } from 'react'

import { usePathname } from '@/shared/i18n/navigation'
import Link from '@/shared/ui/Link'

/** A link of the menu that knows whether its page, or a page below it, is open. */
export function NavLink({ href, ...rest }: Pick<ComponentProps<typeof Link>, 'href' | 'children'>) {
  // The path without the locale and in its internal form: '/about' on /ru/o-nas.
  // The one from next/navigation would never match a localized pathname.
  const pathname = usePathname()
  const inSection = href !== '/' && pathname.startsWith(`${href}/`)
  return (
    <Link
      href={href}
      aria-current={pathname === href ? 'page' : inSection || undefined}
      className="underline-offset-4 hover:underline aria-[current]:underline"
      {...rest}
    />
  )
}
