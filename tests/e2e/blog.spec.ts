import { LOCALES, PRERENDERED, SITE_URL, defaultLocale, expect, switchLanguage, test } from './fixtures'

// new URL() percent-encodes the Cyrillic slug the way the pages do.
const url = (path: string) => new URL(path, SITE_URL).toString()

test.describe('posts with a slug per language', () => {
  test.describe('Russian browser', () => {
    test.use({ locale: 'ru-RU' })

    test('an English link opens the Russian version, not a 404', async ({ page }) => {
      // The proxy redirects /blog/hello-world to /ru/blog/hello-world, and the
      // page redirects the English slug to the Russian one.
      const res = await page.goto('/blog/hello-world')
      expect(res?.status()).toBe(200)
      expect(decodeURI(page.url())).toMatch(/\/ru\/blog\/привет-мир$/)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Привет, мир!')
    })
  })

  test('the language switcher opens the slug of the chosen language', async ({ page }) => {
    // Non-ASCII slug → transliterated slug → default locale without a prefix.
    await page.goto('/ru/blog/привет-мир')
    await switchLanguage(page, 'Українська')
    await expect(page).toHaveURL(/\/uk\/blog\/pryvit-svit$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Привіт, світ!')
    await switchLanguage(page, 'English')
    await expect(page).toHaveURL(/\/blog\/hello-world$/)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hello, world!')
    await page.waitForLoadState('networkidle')
  })

  test('the build has only the slugs of each language, the others redirect', async ({ request }) => {
    // With every slug in every language it would grow as posts × languages².
    // A missing one is as bad: it would be rendered on request and still answer 200.
    const posts = (locale: string) =>
      Object.keys(PRERENDERED).filter((path) => path.startsWith(`/${locale}/blog/`) && !path.endsWith('.xml'))
    expect(posts('ru').sort()).toEqual(['/ru/blog/i18n-best-practices', '/ru/blog/next-intl-tips', '/ru/blog/привет-мир'])
    // i18n-best-practices has no Ukrainian translation, the page shows the original.
    expect(posts('uk').sort()).toEqual(['/uk/blog/i18n-best-practices', '/uk/blog/next-intl-tips', '/uk/blog/pryvit-svit'])
    const res = await request.get('/ru/blog/pryvit-svit', { maxRedirects: 0 })
    expect(res.status()).toBe(307)
    expect(decodeURI(res.headers().location)).toBe('/ru/blog/привет-мир')
  })

  test('hreflang and canonical use the slug of each language', async ({ page }) => {
    await page.goto('/ru/blog/привет-мир')
    const expected = {
      en: url('/blog/hello-world'),
      ru: url('/ru/blog/привет-мир'),
      uk: url('/uk/blog/pryvit-svit'),
      'x-default': url('/blog/hello-world'),
    }
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', expected.ru)
    for (const [hreflang, href] of Object.entries(expected)) {
      await expect(page.locator(`link[rel="alternate"][hreflang="${hreflang}"]`)).toHaveAttribute('href', href)
    }
  })
})

test('the article is in the HTML and opens from the list without waiting for the server', async ({ page, request }) => {
  const html = await (await request.get('/blog/hello-world')).text()
  // In the markup itself, not in a hidden container of a <Suspense> boundary.
  expect(html).toMatch(/<article[^>]*>(?:(?!<\/article>|<template)[\s\S])*<h1[^>]*>Hello, world!<\/h1>/)

  await page.goto('/blog')
  await page.waitForLoadState('networkidle')
  const titles = await page.locator('main li h2').allTextContents()
  // Every post is prefetched: the clicks work with the network cut off. One post
  // would prove nothing: without `prefetch` the router still loads one of them.
  await page.context().setOffline(true)
  for (const title of titles) {
    await page.getByRole('link', { name: title }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Blog')
  }
  await page.context().setOffline(false)
})

test.describe('a post without a translation', () => {
  test('shows the original with a note and points its canonical there', async ({ page }) => {
    const res = await page.goto('/uk/blog/i18n-best-practices')
    expect(res?.status()).toBe(200)
    await expect(page.locator('html')).toHaveAttribute('lang', 'uk')
    await expect(page.getByRole('note')).toContainText('Мова оригіналу: англійська')
    await expect(page.locator('article [lang="en"] h1')).toHaveText('i18n best practices for production')

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', url('/blog/i18n-best-practices'))
    await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0)
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_US')
  })

  test('is left out of the list, hreflang and sitemap', async ({ page, request }) => {
    await page.goto('/uk/blog')
    await expect(page.locator('main li')).toHaveCount(2)
    await page.waitForLoadState('networkidle')
    await page.goto('/ru/blog/i18n-best-practices')
    await expect(page.locator('link[hreflang="ru"]')).toHaveCount(1)
    await expect(page.locator('link[hreflang="uk"]')).toHaveCount(0)

    const xml = await (await request.get('/sitemap.xml')).text()
    expect(xml).toContain(`<loc>${url('/ru/blog/i18n-best-practices')}</loc>`)
    expect(xml).not.toContain('/uk/blog/i18n-best-practices')
  })
})

test.describe('RSS feed (localized Route Handler)', () => {
  for (const locale of LOCALES) {
    test(`/${locale}/blog/rss.xml is in ${locale} and linked from the blog`, async ({ page, request }) => {
      await page.goto(locale === defaultLocale ? '/blog' : `/${locale}/blog`)
      const link = page.locator('link[type="application/rss+xml"]')
      await expect(link).toHaveAttribute('href', url(`/${locale}/blog/rss.xml`))

      const res = await request.get(`/${locale}/blog/rss.xml`, { maxRedirects: 0 })
      expect(res.status()).toBe(200)
      expect(res.headers()['content-type']).toContain('application/rss+xml')
      const xml = await res.text()
      expect(xml).toContain(`<language>${locale}</language>`)
      // The same posts and URLs as on the page.
      const titles = await page.locator('main li h2').allTextContents()
      for (const title of titles) expect(xml).toContain(`<title>${title}</title>`)
      const hrefs = await page.locator('main li h2 a').evaluateAll((links) => links.map((a) => a.getAttribute('href')!))
      const links = [...xml.matchAll(/<item>[\s\S]*?<link>(.+?)<\/link>/g)].map(([, href]) => href)
      expect(links).toEqual(hrefs.map(url))
      // RSS dates are RFC 822, not ISO 8601. Newest first.
      const dates = [...xml.matchAll(/<pubDate>(.+?)<\/pubDate>/g)].map(([, date]) => date)
      expect(dates).toEqual(dates.map((date) => new Date(date).toUTCString()))
      expect(dates).toEqual([...dates].sort((a, b) => Date.parse(b) - Date.parse(a)))
    })
  }

  test('unknown locale → 404', async ({ request }) => {
    expect((await request.get('/xx/blog/rss.xml', { maxRedirects: 0 })).status()).toBe(404)
  })
})
