import { readFileSync } from 'node:fs'

import { test as base, expect, type Page } from '@playwright/test'

import { routing } from '../../src/shared/i18n/routing'

/**
 * Origin the app was BUILT with (src/shared/config/site.ts). playwright.config.ts
 * loads .env* the way `next build` does, so both see the same SITE_URL.
 */
export const SITE_URL = process.env.SITE_URL ?? 'http://localhost:3000'

/** Every locale of the app — a new locale is covered without touching tests. */
export const LOCALES = routing.locales

/** Served without a prefix (`as-needed`). */
export const { defaultLocale } = routing

/** What `next build` has pre-rendered: { '/ru/about': { srcRoute: '/[locale]/about', … } }. */
export const PRERENDERED: Record<string, { routeType: string; srcRoute: string }> = JSON.parse(
  readFileSync('.next/prerender-manifest.json', 'utf-8')
).routes

/**
 * Every pre-rendered page in every locale, so a new page is covered without
 * touching tests. Of a route with parameters (blog/[slug]) up to three pages.
 * A route without generateStaticParams isn't pre-rendered: test it on its own.
 */
export const PAGES = LOCALES.flatMap((locale) => {
  const own = Object.entries(PRERENDERED).filter(
    ([url, { routeType }]) => routeType === 'page' && url.split('/')[1] === locale
  )
  return [...Map.groupBy(own, ([, { srcRoute }]) => srcRoute.replace('/[locale]', '') || '/')].flatMap(
    ([route, pages]) => pages.slice(0, 3).map(([url]) => ({ locale, route, url }))
  )
})

// The manifest is internal to Next.js: if its format changes, every loop over
// PAGES would pass without opening a single page.
for (const locale of LOCALES) {
  if (!PAGES.some((page) => page.locale === locale)) throw new Error(`No pre-rendered pages for "${locale}"`)
}

/**
 * Every test fails on console errors and uncaught page errors. That covers
 * hydration mismatches and next-intl's client-side MISSING_MESSAGE errors
 * (a Client Component using a namespace its <ClientMessages> doesn't pass).
 * Tests that provoke errors on purpose empty `consoleErrors` after checking.
 */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        // 404s are judged by the network listener below: the console text and
        // its location differ between Chromium, Firefox and WebKit.
        if (message.text().includes('status of 404')) return
        errors.push(message.text())
      })
      // The 404 of the document itself is expected on 404 pages; a 404 of any
      // other request (prefetch, script, image) is a real error.
      page.on('response', (response) => {
        if (response.status() === 404 && response.request().resourceType() !== 'document') {
          errors.push(`404 ${response.url()}`)
        }
      })
      page.on('pageerror', (error) => errors.push(error.message))
      await use(errors)
      expect(errors, 'console errors').toEqual([])
    },
    { auto: true },
  ],
})

/**
 * Opens a page whose scripts wait until the returned function is called. Until
 * then only the static HTML is there, as on a slow network before hydration.
 */
export async function gotoBeforeHydration(page: Page, url: string) {
  let load = () => {}
  const loaded = new Promise<void>((resolve) => (load = resolve))
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await loaded
    await route.continue()
  })
  await page.goto(url, { waitUntil: 'commit' })
  return load
}

/** Picks a language in the switcher of the header, by its native name. */
export async function switchLanguage(page: Page, name: string) {
  await page.getByRole('banner').getByRole('button').click()
  await page.getByRole('link', { name, exact: true }).click()
}

export { expect }
