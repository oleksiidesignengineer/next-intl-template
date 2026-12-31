import { PAGES, expect, test } from './fixtures'

// href is a plain string: neither TypeScript nor the build knows that its page is gone.
test('every internal link opens a page', async ({ request }) => {
  const checked = new Set<string>()
  for (const { url } of PAGES) {
    const html = await (await request.get(url)).text()
    for (const [, href] of html.matchAll(/<a [^>]*?href="(\/(?!\/)[^"#]*)/g)) {
      if (checked.has(href)) continue
      checked.add(href)
      const response = await request.get(href.replaceAll('&amp;', '&'))
      expect.soft(response.status(), `${href} on ${url}`).toBe(200)
    }
  }
})
