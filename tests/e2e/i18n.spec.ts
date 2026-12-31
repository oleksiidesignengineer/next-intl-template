import messages from '../../src/shared/i18n/messages/en.json'

import { PAGES, defaultLocale, expect, gotoBeforeHydration, switchLanguage, test } from './fixtures'

// The fixture fails a test on any console error — this sweep renders every
// page in every locale, so a Client Component reading a namespace that its
// <ClientMessages> doesn't provide, or a hydration mismatch, fails here.
for (const { locale, url } of PAGES) {
  test(`renders ${url} without errors`, async ({ page }) => {
    const res = await page.goto(url)
    expect(res?.status()).toBe(200)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await page.waitForLoadState('networkidle')

    // Translations are longer than the English text, and an RTL locale mirrors
    // the page: neither may cause a horizontal scroll on a phone.
    await page.setViewportSize({ width: 360, height: 740 })
    for (const dir of ['ltr', 'rtl']) {
      const overflow = await page.evaluate((value) => {
        const root = document.documentElement
        root.dir = value
        return root.scrollWidth - root.clientWidth
      }, dir)
      expect(overflow, `horizontal overflow, dir=${dir}`).toBe(0)
    }
  })
}

test('a word wider than a phone is broken instead of scrolling the page', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  // The current headings are short. A German page or a CMS title may not be.
  const overflow = await page.evaluate(() => {
    document.querySelector('main h1')!.textContent = 'Datenschutzerklärung'
    const root = document.documentElement
    return root.scrollWidth - root.clientWidth
  })
  expect(overflow).toBe(0)
})

test('the header is mirrored in RTL', async ({ page }) => {
  // No RTL locale in the template, so the direction is switched in the page.
  await page.goto('/')
  const navIsLeftOfSwitcher = async () => {
    const nav = await page.getByRole('navigation').boundingBox()
    const switcher = await page.getByRole('banner').getByRole('button').boundingBox()
    return nav!.x < switcher!.x
  }
  expect(await navIsLeftOfSwitcher()).toBe(true)
  await page.evaluate(() => (document.documentElement.dir = 'rtl'))
  expect(await navIsLeftOfSwitcher()).toBe(false)
})

