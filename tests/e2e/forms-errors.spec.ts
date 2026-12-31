import { expect, gotoBeforeHydration, switchLanguage, test } from './fixtures'

test.describe('contact form (Server Action)', () => {
  test('shows translated errors and keeps what the user typed', async ({ page }) => {
    await page.goto('/ru/contact')
    await page.getByLabel('Email').fill('not-an-email')
    await page.getByLabel('Сообщение').fill('short')
    await page.getByRole('button', { name: 'Отправить' }).click()

    await expect(page.getByText('Введи корректный email')).toBeVisible()
    await expect(page.getByText('Минимум 10 символов')).toBeVisible()
    // React resets <form action> after every submission; the values survive.
    await expect(page.getByLabel('Email')).toHaveValue('not-an-email')
    await expect(page.getByLabel('Сообщение')).toHaveValue('short')
    // The error belongs to its field, and the first wrong field gets the focus:
    // the disabled button has lost it.
    await expect(page.getByLabel('Email')).toHaveAccessibleDescription('Введи корректный email')
    await expect(page.getByLabel('Email')).toBeFocused()
    expect(await page.locator('[data-sonner-toast]').count()).toBe(0)
  })

  test('keeps what was typed before hydration', async ({ page }) => {
    const load = await gotoBeforeHydration(page, '/ru/contact')
    await page.getByLabel('Email').fill('user@example.com')
    load()
    await page.waitForLoadState('networkidle')
    // Controlled fields would lose the email here: typing in the next field
    // renders the form again, with the value from the state.
    await page.getByLabel('Сообщение').fill('Long enough message')
    await expect(page.getByLabel('Email')).toHaveValue('user@example.com')
    await page.getByRole('button', { name: 'Отправить' }).click()
    await expect(page.locator('form [role="status"]')).toHaveText('Спасибо! Сообщение получено.')
  })

  test('success shows a localized toast and clears the form', async ({ page }) => {
    await page.goto('/uk/contact')
    await page.getByLabel('Email').fill('user@example.com')
    await page.getByLabel('Повідомлення').fill('Long enough message')
    await page.getByRole('button', { name: 'Надіслати' }).click()
    // No second message from an impatient click.
    await expect(page.getByRole('button', { name: 'Надсилаємо…' })).toBeDisabled()

    // Inline status in the form (works without JS) + the client-only toast.
    await expect(page.locator('form [role="status"]')).toHaveText('Дякуємо! Повідомлення отримано.')
    await expect(page.locator('[data-sonner-toast]')).toContainText('Дякуємо! Повідомлення отримано.')
    await expect(page.getByLabel('Email')).toHaveValue('')
    await expect(page.getByRole('region', { name: /Сповіщення/ })).toBeAttached()
  })

  test('a failed request keeps the text and shows a translated error', async ({ page, consoleErrors }) => {
    await page.goto('/ru/contact')
    await page.getByLabel('Email').fill('user@example.com')
    await page.getByLabel('Сообщение').fill('Long enough message')
    // No network, a new deployment, a body over the limit: the action never runs.
    await page.route('**/ru/contact', (route) =>
      route.request().method() === 'POST' ? route.abort() : route.continue()
    )
    await page.getByRole('button', { name: 'Отправить' }).click()

    await expect(page.getByText('Не удалось отправить сообщение.')).toBeVisible()
    await expect(page.getByLabel('Сообщение')).toHaveValue('Long enough message')
    // The aborted request is the only expected source of errors here, and every
    // engine prints it in its own way.
    consoleErrors.length = 0
  })

  test('the success toast is not repeated after coming back to the form', async ({ page }) => {
    await page.goto('/ru/contact')
    await page.getByLabel('Email').fill('user@example.com')
    await page.getByLabel('Сообщение').fill('Long enough message')
    await page.getByRole('button', { name: 'Отправить' }).click()
    const toast = page.locator('[data-sonner-toast]')
    await expect(toast).toHaveCount(1)

    // Next.js keeps the page hidden and runs its effects again on return.
    await page.getByRole('link', { name: 'Блог' }).click()
    await expect(page).toHaveURL(/\/ru\/blog$/)
    await page.goBack()
    await expect(page.getByLabel('Сообщение')).toBeVisible()
    // Longer than a toast needs to appear. The first one may still be there.
    await page.waitForTimeout(500)
    expect(await toast.count()).toBeLessThan(2)
  })

  test('on an RTL page an email is typed left to right, a message by its own text', async ({ page }) => {
    await page.goto('/contact')
    await page.evaluate(() => (document.documentElement.dir = 'rtl'))
    const email = page.getByLabel('Email')
    await expect(email).toHaveCSS('direction', 'ltr')
    await expect(email).toHaveCSS('text-align', 'right')
    const message = page.getByLabel('Message')
    await expect(message).not.toHaveCSS('unicode-bidi', 'plaintext')
    await message.fill('Hello, world!')
    await expect(message).toHaveCSS('unicode-bidi', 'plaintext')
  })

  test('an unknown locale in the bound argument falls back to English', async ({ request, baseURL }) => {
    // The bound argument travels through the client, without JS in a hidden field.
    const html = await (await request.get('/ru/contact')).text()
    const multipart: Record<string, string> = {}
    for (const [, name, value = ''] of html.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)) {
      multipart[name] = value.replaceAll('&quot;', '"').replace('"ru"', '"xx"')
    }
    expect(JSON.stringify(multipart)).toContain('xx')
    const response = await request.post('/ru/contact', {
      headers: { origin: baseURL! },
      multipart: { ...multipart, email: 'bad', message: 'Long enough message' },
    })
    expect(response.status()).toBe(200)
    expect(await response.text()).toContain('Please enter a valid email')
  })

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('the form still works and errors are in the page locale', async ({ page }) => {
      await page.goto('/uk/contact')
      await page.getByLabel('Email').fill('bad')
      await page.getByLabel('Повідомлення').fill('Long enough message')
      await page.getByRole('button', { name: 'Надіслати' }).click()
      await expect(page.getByText('Введи коректний email')).toBeVisible()
      // The server echoes the values back, so nothing is lost without JS either.
      await expect(page.getByLabel('Email')).toHaveValue('bad')
      await expect(page.getByLabel('Повідомлення')).toHaveValue('Long enough message')
    })

    test('success is confirmed inline (no toast without JS)', async ({ page }) => {
      await page.goto('/uk/contact')
      await page.getByLabel('Email').fill('user@example.com')
      await page.getByLabel('Повідомлення').fill('Long enough message')
      await page.getByRole('button', { name: 'Надіслати' }).click()
      await expect(page.locator('form [role="status"]')).toHaveText('Дякуємо! Повідомлення отримано.')
    })
  })
})

