import { PAGES, SITE_URL, expect, test } from './fixtures'

const url = (path: string) => new URL(path, SITE_URL).toString()

test.describe('page metadata', () => {
  test('canonical + hreflang for every locale and x-default', async ({ page }) => {
    await page.goto('/ru/o-nas')
    const head = page.locator('head')
    await expect(head.locator('link[rel="canonical"]')).toHaveAttribute('href', url('/ru/o-nas'))
    const expected = {
      en: url('/about'),
      ru: url('/ru/o-nas'),
      uk: url('/uk/pro-nas'),
      'x-default': url('/about'),
    }
    for (const [hreflang, href] of Object.entries(expected)) {
      await expect(head.locator(`link[rel="alternate"][hreflang="${hreflang}"]`)).toHaveAttribute('href', href)
    }
  })

  test('each page has its own localized OpenGraph tags and image', async ({ page, request }) => {
    await page.goto('/uk/blog/pryvit-svit')
    const og = (property: string) => page.locator(`meta[property="${property}"]`)
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      'Перший пост, що демонструє роботу динамічних роутів у шаблоні.'
    )
    await expect(og('og:title')).toHaveAttribute('content', 'Привіт, світ!')
    await expect(og('og:site_name')).toHaveAttribute('content', 'Шаблон next-intl')
    await expect(og('og:locale')).toHaveAttribute('content', 'uk_UA')
    await expect(page.locator('meta[property="og:locale:alternate"][content="ru_RU"]')).toHaveCount(1)
    await expect(og('og:url')).toHaveAttribute('content', url('/uk/blog/pryvit-svit'))
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image')

    // The whole URL: from SITE_URL, not from the host of the request.
    const image = url('/uk/opengraph-image')
    await expect(og('og:image')).toHaveAttribute('content', image)
    const res = await request.get(new URL(image).pathname, { maxRedirects: 0 })
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toBe('image/png')
  })

  test('the default locale OG image is served without a redirect', async ({ request }) => {
    const res = await request.get('/en/opengraph-image', { maxRedirects: 0 })
    expect(res.status()).toBe(200)
  })

  test('the OG image and the feed are prerendered, the image is localized', async ({ request }) => {
    // Without generateStaticParams, or without 'use cache' around the font, they
    // still answer 200, but are built again for every request.
    const image = await request.get('/ru/opengraph-image')
    const feed = await request.get('/ru/blog/rss.xml')
    expect(image.headers()['x-nextjs-cache']).toBe('HIT')
    expect(feed.headers()['x-nextjs-cache']).toBe('HIT')
    const english = await request.get('/en/opengraph-image')
    expect((await image.body()).equals(await english.body())).toBe(false)
  })

  test('OG images exist only for known locales', async ({ request }) => {
    expect((await request.get('/xx/opengraph-image', { maxRedirects: 0 })).status()).toBe(404)
  })

  test('title uses the layout template', async ({ page }) => {
    await page.goto('/ru/contact')
    await expect(page).toHaveTitle('Связаться с нами | Шаблон next-intl')
  })

  test('JSON-LD carries the active locale', async ({ page }) => {
    await page.goto('/uk/pro-nas')
    const json = await page.locator('script[type="application/ld+json"]').textContent()
    expect(JSON.parse(json!)).toMatchObject({ '@type': 'AboutPage', inLanguage: 'uk' })
  })

  test('demo pages are noindex, content pages are not', async ({ request }) => {
    for (const path of ['/demo/plurals', '/demo/formats', '/demo/errors']) {
      expect(await (await request.get(path)).text(), path).toContain('<meta name="robots" content="noindex, follow"/>')
    }
    expect(await (await request.get('/about')).text()).not.toContain('name="robots"')
  })
})

test.describe('sitemap.xml and robots.txt', () => {
  test('one <url> per page per locale, each with the full hreflang set', async ({ request }) => {
    const xml = await (await request.get('/sitemap.xml')).text()
    for (const path of ['/', '/about', '/blog', '/ru/o-nas', '/uk/pro-nas', '/ru/contact', '/uk/blog/pryvit-svit']) {
      expect(xml).toContain(`<loc>${url(path)}</loc>`)
    }
    expect(xml).toContain(`hreflang="x-default" href="${url('/about')}"`)
    expect(xml).not.toContain('/demo/')
  })

  test('every URL answers 200 without a redirect, and its <head> has the same URLs', async ({ request, baseURL }) => {
    // Next.js writes the home page into <head> without the trailing slash.
    const normalize = (href: string) => new URL(href).href
    const xml = await (await request.get('/sitemap.xml')).text()
    const entries = xml.match(/<url>[\s\S]*?<\/url>/g) ?? []
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) {
      const loc = entry.match(/<loc>(.+?)<\/loc>/)![1]
      const alternates = [...entry.matchAll(/hreflang="(.+?)" href="(.+?)"/g)].map(([, lang, href]) => `${lang} ${href}`)
      // A crawler has no cookies. `request` would keep the NEXT_LOCALE of /ru,
      // and the proxy would redirect the English pages after it.
      const res = await fetch(new URL(new URL(loc).pathname, baseURL), { redirect: 'manual' })
      expect(res.status, loc).toBe(200)
      const html = await res.text()
      expect(html, `${loc} asks not to be indexed`).not.toContain('<meta name="robots" content="noindex')
      const canonicals = [...html.matchAll(/<link rel="canonical" href="(.+?)"/g)].map(([, href]) => normalize(href))
      expect(canonicals, loc).toEqual([loc])
      const inHead = [...html.matchAll(/<link rel="alternate" hrefLang="(.+?)" href="(.+?)"/g)]
      expect(inHead.map(([, lang, href]) => `${lang} ${normalize(href)}`), loc).toEqual(alternates)
    }
  })

  test('every indexable page is in the sitemap', async ({ request }) => {
    const xml = await (await request.get('/sitemap.xml')).text()
    for (const { url: page } of PAGES) {
      const html = await (await request.get(page)).text()
      if (html.includes('<meta name="robots" content="noindex')) continue
      const canonical = html.match(/<link rel="canonical" href="(.+?)"/)?.[1]
      expect(canonical, `canonical of ${page}`).toBeDefined()
      // new URL(): Next.js writes the home page without the trailing slash.
      expect(xml, page).toContain(`<loc>${new URL(canonical!)}</loc>`)
    }
  })

  test('robots.txt allows crawling and points at the sitemap', async ({ request }) => {
    const text = await (await request.get('/robots.txt')).text()
    expect(text).not.toMatch(/disallow/i)
    expect(text).toContain(`Sitemap: ${url('/sitemap.xml')}`)
  })
})

test('defensive headers, no X-Powered-By', async ({ request }) => {
  const headers = (await request.get('/about')).headers()
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['x-frame-options']).toBe('SAMEORIGIN')
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(headers['x-powered-by']).toBeUndefined()
  // hreflang comes from metadata + sitemap, not from the proxy's Link header.
  expect(headers['link'] ?? '').not.toContain('hreflang')
})
