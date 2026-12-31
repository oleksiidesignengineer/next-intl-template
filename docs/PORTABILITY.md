# Перенос шаблона в существующий проект

Документ описывает, как внедрить локализацию из шаблона в живой Next.js-проект: что копировать как есть, что адаптировать и в каком порядке. Первая контрольная сборка — в конце шага 4 (там же сказано, что должно получиться), дальше собирай после каждого шага. Как устроен каждый файл, объясняет [01-setup.md](./01-setup.md), а что проверить перед выкладкой — [15-production-checklist.md](./15-production-checklist.md).

Шаги пройдены на свежем приложении `create-next-app` 16.5.3 в двух вариантах: с `--src-dir` и с настройками по умолчанию, без `src/`. В обоих проходят `typecheck`, `lint`, `check:translations`, unit-тесты, сборка и e2e в трёх браузерах.

Проекта ещё нет, и ты начинаешь с копии шаблона? Тебе нужен только раздел [«Свой продукт из шаблона»](#свой-продукт-из-шаблона).

В существующем проекте есть два стартовых положения:

- **A. В проекте нет i18n.** Иди по шагам 0–10.
- **B. next-intl уже стоит по старой схеме** (`setRequestLocale`, `requestLocale`, `app/layout.tsx` над `[locale]`, `middleware.ts`). Сначала прочитай раздел [«Миграция со старой схемы next-intl»](#миграция-со-старой-схемы-next-intl), потом сверяйся с шагами.

## 0. Предпосылки и развилки

Проверь до копирования:

- **Next.js ≥ 16.4.** `next/root-params`, на котором держится `request.ts`, появился в 16.3, `ensureStatic` для страниц со slug — в 16.4. next-intl нужен 4.16 или новее: на 4.15 ссылки с query молча портятся. Node.js ≥ 24. TypeScript подходит и из `create-next-app` (`^5`, проверено на 5.9.3), и 6.0 из шаблона. Версии стека смотри в [package.json](../package.json).
- **Cache Components.** Шаблон рассчитан на `cacheComponents: true` и `partialPrefetching: true`. `create-next-app` 16.5 включает их сам, тогда ничего менять не нужно. В живом проекте без этих флагов есть два пути. Включить — по [руководству Next.js](https://nextjs.org/docs/app/guides/migrating-to-cache-components), отдельно от локализации. Или оставить выключенными и убрать из скопированных файлов то, что без них не собирается: `instant`, `ensureStatic` и `'use cache'`. Список — в [02-app-router.md](./02-app-router.md#если-проект-не-может-включить-cache-components).
- **App Router.** Ключ `i18n` в `next.config` (i18n Pages Router) удали: плагин next-intl предупредит о конфликте, а `next build` упадёт.
- **Нет `output: 'export'`.** При статическом экспорте proxy не работает. next-intl тогда требует префикс у всех локалей, не умеет определять язык и не поддерживает `pathnames`. Cache Components с экспортом тоже не работают. Шаблон держится на proxy, так что в таком проекте его схему придётся упростить: готовый список правок — в [08-pathnames.md](./08-pathnames.md#статический-экспорт-output-export).
- **Корневой layout переедет** в `app/[locale]/layout.tsx`, а `app/layout.tsx` исчезнет. Если какие-то разделы должны остаться без локали (админка, вебхуки, документация), реши это сейчас: см. [«Нелокализованные разделы»](#нелокализованные-разделы).
- **Решения по маршрутизации:** `localePrefix` (`'as-needed'` как в шаблоне или `'always'`), нужны ли локализованные URL (`pathnames`), политика cookie. Компромиссы описаны в [08-pathnames.md](./08-pathnames.md) и [13-locale-persistence.md](./13-locale-persistence.md). Менять это после выкладки дорого: меняются URL.

## 1. Зависимости

```bash
npm install next-intl
npm install -D tsx @formatjs/icu-messageformat-parser   # check:translations, test:unit
npm install -D @playwright/test @next/env                # e2e, if you take them; @next/env in the version of next
```

`sonner` нужен, только если переносишь `<Toaster>` из layout шаблона. `zod` использует только демо-форма.

С ESLint 10 npm при установке печатает `ERESOLVE`, а на `esbuild` из `tsx` — предупреждение об install-скриптах. Блоки `overrides` и `allowScripts` из [package.json](../package.json) убирают оба.

## 2. Ядро i18n: скопировать

Копируй с сохранением путей. Если в проекте нет FSD, сначала посмотри раздел [«Проект без FSD»](#проект-без-fsd).

**Проект без `src/`** (так `create-next-app` создаёт его по умолчанию, с алиасом `@/*` → `./*`). Клади `shared/`, `features/`, `proxy.ts` и `global.d.ts` в корень, рядом с `app/`. Импорты `@/shared/...` и `./shared/...` заработают без правок. Префикс `src/` убери здесь:

- `next.config.ts` — `requestConfig` и `createMessagesDeclaration`;
- `.gitignore` — путь к `*.d.json.ts`;
- `scripts/check-translations.ts` — импорты `formats` и `routing`, `MESSAGES_DIR`;
- `playwright.config.ts` — импорт `routing`;
- `eslint.config.mjs` — `files` и `ignores` правила `no-restricted-syntax`: с чужим путём оно молча ничего не проверяет;
- `tests/` — импорты `../../src/...` в `tests/unit` и `tests/e2e` и путь `src/proxy.ts` в `tests/unit/proxy-matcher.test.ts`.

Не заводи `src/app` рядом с корневым `app/`.

| Файл | Копировать | Что адаптировать |
|---|---|---|
| [src/shared/i18n/routing.ts](../src/shared/i18n/routing.ts) | да | `locales`, `defaultLocale`, `localePrefix`, `pathnames` (только свои маршруты с разными URL по локалям, [08](./08-pathnames.md)) |
| [src/shared/i18n/request.ts](../src/shared/i18n/request.ts) | да | Подключить `onError` к трекеру |
| [src/shared/i18n/formats.ts](../src/shared/i18n/formats.ts) | да | `TIME_ZONE`, `formats` (валюта `EUR`!) |
| [src/shared/i18n/load-messages.ts](../src/shared/i18n/load-messages.ts) | как есть | Словари с fallback на `defaultLocale`. Переводы из CMS подключаются здесь ([10-faq.md](./10-faq.md)) |
| [src/shared/i18n/navigation.ts](../src/shared/i18n/navigation.ts) | как есть | Импортирует `splitHref` из `src/shared/lib/href.ts` (строка ниже) |
| [src/shared/i18n/ClientMessages.tsx](../src/shared/i18n/ClientMessages.tsx) | как есть | — |
| `src/shared/i18n/messages/*.json` | структуру | Свои словари. Инфраструктуре нужны namespace `site` (`name`, `description`), `common` (`languageSwitcher`, а с `<Toaster>` — `notifications`), `error`, `notFound`. Остальное — демо |
| [src/global.d.ts](../src/global.d.ts) | как есть | пути импортов, если ядро лежит не в `src/shared/i18n` |
| [src/proxy.ts](../src/proxy.ts) | да | matcher (шаг 5); при существующем middleware — композиция; с `localePrefix: 'never'` — только `createMiddleware(routing)` ([08](./08-pathnames.md#never)) |
| [src/shared/config/locales.ts](../src/shared/config/locales.ts) | да | `TEXT_DIRECTION`: направление для каждой своей локали (`Record`, так что без записи tsc упадёт). Проверь, как `Intl.DisplayNames` назвал твои языки |
| [src/shared/config/site.ts](../src/shared/config/site.ts) | как есть | env `SITE_URL` в каждом окружении |
| [src/shared/seo/](../src/shared/seo/) | да | `OG_LOCALE` для своих локалей. `buildPageMetadata` ссылается на OG-картинку через `og-image.ts`: без картинки убери `images` из хелпера. `feed.ts` нужен только для RSS |
| [src/shared/ui/Link.tsx](../src/shared/ui/Link.tsx) + [src/shared/lib/href.ts](../src/shared/lib/href.ts) | как есть | — |
| [src/features/locale-switch/](../src/features/locale-switch/) | да | Вёрстка. `label` и `options` передаются пропами из серверного родителя, а сам `LangSwitcher` стоит в `<Suspense>`, как в [SiteHeader.tsx](../src/widgets/site-header/ui/SiteHeader.tsx): без него не соберётся динамический маршрут без `generateStaticParams` |

Файлы `src/app/` переносятся на шаге 4: их нужно не скопировать, а слить с тем, что уже есть в проекте.

## 3. Конфиги

**`next.config.ts`.** Оберни существующий конфиг. Пути плагина — относительные: абсолютный под Turbopack он не принимает. Отсчитываются они от рабочего каталога, поэтому в монорепозитории запускай сборку из каталога приложения: `next build apps/web` из корня падает с «`createMessagesDeclaration` points to a non-existent file».

```ts
// next.config.ts — example for an existing config
import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'

const withNextIntl = createNextIntlPlugin({
  requestConfig: './src/shared/i18n/request.ts',
  experimental: {
    createMessagesDeclaration: './src/shared/i18n/messages/en.json',
  },
})

const nextConfig: NextConfig = {
  // Keep what is already here: cacheComponents, partialPrefetching, turbopack, …
  experimental: {
    // Only for localePrefix: 'as-needed', see the comment in the template's config.
    optimisticRouting: false,
  },
}

export default withNextIntl(nextConfig)
```

Без `optimisticRouting: false` после переключения на локаль по умолчанию роутер принимает `/about` за `[locale]`, и префетчи отвечают 404 ([06-navigation.md](./06-navigation.md)).

**`tsconfig.json`.** Добавь `"allowArbitraryExtensions": true` — этого требует `createMessagesDeclaration` (документация next-intl). TypeScript и без флага резолвит импорт `en.json` в сгенерированный `en.d.json.ts`, но тогда `tsc` падает с TS6263 там, где `en.json` импортирует обычный `.ts`-файл (в шаблоне — `tests/e2e/i18n.spec.ts`). Скопированные файлы импортируют через `@/*` → `./src/*`. Если alias в проекте другой, поправь импорты.

**`.gitignore`.** Добавь `src/shared/i18n/messages/*.d.json.ts`.

**`package.json`.**

```json
"typecheck": "next typegen && tsc --noEmit --incremental false",
"check:translations": "tsx scripts/check-translations.ts",
"test": "npm run test:unit && npm run test:e2e",
"test:unit": "tsx --test \"tests/unit/*.test.{ts,tsx}\"",
"test:e2e": "playwright test"
```

`next typegen` обязателен перед `tsc` в CI. Он генерирует `PageProps`/`LayoutProps`, типы `next/root-params` и `en.d.json.ts`. Без него на чистом checkout `tsc` падает на route-типах (`Cannot find name 'LayoutProps'`), а без `en.d.json.ts` неверный ICU-аргумент (`count: 'x'` вместо числа) молча проходит проверку ([01-setup.md](./01-setup.md#5-плагин-nextconfigts)). `--incremental false` — чтобы `tsc` не опирался на устаревший `tsconfig.tsbuildinfo` после правок ICU-аргументов.

## 4. Маршруты под `[locale]`

1. **Корневой layout.** Перенеси содержимое `app/layout.tsx` (шрифты, провайдеры, аналитику) в `app/[locale]/layout.tsx` и слей с [layout шаблона](../src/app/[locale]/layout.tsx). Импорт стилей станет `../globals.css`. Из шаблона нужны:
   - `generateStaticParams` по `routing.locales`;
   - `generateMetadata` с `metadataBase: SITE_URL` и шаблоном title. Статический `export const metadata` удали: экспортировать оба сразу нельзя;
   - `<html lang dir>` из `getLocale()` и `TEXT_DIRECTION`;
   - `subsets` шрифта под свои языки: `create-next-app` пишет только `latin`. Для второго шрифта (арабский, иврит, греческий…) возьми из [globals.css](../src/shared/styles/globals.css) и правило для `body` и `[lang]` вместе с `--font-text` ([10-faq.md](./10-faq.md#как-добавить-новую-локаль));
   - `<ClientMessages namespaces={['error']}>` вокруг дерева: клиенту уходит только namespace `error`.

   Потом **удали `app/layout.tsx`**. Пока он существует, корневой layout — он, `[locale]` не root param: `next typegen` генерирует `next/root-params` без экспортов («No root params detected»), а `next build` падает на `request.ts` с `Export locale doesn't exist in target module` ([02-app-router.md](./02-app-router.md)).
2. **Страницы.** `app/page.tsx` → `app/[locale]/page.tsx` и так далее для всех публичных страниц. На страницы со slug поставь `ensureStatic = 'navigation'` и `instant = false`, как в [blog/[slug]/page.tsx](../src/app/[locale]/blog/[slug]/page.tsx): тогда неизвестный slug сразу отвечает 404. Список slug может быть неполным, остальные отрендерятся по первому запросу. На верхнем уровне `app/` остаются Route Handlers (`app/api/**`), `sitemap.ts`, `robots.ts`, иконки и manifest: корневой layout им не нужен.
3. **Локаль в страницах** читай через `getLocale()` и `getTranslations('ns')` без `params` и без `setRequestLocale`. Типы — `LayoutProps<'/[locale]'>`, `PageProps<'/[locale]/…'>` (генерирует `next typegen`). Данные запроса (`cookies()`, `headers()`) читай под `<Suspense>`, это касается и провайдеров в layout: иначе сборка остановится.
4. **404 и ошибки.** Скопируй и адаптируй:
   - [`[locale]/not-found.tsx`](../src/app/[locale]/not-found.tsx) — локализованная 404, Server Component;
   - [`[locale]/[...rest]/page.tsx`](../src/app/[locale]/[...rest]/page.tsx) — превращает неизвестный URL внутри локали в `notFound()`. Без него свой `<html>` в `app/not-found.tsx` ломает гидрацию;
   - [`app/not-found.tsx`](../src/app/not-found.tsx) — английская 404 для запросов без локали (`/api/foo`, `/unknown.txt`), со своими `<html>`/`<body>`;
   - [`[locale]/error.tsx`](../src/app/[locale]/error.tsx) и [`app/global-error.tsx`](../src/app/global-error.tsx) — проп `retry`. Он стабилен с Next.js 16.3, а `unstable_retry` удалён без алиаса, так что старые error boundary с ним падают `TypeError` при нажатии на кнопку. В `global-error.tsx` впиши в `TEXT` тексты для каждой своей локали: провайдера над ним нет, а без записи упадёт `tsc`.

   Если в проекте уже есть catch-all (например, страницы из CMS в `app/[...slug]`), перенеси его под `[locale]`. `[...rest]` тогда не нужен: для неизвестного slug вызывай `notFound()` в самом catch-all и поставь на него `ensureStatic` и `instant`, как на страницу со slug. Подробнее — [09-error-pages.md](./09-error-pages.md).

После этого шага сайт уже должен собираться: `npm run typecheck && npm run build`. В выводе сборки каждая страница должна быть `○` для каждой локали (`○ /ru`), рядом стоят оболочки `◐ /[locale]/…`, у `[...rest]` все строки `◐`. Если сборка остановилась на «encountered uncached or runtime data during prerendering», ищи, кто читает `cookies()`, `headers()` или `await requestLocale` вне `<Suspense>`.

## 5. Proxy

- **Middleware нет.** Скопируй `src/proxy.ts`. Он лежит рядом с `app/`, то есть в `src/`, если проект использует `src/`.
- **Есть `middleware.ts`.** Переименуй в `proxy.ts` и скомпонуй с next-intl. Codemod (`npx @next/codemod@latest middleware-to-proxy .`) переименует и файл, и функцию `middleware`. Файл вида `export default createMiddleware(routing)` он молча оставляет как есть («1 unmodified», проверено на 16.5.3): переименуй его руками. Готовые примеры для auth и CSP nonce — в [01-setup.md](./01-setup.md#композиция-auth-проверка-в-proxy). Главная ловушка — проверка пути без учёта префикса локали: `/ru/admin` обходит `startsWith('/admin')`. Если middleware работал на Edge runtime, учти: proxy работает на Node.js runtime, а `runtime` в нём задать нельзя, Next.js бросит ошибку.
- **Matcher.** Исключи нелокализованные пути (админку, вебхуки, `/docs`): иначе proxy перепишет `/admin` в `/en/admin`, и запрос получит 404. Сохрани исключение `opengraph-image`, если берёшь OG-картинки. Пути с точкой matcher пропускает мимо proxy. В шаблоне `api` привязан к сегменту (`api(?:/|$)`), а matcher из документации next-intl отрезает и `/api-docs`. Подробности — в [01-setup.md](./01-setup.md#matcher-что-важно-знать). Перенеси и unit-тест matcher ([tests/unit/proxy-matcher.test.ts](../tests/unit/proxy-matcher.test.ts)), дописав в него свои пути.
- **Не импортируй `@/shared/i18n/navigation` в proxy:** сборка падает с `'next/root-params' can only be used inside the App Directory` и `Export locale doesn't exist in target module`.

## 6. Строки → сообщения

- `en.json` — source of truth: из него выводятся типы. Остальные локали зеркалят его ключи. Namespace заводи по странице или фиче (`home`, `contact`).
- **Server Components** (большинство): `getTranslations('ns')` в async-компонентах, `useTranslations('ns')` в не-async. Сообщения остаются на сервере.
- **Client Components** получают только то, что им передали. Layout отдаёт клиенту лишь `error`. Островок страницы оборачивай в `<ClientMessages namespaces={['ns']}>`. Если нужна пара строк, проще передать переведённый текст пропом: так сделаны `LangSwitcher` и `ErrorTrigger`. Вложенный провайдер **заменяет** `messages`, а не сливает их ([03-translations.md](./03-translations.md)).
- ICU: плюралы с полными CLDR-категориями для каждой локали (для `ru`/`uk` это `one`/`few`/`many`/`other`). Числа выводи через `#` внутри `plural` или через `{n, number}`, чтобы они форматировались по локали ([04-icu-messages.md](./04-icu-messages.md)). `npm run check:translations` ловит расхождения ключей, аргументов, тегов и plural-категорий.
- Что ещё не перенесено, покажет ESLint: правило `no-restricted-syntax` в [eslint.config.mjs](../eslint.config.mjs) находит текст, написанный прямо в JSX и в `aria-label`, `alt`, `placeholder`, `title`. Строки внутри `{…}` оно не видит, их ищи сам.

## 7. Навигация

- Замени `next/link` на [`@/shared/ui/Link`](../src/shared/ui/Link.tsx) в локализованных страницах. `href` указывай канонический (`/about`), без префикса: префикс и `pathnames` подставятся сами.
- `useRouter`, `usePathname`, `redirect`, `permanentRedirect`, `getPathname` бери из `@/shared/i18n/navigation`. `useParams`, `useSearchParams` и `notFound` остаются из `next/navigation`. Это закреплено ESLint: `no-restricted-imports` в [eslint.config.mjs](../eslint.config.mjs) запрещает `next/link` и `useRouter`/`usePathname`/`redirect`/`permanentRedirect` из `next/navigation`. Перенеси правило вместе с ядром.
- `redirect` и `useRouter` принимают только маршруты из `pathnames`. Любой другой внутренний путь передавай через `internalHref`: `router.push(internalHref('/blog?page=2'))`. Путь от посетителя (`?returnTo=…`) сначала проверь: `internalHref` меняет только тип и пропустит внешний адрес.
- Захардкоженные URL с префиксом (`/ru/...`) замени на канонические. Абсолютные URL для внешних сервисов, писем и metadata строй через `localizePath` + `absoluteUrl`.
- Переключатель языка: [06-navigation.md](./06-navigation.md).

## 8. Где root params недоступны

`next/root-params` работает только в Server Components. В остальных местах локаль передаётся явно:

| Где | Как в шаблоне |
|---|---|
| Server Actions | `action.bind(null, locale)` в Server Component, в action — `hasLocale` и `getTranslations({ locale, namespace })` ([12-server-actions.md](./12-server-actions.md)) |
| Route Handlers | Из `params` + `hasLocale`, свой `generateStaticParams`, затем `getTranslations({ locale, namespace })`: [blog/rss.xml/route.ts](../src/app/[locale]/blog/rss.xml/route.ts) ([12-server-actions.md](./12-server-actions.md#route-handlers)) |
| `opengraph-image` (и `generateImageMetadata`, если используешь) | Из `params` + `hasLocale`, затем `getTranslations({ locale, namespace })` ([07-metadata-seo.md](./07-metadata-seo.md)) |
| Письма, cron, воркер очереди | Локаль из профиля или задачи, `createTranslator` с `loadMessages(locale)`: [confirmation-email.ts](../src/features/contact/api/confirmation-email.ts) ([12-server-actions.md](./12-server-actions.md#письмо-на-языке-получателя)) |

Server Action, который вызывает `getTranslations('ns')` без локали, падает с 500: `request.ts` зовёт `rootParams.locale()`, а в Server Action это ошибка («`import('next/root-params').locale()` was used inside a Server Action. This is not supported»). В старой схеме он получал локаль из заголовка, который ставил proxy. С `next/root-params` этот путь больше не работает, поэтому при миграции такие actions нужно найти все.

## 9. SEO

- Задай `SITE_URL` в каждом окружении, и для сборки, и для запущенного сервера: от него строятся `metadataBase`, canonical, hreflang, sitemap и robots ([07-metadata-seo.md](./07-metadata-seo.md#один-origin-site_url)).
- В `generateMetadata` каждой страницы вызывай `buildPageMetadata({ href, title, description, noindex? })`. Страница со своим `openGraph` заменяет объект layout целиком, поэтому хелпер собирает его полностью ([07-metadata-seo.md](./07-metadata-seo.md)).
- [`sitemap.ts`](../src/app/sitemap.ts) и [`robots.ts`](../src/app/robots.ts) копируй в корень `app/`. `robots.ts` работает как есть. В `sitemap.ts` убери импорт из `@/entities/post` и строку с `getAllPosts` (это демо-блог, без него файл не соберётся), а в `STATIC_PAGES` перечисли свои страницы. На каждую пару «страница × локаль» получается `<url>` с полным набором hreflang.
- OG-картинка ([opengraph-image.tsx](../src/app/[locale]/opengraph-image.tsx)) грузит шрифт с Google Fonts во время сборки, как и `next/font/google` в layout. Для сборки без сети положи `.ttf` в репозиторий и читай его через `fs.readFile` в той же функции. `'use cache'` в ней оставь: без него картинка перестаёт пререндериться.

## 10. Проверки и CI

- [scripts/check-translations.ts](../scripts/check-translations.ts) переносится как есть, если ядро лежит в `src/shared/i18n`. Иначе поправь импорты `formats` и `routing` и `MESSAGES_DIR`.
- [tests/unit](../tests/unit): `href.test.ts`, `proxy-matcher.test.ts` и `check-translations.test.ts` (у него свои словари) переносятся как есть, из `messages.test.ts` — блок про fallback. В `localize-path.test.ts` и `i18n-types.ts` подставь свои пути, ключи и локаль. `feed.test.ts` нужен вместе с RSS. Письмо, `contact-schema.test.ts` и `contact-form.test.tsx` относятся к демо-форме. Тесты идут на `node:test` через `tsx --test`, без сборки и браузера.
- [playwright.config.ts](../playwright.config.ts) переносится как есть, если ядро лежит в `src/shared/i18n`: язык браузера он берёт из `routing.defaultLocale`. Браузеры ставит `npx playwright install`.
- [tests/e2e](../tests/e2e) написаны под маршруты и тексты шаблона, целиком они не переносятся. Возьми:
  - [fixtures.ts](../tests/e2e/fixtures.ts) как есть: тест падает на любой ошибке в консоли (гидрация, клиентский `MISSING_MESSAGE`) и на 404 любого запроса, кроме самого документа. Там же `PAGES` — список страниц из манифеста сборки, по три на маршрут и локаль, так что твои страницы попадут в него сами. Маршруту без `generateStaticParams` нужен отдельный тест;
  - из [i18n.spec.ts](../tests/e2e/i18n.spec.ts) — обход `PAGES` в начале файла: статус, `<html lang>`, консоль и ширина 360 px на каждой странице;
  - из [routing.spec.ts](../tests/e2e/routing.spec.ts) — группы «locale detection and prefixes» и «404s», с заменой `/blog` на свою страницу и без проверок шапки;
  - из [seo.spec.ts](../tests/e2e/seo.spec.ts) — тесты OG-картинки и `robots.txt` и два теста, которые сверяют sitemap со страницами («every URL answers 200…», «every indexable page…»). Остальные бери как образец, с адресами своих страниц. Тест «defensive headers» проверяет `headers()` и `poweredByHeader` из [next.config.ts](../next.config.ts) шаблона.

  `next build` проверяет типы и в `tests/`: тест, который ссылается на демо-namespace (`i18n-types.ts`, `contact-form.test.tsx`), остановит сборку.
- [.github/workflows/ci.yml](../.github/workflows/ci.yml): `check:translations` → lint → `typecheck` → build → `npm test` (unit, затем e2e против production-сборки), с `SITE_URL` в env. Проверка переводов идёт с `--allow-missing`: недостающий перевод — замечание, а не ошибка. Перед релизом запускай её без флага.
- [.github/dependabot.yml](../.github/dependabot.yml) переносится как есть. Правило для `typescript` нужно, пока typescript-eslint и eslint-config-next не принимают TypeScript 7 (сейчас оба требуют `<6.1.0`), правило для `@types/node` — пока в `engines` указана не последняя версия Node.js.
- Подробности — [14-testing.md](./14-testing.md).
- С проектом работают AI-агенты — перенеси в свой `AGENTS.md` разделы про next-intl из [AGENTS.md](../AGENTS.md) шаблона. Блоки `nextjs-agent-*` ведёт сам `next dev`.

## Нелокализованные разделы

Если часть страниц должна жить без `[locale]` (например, `/admin`), ей нужен **свой** корневой layout. Полный разбор с кодом — в [02-app-router.md](./02-app-router.md#если-нужен-раздел-без-локали). Коротко:

- layout клади под статический сегмент: `app/(admin)/admin/layout.tsx`. Прямо в группе (`app/(admin)/layout.tsx`) он ломает типы `next/root-params`, и сборка падает;
- в `request.ts` отличай «маршрут без локали» (`undefined`) от «неверной локали», иначе любой вызов next-intl оттуда закончится `notFound()`. Раздел может говорить и на языке пользователя: [рецепт](./02-app-router.md#раздел-на-языке-пользователя);
- исключи эти пути из matcher proxy (шаг 5);
- переход между разными корневыми layout — полная перезагрузка страницы.

## Миграция со старой схемы next-intl

Признаки старой схемы: `setRequestLocale` в страницах, `requestLocale` в `request.ts`, pass-through `app/layout.tsx` (`return children`), `middleware.ts`. Сначала обнови Next.js до 16.4 и next-intl до 4.16 или новее. Порядок миграции:

1. `request.ts`: `async ({ requestLocale })` → `async ({ locale })` + `rootParams.locale()` и `notFound()` для неизвестного значения ([01-setup.md](./01-setup.md#откуда-берётся-локаль)). `requestLocale` читает `headers()`. С Cache Components сборка на `await requestLocale` останавливается, без них достаточно деструктурировать его, чтобы все страницы стали динамическими.
2. Удали pass-through `app/layout.tsx`. `<html>`/`<body>` уже должны быть в `[locale]/layout.tsx`. Корневая 404 — по схеме шага 4.
3. Удали `setRequestLocale` из всех страниц и layout (deprecated с next-intl 4.13.5). `generateStaticParams` в `[locale]/layout.tsx` **оставь**. `now: new Date()` в `request.ts` и `dynamicParams` с Cache Components убери: сборка на них падает.
4. В layout `const { locale } = await params` → `const locale = await getLocale()`. Получишь union-тип `Locale` без кастов.
5. В `generateMetadata` убери `getTranslations({ locale, namespace })`: хватает `getTranslations('ns')`.
6. В Server Actions, Route Handlers и OG-картинках, наоборот, **добавь** явную локаль (шаг 8).
7. Поставь `next typegen` перед `tsc` в скрипт проверки типов и в CI ([шаг 3](#3-конфиги)).
8. `middleware.ts` → `proxy.ts`: файл с `export default createMiddleware(routing)` переименуй руками, codemod его не трогает ([шаг 5](#5-proxy)).
9. Проверь: `npm run typecheck`, `npm run build` (страницы `○`, без Cache Components — `●`), e2e.

Порядок пройден на небольшом проекте старой схемы без Cache Components. После него сборка проходит и с включёнными флагами.

## Проект без FSD

Ядро шаблона лежит в слое `shared/` по Feature-Sliced Design ([FSD_GUIDE.md](./FSD_GUIDE.md)), но от FSD не зависит. В проекте без FSD положи его в инфраструктурный каталог (`lib/`, `core/`, что принято):

| Шаблон | Проект без FSD |
|---|---|
| `src/shared/i18n/` | `<infra>/i18n/` |
| `src/shared/config/locales.ts`, `site.ts` | `<infra>/i18n/locales.ts`, `<infra>/site.ts` |
| `src/shared/seo/` | `<infra>/seo/` |
| `src/shared/ui/Link.tsx`, `src/shared/lib/href.ts` | `<ui>/Link.tsx`, `<infra>/href.ts` |
| `src/features/locale-switch/` | `<components>/LangSwitcher.tsx` (без бареля импорт — default) |
| `src/proxy.ts`, `src/global.d.ts` | там же, в корне `src/` (или проекта) |

При переезде поправь пути:

- `src/proxy.ts` и `src/global.d.ts` — относительные импорты `./shared/i18n/...`;
- `next.config.ts` — `requestConfig` и `createMessagesDeclaration`;
- `.gitignore` — путь к `*.d.json.ts`;
- `scripts/check-translations.ts` — импорты `formats` и `routing`, `MESSAGES_DIR`;
- `playwright.config.ts` — импорт `routing`;
- `tests/` — относительные импорты `../../src/...`; `tests/unit/proxy-matcher.test.ts` читает `src/proxy.ts` по пути;
- импорты `@/shared/...` внутри скопированных файлов.

Этого хватает: проект с такой раскладкой собирается и проходит `typecheck`, `lint`, `check:translations` и unit-тесты.

В `no-restricted-imports` ([eslint.config.mjs](../eslint.config.mjs)) две части: `paths` запрещают `next/link` и навигацию из `next/navigation` (шаг 7, нужны и без FSD), `patterns` — границы FSD-слайсов. Без FSD переноси только `paths` и правило `no-restricted-syntax` (шаг 6).

## Свой продукт из шаблона

Проекта ещё нет, и ты начинаешь с копии этого репозитория. Порядок пройден от `git clone` до зелёных проверок в трёх браузерах, с двумя языками и в трёх вариантах: главная и `/about`, только главная, главная с `/about` и блогом.

### 1. Начни свою историю в git

```bash
git clone <адрес шаблона> my-product && cd my-product
rm -rf .git && git init -b main
git add -A && git commit -m "next-intl template" && git tag template
npm install
```

Тег `template` хранит всё, что ты дальше удалишь: `git show template:src/features/contact/ui/ContactForm.tsx`. Отправляй его вместе с веткой: `git push -u origin main template`. В `AGENTS.md` допиши строку, иначе AI-агент будет искать удалённые образцы:

```md
- Образцы, которых в проекте уже нет (форма, письмо, блог, RSS, демо, `docs/`), лежат в теге `template`: `git show 'template:<путь>'`.
```

### 2. Удали демо

Команды — для bash и zsh:

```bash
rm -r 'src/app/[locale]'/{demo,blog,contact} src/entities/post src/features/contact src/shared/seo/feed.ts
rm tests/e2e/blog.spec.ts tests/unit/{contact-form.test.tsx,contact-schema.test.ts,feed.test.ts}
npm uninstall zod
```

Страницу `/about` оставь, свой текст впишешь на шаге 3: на ней держатся проверки локализованных URL. Нужен блог — не удаляй `blog`, `entities/post`, `feed.ts`, `blog.spec.ts`, `feed.test.ts`, а в словарях namespace `blog` и ключ `header.blog`.

Из каждого словаря убери namespace `plurals`, `formats`, `errorsDemo`, `blog`, `contact`, `contactForm`, `contactEmail`. **Убери и подписи ссылок:** `blog`, `contact`, `plurals`, `formats` в `header` и `plurals`, `formats`, `errors` в `home.links`. `href` — обычная строка, поэтому ссылку на удалённую страницу typecheck и сборка не замечают, её находит только e2e (`links.spec.ts`). Без подписи она становится ошибкой типов сразу.

Теперь `npm run typecheck` покажет, что поправить:

| Файл | Что сделать |
|---|---|
| `SiteHeader.tsx` и `[locale]/page.tsx` | Убрать пункты меню и ссылки на удалённые страницы |
| `src/app/sitemap.ts` | Без блога убрать импорт `@/entities/post` и строку с `getAllPosts`. В `STATIC_PAGES` оставить только свои адреса: про этот список typecheck молчит, упадёт e2e |
| `tests/unit/messages.test.ts` | Убрать `describe('confirmation email')` и импорты для него |
| `tests/unit/i18n-types.ts` | Подставить свой namespace, например `home`. Вызов `t('items', …)` с комментарием над ним убрать и вернуть с первым своим сообщением, где есть `plural`. Если оставить `items`, typecheck зелёный, но вид аргумента больше не проверяет: ошибку там даёт уже неизвестный ключ |

В `tests/e2e` часть тестов открывает демо-страницы. Строки со звёздочкой пропусти, если оставил блог:

| Файл | Тест | Что сделать |
|---|---|---|
| `i18n.spec.ts` | «ICU demos», вся группа | удалить |
| | «opens the same post under its own slug» * | удалить |
| | «the menu marks the open page and its section» * | убрать адрес поста |
| | «replaces the history entry» * | `/blog` → `/`, в конце ждать адрес и заголовок главной |
| `routing.spec.ts` | «the shared Link localizes pathnames…» | удалить |
| | «unknown blog slug…», «a slug with a literal percent sign…» * | удалить: без блога они зелёные, но проверяют обычную 404 |
| | «requests of the client router…», «the NEXT_LOCALE cookie wins…», «the default locale prefix is removed» * | `/blog` → `/about` |
| `seo.spec.ts` | «demo pages are noindex…» | удалить |
| | «title uses the layout template» | `/ru/contact` → `/ru/o-nas`, заголовок — «О шаблоне» |
| | «one \<url> per page per locale…» | оставить в списке свои адреса |
| | «each page has its own localized OpenGraph tags…» * | адрес и тексты поста → `/uk/pro-nas` |
| | «the OG image and the feed are prerendered…» * | убрать две строки про `feed` |
| `forms-errors.spec.ts` | все, кроме последнего («global-error…») | удалить |

Поставь браузеры для e2e (`npx playwright install`), прогони [все проверки](./15-production-checklist.md#финальный-прогон) и сделай коммит, пока тексты и языки ещё старые: так видно, что сломало удаление, а что — твои правки.

### 3. Впиши своё

- **Языки.** Шаги — в [AGENTS.md](../AGENTS.md#добавление-новой-локали), там же про удаление локали. Редиректы со старых адресов новому сайту не нужны.
- **Тексты.** Namespace `site`, `home`, `about` и `header` в каждом словаре, `src/app/favicon.ico`, README, `npm pkg set name=my-product`.
- **`SITE_URL`, часовой пояс и валюта** — [первый раздел чек-листа](./15-production-checklist.md#1-окружение-и-сборка).
- **Toast.** Без формы его никто не вызывает. Убери `<Toaster>` из `[locale]/layout.tsx`, `common.notifications` из словарей и пакет `sonner`: на каждой странице станет на 9 КБ JavaScript меньше (gzip).
- **`docs/`** можно удалить: проверки в эту папку не заглядывают, а в теге она остаётся.

Потом поправь тесты: адреса и тексты в них записаны буквально. Большую часть меняет поиск с заменой: адреса (`/ru/o-nas`, в регулярках `\/ru\/o-nas`), коды (`ru-RU`, `NEXT_LOCALE=ru`), названия языков (`Русский`) и тексты (`О шаблоне`, `Страница не найдена`, `next-intl template`). Руками — два места:

- Списки, где стоят все языки: `cases` в `routing.spec.ts`, `expected` и `og:locale:alternate` в `seo.spec.ts`, названия языков в «is server-rendered with native language names». Убери строку удалённого языка.
- Тесты, которые переключают русский на украинский: «works from the keyboard…», «takes no second choice…», «is a menu of links» и «global-error…». Если языков осталось два, после замены они переключают украинский на него же. «works from the keyboard…» и «is a menu of links» при этом зелёные, но ничего не проверяют. Поставь целью язык по умолчанию. В «takes no second choice…» поменяй и адрес в `page.route`: `'**/uk/**'` → `'**/about**'`. Со старым адресом тест падает не в каждом браузере.

Тесты в `blog.spec.ts` написаны под посты шаблона. Если блог остался, держи среди своих постов один с разным slug у каждого языка и один без перевода и подставь в тесты их адреса и заголовки.

**Страница `/about` не нужна совсем?** Проще заменить её другой страницей с разным URL у языков: на `/about` держится больше двадцати тестов e2e. Если таких страниц у тебя нет, убери из `routing.ts` весь ключ `pathnames`. С пустым `pathnames: {}` тип пути превращается в `never`, и typecheck падает в `NavLink.tsx`.

## Не переносить: демо

Эти файлы существуют, чтобы показать паттерны. В реальный проект их не копируют:

- Всё, что удаляют команды из [«Свой продукт из шаблона»](#2-удали-демо), и перечисленные там namespace. Как паттерн форму смотри в [12-server-actions.md](./12-server-actions.md).
- `src/app/[locale]/about/` и namespace `home`, `about`, `header`.
- `src/widgets/site-header/` — демо-шапка. Полезна как пример, как передать `LangSwitcher` подписи пропами и отметить открытую страницу в меню (`NavLink.tsx`).
- Спеки `tests/e2e/*.spec.ts` — по списку из [шага 10](#10-проверки-и-ci).
