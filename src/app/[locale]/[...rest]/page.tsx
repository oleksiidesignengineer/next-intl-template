import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

// Next.js renders [locale]/not-found.tsx only when a route calls notFound().
// This catch-all turns every unknown URL inside a locale (/ru/foo) into such a
// call, so it gets the localized 404 with header and <html lang> instead of
// the English root fallback.

// Nothing but a 404: no point in checking that navigation here is instant.
export const instant = false

// The tab title of that 404. The browser takes it from the page that called
// notFound(): metadata exported from [locale]/not-found.tsx doesn't get there.
export async function generateMetadata() {
  const t = await getTranslations('notFound')
  return { title: t('title') }
}

export default function CatchAllPage() {
  notFound()
}