test('a text in another language picks the font of its language', async ({ page }) => {
  await page.goto('/')
  // Hydration would put the replaced text back.
  await page.waitForLoadState('networkidle')
  // The rule from the guide for a new locale (docs/10-faq.md).
  await page.addStyleTag({ content: `:lang(ar) { --font-text: 'Noto Sans Arabic' }` })
  await page.evaluate(() => {
    document.querySelector('main')!.innerHTML =
      '<p lang="ar">مرحبا <span lang="en">Hello</span> <code lang="en">npm i</code></p><p lang="ar" class="font-mono">1</p>'
  })
  const font = (selector: string) => expect(page.locator(`main ${selector}`))
  await font('p >> nth=0').toHaveCSS('font-family', /^"?Noto Sans Arabic/)
  await font('span').toHaveCSS('font-family', /^"?Geist/)
  // Code and an explicit font class keep their font.
  await font('code').toHaveCSS('font-family', /mono/i)
  await font('.font-mono').toHaveCSS('font-family', /mono/i)
})

test('the menu marks the open page and its section', async ({ page }) => {
  // On /ru/o-nas the address has nothing in common with the href '/about'.
  const cases = [['/', 'Home', 'page'], ['/ru/o-nas', 'О шаблоне', 'page'], ['/uk/blog/pryvit-svit', 'Блог', 'true']]
  for (const [url, name, value] of cases) {
    await page.goto(url)
    const current = page.getByRole('navigation').locator('[aria-current]')
    await expect(current, url).toHaveText(name)
    await expect(current, url).toHaveAttribute('aria-current', value)
  }
})

test.describe('messages sent to the client', () => {
  // A namespace object in the RSC payload of NextIntlClientProvider starts
  // with its first key, e.g. `\"error\":{\"title\"`. The first key keeps
  // a namespace apart from config of the same name (`formats` is also the
  // formats config the provider inherits from request.ts).
  const shipped = (html: string, ns: keyof typeof messages) =>
    html.includes(`\\"${ns}\\":{\\"${Object.keys(messages[ns])[0]}\\"`)

  test('every page ships `error` and the namespaces of its own islands', async ({ request }) => {
    const islands: Record<string, string[]> = { '/contact': ['contactForm'], '/demo/plurals': ['plurals'] }
    for (const { route, url } of PAGES.filter(({ locale }) => locale === defaultLocale)) {
      const html = await (await request.get(url)).text()
      const found = (Object.keys(messages) as (keyof typeof messages)[]).filter((ns) => shipped(html, ns))
      expect(found.sort(), route).toEqual(['error', ...(islands[route] ?? [])].sort())
    }
  })
})

test.describe('language switcher', () => {
  test('is server-rendered with native language names', async ({ request }) => {
    const html = await (await request.get('/uk')).text()
    expect(html).toMatch(/<button[^>]* popoverTarget="[^>]*><span[^>]*>Мова/i)
    for (const [locale, name] of [['en', 'English'], ['ru', 'Русский'], ['uk', 'Українська']]) {
      expect(html).toMatch(new RegExp(`<a[^>]* lang="${locale}"[^>]*>${name}</a>`))
    }
  })

  test('keeps the localized pathname, multi-valued query and sets the cookie', async ({ page, context }) => {
    await page.goto('/about?tag=a&tag=b')
    await switchLanguage(page, 'Русский')
    await expect(page).toHaveURL(/\/ru\/o-nas\?tag=a&tag=b$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('О шаблоне')
    const cookie = (await context.cookies()).find((c) => c.name === 'NEXT_LOCALE')
    expect(cookie?.value).toBe('ru')
  })

  test('switching to the default locale drops the prefix without errors', async ({ page }) => {
    await page.goto('/ru/o-nas')
    await switchLanguage(page, 'English')
    await expect(page).toHaveURL(/\/about$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About')
    // Let the router's prefetches of the header links settle — their errors
    // would fail the test through the console fixture.
    await page.waitForLoadState('networkidle')
  })

  test('the default locale stays after a reload', async ({ page }) => {
    // Its URL has no prefix: only the cookie keeps the proxy from sending the
    // visitor back to /ru, the language of the first page.
    await page.goto('/ru/o-nas')
    await switchLanguage(page, 'English')
    await expect(page).toHaveURL(/\/about$/)
    await page.waitForLoadState('networkidle')
    await page.reload()
    await expect(page).toHaveURL(/\/about$/)
    await expect(page.getByRole('button', { name: 'Language: English' })).toBeVisible()
  })

  test('works from the keyboard and changes the page only on Enter', async ({ page }) => {
    await page.goto('/ru/o-nas')
    await page.waitForLoadState('networkidle')
    const button = page.getByRole('button', { name: 'Язык: Русский' })
    const link = page.getByRole('link', { name: 'Українська', exact: true })
    await button.focus()
    await expect(link).toBeHidden()
    // Escape closes the menu and gives the focus back.
    await page.keyboard.press('Enter')
    await expect(link).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('e')
    await page.keyboard.press('Escape')
    await expect(link).toBeHidden()
    await expect(button).toBeFocused()
    await expect(page).toHaveURL(/\/ru\/o-nas$/)

    await page.keyboard.press('Enter')
    // Not Tab: by default Safari skips links with it.
    await link.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/uk\/pro-nas$/)
    // The old layout is hidden with its button, the new one takes the focus over.
    await expect(page.getByRole('button', { name: 'Мова: Українська' })).toBeFocused()
  })

  test('takes no second choice while the first one is on its way', async ({ page }) => {
    await page.goto('/ru/o-nas')
    await page.waitForLoadState('networkidle')
    let go = () => {}
    const waiting = new Promise<void>((resolve) => (go = resolve))
    await page.route('**/uk/**', async (route) => {
      await waiting
      await route.continue()
    })
    await switchLanguage(page, 'Українська')
    // The old language would be ignored, and the page would still go to the new one.
    const button = page.getByRole('button', { name: 'Язык: Русский' })
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await button.dispatchEvent('click')
    await expect(page.getByRole('link', { name: 'English', exact: true })).toBeHidden()
    go()
    await expect(page.getByRole('button', { name: 'Мова: Українська' })).toBeVisible()
  })

  test('applies a language chosen before hydration', async ({ page }) => {
    // The menu and its links are in the static HTML and don't need the scripts.
    // WebKit doesn't paint while they wait, so click() never sees a stable button.
    const load = await gotoBeforeHydration(page, '/about')
    await page.getByRole('banner').getByRole('button').dispatchEvent('click')
    await page.getByRole('link', { name: 'Українська' }).dispatchEvent('click')
    load()
    await expect(page).toHaveURL(/\/uk\/pro-nas$/)
    await expect(page.getByRole('button', { name: 'Мова: Українська' })).toBeVisible()
  })

  test('replaces the history entry', async ({ page }) => {
    await page.goto('/blog')
    await page.getByRole('link', { name: 'About', exact: true }).click()
    await expect(page).toHaveURL(/\/about$/)
    await switchLanguage(page, 'Русский')
    await expect(page).toHaveURL(/\/ru\/o-nas$/)
    // Not /about in the language the visitor has just left.
    await page.goBack()
    await expect(page).toHaveURL(/\/blog$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Blog')
  })

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('is a menu of links', async ({ page }) => {
      await page.goto('/ru/o-nas')
      await switchLanguage(page, 'Українська')
      await expect(page).toHaveURL(/\/uk\/pro-nas$/)
      // The link to the default locale has the prefix /en: the proxy stores the
      // language, or the cookie would send the visitor back.
      await switchLanguage(page, 'English')
      await expect(page).toHaveURL(/\/about$/)
    })
  })

  test('opens the same post under its own slug', async ({ page }) => {
    await page.goto('/blog/hello-world')
    await switchLanguage(page, 'Українська')
    await expect(page).toHaveURL(/\/uk\/blog\/pryvit-svit$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Привіт, світ!')
  })
})

test.describe('ICU demos', () => {
  test('plural forms follow CLDR rules of the locale', async ({ page }) => {
    await page.goto('/ru/demo/plurals')
    const count = page.getByRole('spinbutton', { name: 'Количество' })
    const items = page.getByTestId('items')
    for (const [value, text] of [['1', '1 элемент'], ['3', '3 элемента'], ['5', '5 элементов'], ['0', 'нет элементов']]) {
      await count.fill(value)
      await expect(items).toHaveText(text)
    }
    await expect(page.getByText('1-й шаг · 2-й шаг')).toBeVisible()
  })

  test('applies values typed before hydration', async ({ page }) => {
    // React doesn't call onChange for them: the fields would show the new values
    // next to the text for the old ones.
    const load = await gotoBeforeHydration(page, '/ru/demo/plurals')
    await page.getByRole('spinbutton', { name: 'Количество' }).fill('3')
    await page.getByRole('textbox', { name: 'Имя' }).fill('Олена')
    await page.getByRole('combobox', { name: 'Роль' }).selectOption('guest')
    await expect(page.getByTestId('items')).toHaveText('1 элемент')
    load()
    await expect(page.getByTestId('items')).toHaveText('3 элемента')
    await expect(page.getByText('Привет, Олена!')).toBeVisible()
    await expect(page.getByText('Пользователь')).toBeVisible()
  })

  test('formats render on the server, live relative time in the browser', async ({ page, request }) => {
    // The island has no text of its own in the HTML: the reader without JS gets
    // the absolute date from the <Suspense> fallback.
    const html = await (await request.get('/uk/demo/formats')).text()
    expect(html).not.toContain('<time')
    expect(html).toMatch(/<!--\$[?!~]?-->(?:<template[^>]*><\/template>)?15 березня 2026/)

    await page.clock.install({ time: new Date('2026-03-15T19:30:00Z') })
    await page.goto('/uk/demo/formats')
    await expect(page.getByText('99,95 EUR')).toBeVisible()
    await expect(page.getByText('87,2%')).toBeVisible()
    // 18:30 UTC in TIME_ZONE, whatever the zone of the build machine.
    await expect(page.getByText('15 березня 2026 р. о 20:30')).toBeVisible()
    const live = page.locator('time[datetime="2026-03-15T18:30:00.000Z"]')
    await expect(live).toHaveText('1 годину тому')
    await page.clock.fastForward('02:00:00')
    await expect(live).toHaveText('3 години тому')
  })
})