test('error boundary is localized and `retry` recovers', async ({ page, consoleErrors }) => {
  await page.goto('/uk/demo/errors')
  await page.getByRole('button', { name: 'Кинути помилку' }).click()

  const alert = page.getByRole('alert')
  await expect(alert.getByRole('heading')).toHaveText('Щось пішло не так')
  await alert.getByRole('button', { name: 'Спробувати знову' }).click()
  await expect(page.getByRole('button', { name: 'Кинути помилку' })).toBeVisible()

  // Drop only the intentional demo error (Firefox prints it as just "Error");
  // anything else — e.g. "TypeError: retry is not a function" or a
  // MISSING_MESSAGE from error.tsx — stays and fails the test via the fixture.
  const unexpected = consoleErrors.filter(
    (message) => !message.includes('Demo error thrown on purpose') && message.trim() !== 'Error'
  )
  consoleErrors.splice(0, consoleErrors.length, ...unexpected)
})

test('global-error replaces a broken layout and `retry` restores the page', async ({ page, consoleErrors }) => {
  await page.goto('/ru/o-nas')
  // The language switcher sits in the root layout, out of reach of
  // [locale]/error.tsx. next-intl writes the cookie twice: in the click handler of
  // its Link, then in the router, inside the transition. Only an error in the
  // transition reaches an error boundary.
  await page.evaluate(() => {
    let writes = 0
    Object.defineProperty(document, 'cookie', {
      get: () => '',
      set() {
        if (++writes > 1) throw new Error('Layout error thrown on purpose')
      },
    })
  })
  await switchLanguage(page, 'Українська')

  const alert = page.getByRole('alert')
  // No provider above it, but the locale of the URL is still known.
  await expect(alert.getByRole('heading')).toHaveText('Что-то пошло не так')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await expect(page).toHaveTitle('Что-то пошло не так')
  await alert.getByRole('button', { name: 'Попробовать снова' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('О шаблоне')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')

  const unexpected = consoleErrors.filter(
    (message) => !message.includes('Layout error thrown on purpose') && message.trim() !== 'Error'
  )
  consoleErrors.splice(0, consoleErrors.length, ...unexpected)
})
