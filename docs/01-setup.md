# Установка и конфигурация

Здесь собраны файлы, которые подключают next-intl к Next.js: что в каждом из них, почему так и на какие грабли наступают при переносе. Структура маршрутов (`[locale]` как root layout, `generateStaticParams`, Cache Components) описана в [02-app-router.md](./02-app-router.md), перенос в существующий проект — в [PORTABILITY.md](./PORTABILITY.md).

```
next.config.ts                     createNextIntlPlugin: путь к request.ts + типы сообщений; Cache Components, Tailwind
tsconfig.json                      allowArbitraryExtensions (для en.d.json.ts)
src/proxy.ts                       next-intl middleware: локаль, редиректы, rewrite, cookie
src/global.d.ts                    AppConfig: Messages, Locale, Formats
src/shared/i18n/routing.ts         локали, префиксы, pathnames — общий конфиг proxy и навигации
src/shared/i18n/request.ts         локаль из next/root-params, обработка ошибок
src/shared/i18n/formats.ts         именованные форматы и часовой пояс, работает и вне Next.js
src/shared/i18n/load-messages.ts   загрузка словаря с fallback на en, работает и вне Next.js
src/shared/i18n/navigation.ts      Link, redirect, useRouter, getPathname… + internalHref, localizePath
src/shared/i18n/messages/*.json    переводы; en.json — source of truth
src/shared/config/site.ts          SITE_URL — канонический origin; env нужен и сборке, и серверу (см. 07)
src/app/[locale]/layout.tsx        корневой layout (src/app/layout.tsx нет — см. 02)
```

## 1. Установка

```bash
npm install next-intl
```

Версии всего стека — в [package.json](../package.json). Для схемы шаблона критична нижняя граница Next.js — **16.4**: в 16.3 появился `next/root-params`, в 16.4 — `ensureStatic` на странице поста. Без `ensureStatic` шаблон собирается и на 16.3, но первый ответ на неизвестный slug — 200. По документации next-intl, в более ранних версиях `next/root-params` включает `experimental.rootParams`; на ещё более старых остаётся legacy-схема с `setRequestLocale`, и этот шаблон к ним как есть не подходит. От next-intl нужна 4.16 или новее: `localizePath` и `LangSwitcher` передают query строкой. Версия 4.15 молча портит URL: `localizePath('ru', '/about?tab=1')` даёт `/ru/o-nas?0=t&1=a&2=b…`.

Замеры в этой главе сделаны на Next.js 16.5.3 и next-intl 4.17.5.

## 2. `src/shared/i18n/routing.ts`

Общий конфиг маршрутизации. Его импортируют proxy, навигационные API (в том числе клиентские), `scripts/check-translations.ts` (обычный Node через `tsx`), конфиг и e2e-фикстуры Playwright, `global-error.tsx` и SEO-хелперы. Поэтому в нём нет серверных зависимостей, и добавлять их туда нельзя. Всё серверное живёт в `request.ts`.

```ts
export const routing = defineRouting({
  locales: ['en', 'ru', 'uk'],
  defaultLocale: 'en',
  // The default locale is served without a prefix (`/about`), the others
  // with one (`/ru/o-nas`). Trade-offs vs 'always': docs/08-pathnames.md.
  localePrefix: 'as-needed',
  // Every UNPREFIXED URL (`/`, `/about`) redirects by NEXT_LOCALE cookie, then
  // Accept-Language: a Russian browser opening /about lands on /ru/o-nas.
  localeDetection: true,
  // NEXT_LOCALE stays a session cookie (next-intl's default). The proxy sets
  // it on document requests whose locale differs from the cookie or from
  // Accept-Language — e.g. an English browser landing on /ru/… from search —
  // so also for visitors who never chose a language, and a long-lived cookie
  // becomes a consent question (GDPR/ePrivacy).
  // To persist the choice across browser restarts, opt in explicitly:
  //   localeCookie: { maxAge: 60 * 60 * 24 * 365 }
  // See docs/13-locale-persistence.md.
  //
  // hreflang is emitted by page metadata and sitemap.xml with the canonical
  // SITE_URL (src/shared/seo). The proxy's `Link` header would duplicate it
  // using the request host, which differs behind reverse proxies/previews.
  alternateLinks: false,
  // Only routes whose URL DIFFERS across locales belong here. Routes with
  // identical URLs work without an entry — next-intl just prefixes the locale.
  // For typed-Link DX with this minimal pathnames map, see @/shared/ui/Link.
  pathnames: {
    '/about': { en: '/about', ru: '/o-nas', uk: '/pro-nas' },
  },
})
```

| Опция | В шаблоне | Дефолт next-intl | Почему так |
|---|---|---|---|
| `localePrefix` | `'as-needed'` | `'always'` | Основная локаль без префикса (`/about`), остальные с ним (`/ru/o-nas`). Компромиссы — ниже. |
| `localeDetection` | `true` | `true` | Задано явно, чтобы контракт был виден. |
| `localeCookie` | не задан | `{ name: 'NEXT_LOCALE', sameSite: 'lax' }`, без `maxAge` | Сессионная cookie. Годовая — осознанный opt-in, см. ниже. |
| `alternateLinks` | `false` | `true` | hreflang отдают metadata и `sitemap.xml` от `SITE_URL`. Заголовок `Link` из proxy строится от хоста запроса (`x-forwarded-host`/`host`), а за reverse proxy и на preview-доменах он другой. |
| `pathnames` | только `/about` | — | Сюда попадают только маршруты с разными URL по локалям. Почему не все — [08-pathnames.md](./08-pathnames.md). |

**Компромиссы `as-needed`.** URL без префикса не закреплён за основной локалью: к любому такому адресу, а не только к `/`, proxy применяет определение языка. `/about` в браузере с `Accept-Language: ru` и без cookie отвечает `307 → /ru/o-nas`, а лишний префикс `/en/about` — `307 → /about`. Когда вместо этого брать `'always'` или выключать `localeDetection`, а также опции, которых в шаблоне нет (`domains`, `prefixes`, `localeCookie: false`, `basePath`, `trailingSlash`), разобрано в [08-pathnames.md](./08-pathnames.md#localeprefix-as-needed-always-never).

**Cookie `NEXT_LOCALE`.** Её ставят proxy и клиентская навигация next-intl, причём proxy — и посетителю, который язык не выбирал, а просто открыл `/ru`-ссылку. Отсюда дефолт без `maxAge`: долгоживущая cookie — вопрос согласия (GDPR/ePrivacy). Когда именно она ставится и как задать язык после логина — в [13-locale-persistence.md](./13-locale-persistence.md).

**RTL.** Направление текста задаёт не `routing.ts`, а `TEXT_DIRECTION` в [src/shared/config/locales.ts](../src/shared/config/locales.ts): `Record<Locale, 'ltr' | 'rtl'>`. Layout ставит по нему `<html dir={TEXT_DIRECTION[locale]}>`. Из-за типа `Record` новая локаль в `routing.locales` даёт ошибку tsc, пока для неё не выбрано направление (для арабского или иврита это `'rtl'`).

## 3. `src/shared/i18n/request.ts`

Конфиг запроса для серверного кода: Server Components, `generateMetadata`, Server Actions. next-intl оборачивает его в React `cache()`: в пределах одного запроса функция выполняется один раз на каждое значение `locale`-override.

### Откуда берётся локаль

```ts
export default getRequestConfig(async ({ locale }) => {
  // `locale` is an explicit override from the caller — e.g.
  // getTranslations({ locale, namespace }) in a Server Action or Route
  // Handler, where next/root-params is not available (Next.js plans support
  // for Route Handlers only).
  if (!locale) {
    // The value of the [locale] segment of the root layout. Works during
    // static rendering — no setRequestLocale needed in pages/layouts.
    const param = await rootParams.locale()
    if (!hasLocale(routing.locales, param)) notFound()
    locale = param
  }
```

- **`rootParams.locale()`** возвращает значение сегмента `[locale]`. Сегмент должен принадлежать **корневому** layout, поэтому `src/app/layout.tsx` в шаблоне нет: если вернуть pass-through layout, `[locale]` перестанет быть root param, и `next typegen` запишет в `.next/types/root-params.d.ts` `// No root params detected.` вместо `export function locale(): Promise<string>`. Типы `next/root-params` генерируют `next dev`, `next build` и `next typegen`. Подробнее — в [02-app-router.md](./02-app-router.md).
- **Аргумент `locale`** — явный override от вызывающего: `getTranslations({ locale, namespace })`, `getFormatter({ locale })`. Он нужен там, где root params недоступны: в Server Actions, Route Handlers и метаданных-картинках (`opengraph-image`). Без явной локали Server Action отвечает 500, а пререндеренный Route Handler и `opengraph-image` валят `next build` (`` used `import('next/root-params').locale()` inside a Route Handler ``). Паттерн с `.bind(null, locale)` описан в [12-server-actions.md](./12-server-actions.md).
- **`notFound()` для неизвестного значения.** Через proxy сюда невалидная локаль не попадает: `/xx/about` proxy считает путём без префикса и отдаёт локализованную 404 через `[locale]/[...rest]`. Невалидное значение приходит только с путями, которые matcher пропускает мимо proxy (`/api/foo`, `/unknown.txt`, `/blog/v1.2`), и такую 404 показывает корневая `src/app/not-found.tsx`. Какой URL какую 404 получает — таблица в [09-error-pages.md](./09-error-pages.md#какой-url-куда-попадает).
- **Не читай `requestLocale`.** Это геттер, который вызывает `headers()`: с Cache Components `await requestLocale` валит сборку, без них даже деструктуризация переводит весь сайт в динамический рендеринг. Вместе с `setRequestLocale` он deprecated и в шаблоне не нужен ([02-app-router.md](./02-app-router.md#setrequestlocale-и-requestlocale-больше-не-нужны)).

### Что возвращает конфиг

| Поле | В шаблоне | Зачем |
|---|---|---|
| `locale` | из root params или override | Валидированная локаль, тип `Locale` (см. `global.d.ts`). |
| `messages` | `await loadMessages(locale)` | Словарь локали, наложенный на `en.json`. Ключ, которого в `ru.json` нет или у которого пустая строка, показывается по-английски, а не путём `ns.key`. Сам next-intl между локалями не откатывается. Загрузчик живёт отдельно, в [load-messages.ts](../src/shared/i18n/load-messages.ts): `request.ts` вне Next.js не импортируется, а словарь нужен и письмам, и cron, и unit-тестам. Подробнее — [03-translations.md](./03-translations.md#fallback-на-defaultlocale). |
| `timeZone` | `TIME_ZONE` = `'Europe/Kyiv'` из [formats.ts](../src/shared/i18n/formats.ts) | Без него next-intl берёт часовой пояс сервера (`Intl.DateTimeFormat().resolvedOptions().timeZone`), а на хостинге это обычно UTC. Клиентский провайдер наследует значение с сервера. |
| `now` | не задан | С Cache Components `now: new Date()` валит сборку: «encountered the unstable value `new Date()` while prerendering». Опорную дату для относительного времени передавай явно, «живое» время считай в клиентском островке под `<Suspense>`. Подробнее — [05-formatting.md](./05-formatting.md#относительное-время-и-now). |
| `formats` | `formats` из того же файла (`satisfies Formats`) | Именованные форматы `short`, `long`, `withTime`, `currency`, `percent`. Имя, совпадающее со встроенным ICU-стилем, перекрывает его и в сообщениях (`{date, date, long}`). Подробнее — [05-formatting.md](./05-formatting.md). |
| `onError`, `getMessageFallback` | см. ниже | Действуют **только на сервере**. |

### Ошибки: `onError` и `getMessageFallback`

Если ничего не настраивать, next-intl пишет ошибку в `console.error` и рендерит `namespace.key`. Пропущенный перевод не проходит молча, он попадает в лог. Шаблон меняет две вещи:

```ts
    onError(error) {
      if (error.code === IntlErrorCode.MISSING_MESSAGE) {
        // Missing keys are already backfilled from the default locale (see
        // loadMessages), so reaching this means the key is missing in en.json
        // too — a real bug, not an untranslated string.
        console.error('[next-intl] Missing message:', error.message)
        return
      }
      // Wire both branches to your error tracker (Sentry, etc.) in production.
      console.error('[next-intl]', error)
    },
    // Only applies to Server Components: functions can't cross to the client,
    // so Client Components use next-intl's default (`namespace.key`).
    getMessageFallback({ namespace, key }) {
      const path = [namespace, key].filter(Boolean).join('.')
      return process.env.NODE_ENV === 'development' ? `[!${path}]` : path
    },
```

- `MISSING_MESSAGE` после fallback на `en.json` означает, что ключа нет и в исходном словаре. Это баг, а не непереведённая строка, поэтому он логируется как ошибка в любом окружении. Остальные коды (ошибка форматирования, неверные ICU-аргументы) — тоже баги. Обе ветки нужно подключить к трекеру. Страницы статические, поэтому серверные ошибки появляются в логе **сборки**, а не в логе запросов, и сборку они не роняют.
- В dev пропущенный ключ виден в UI как `[!about.body]`, в production рендерится `about.body`.
- **Только Server Components.** Функции не сериализуются, поэтому `NextIntlClientProvider` не передаёт их на клиент. В Client Component пропущенный ключ отработает по дефолту: `console.error` и `namespace.key`, без маркера `[!…]`. Чтобы маркер работал и на клиенте, нужен отдельный клиентский провайдер с этими функциями (документация next-intl: [How can I provide non-serializable props like `onError` to `NextIntlClientProvider`?](https://next-intl.dev/docs/usage/configuration#nextintlclientprovider-non-serializable-props)). К примеру оттуда добавь `locale={useLocale()}`: без него сборка падает ([03-translations.md](./03-translations.md#ошибки-и-fallback-на-клиенте)). В шаблоне его нет: e2e-фикстура валит тест на любой `console.error`, и клиентский `MISSING_MESSAGE` ловится там ([14-testing.md](./14-testing.md)).

## 4. `src/shared/i18n/navigation.ts`

```ts
export const {
  Link,
  redirect,
  permanentRedirect,
  usePathname,
  useRouter,
  getPathname,
} = createNavigation(routing)
```

```ts
type InternalHref = Parameters<typeof getPathname>[0]['href']

export function internalHref(path: string): InternalHref {
  return splitHref(path) as InternalHref
}

export function localizePath(locale: Locale, href: string): string {
  const split = splitHref(href)
  if (typeof split === 'string') {
    // Untyped href: the same deliberate trade-off as in @/shared/ui/Link.
    return getPathname({ locale, href: split as never })
  }
  // getPathname ignores the hash, so it is appended here.
  const { hash, ...rest } = split
  return getPathname({ locale, href: rest as never }) + (hash ? `#${hash}` : '')
}
```

`splitHref` из [src/shared/lib/href.ts](../src/shared/lib/href.ts) разбирает внутренний путь с query или hash в объект `{ pathname, query, hash }`, где `query` — строка. Без этого `pathnames` не применился бы: next-intl сопоставляет с `pathnames` только pathname, и `'/about?tab=1'` превратился бы в `/ru/about?tab=1` вместо `/ru/o-nas?tab=1`. Якоря, внешние URL, `mailto:` и `tel:` проходят без изменений. Тот же разбор делает обёртка `@/shared/ui/Link`.

| Экспорт | Где | Что даёт |
|---|---|---|
| `Link` | Server / Client | Префикс локали и маппинг `pathnames`. В коде шаблона используется не напрямую, а через обёртку `@/shared/ui/Link` с `href: string` ([06-navigation.md](./06-navigation.md)). |
| `redirect`, `permanentRedirect` | Server Components, Server Actions | Редирект на локализованный URL: `redirect({ href, locale })`. |
| `useRouter` | Client | `router.push/replace(href, { locale })`. |
| `usePathname` | Client | Канонический путь без префикса и без локализованного сегмента (`/about` на `/ru/o-nas`). |
| `internalHref` | Client / Server, кроме proxy | Любой внутренний путь для `useRouter` и `redirect`, которые принимают только маршруты из `pathnames`: `router.push(internalHref('/blog?page=2'))`. Query сохраняется, hash отбрасывается. Путь от посетителя сначала проверь ([06-navigation.md](./06-navigation.md#userouter)). |
| `getPathname` | Где угодно, кроме proxy | Путь для конкретной локали. Не добавляет `basePath`. Query принимает объектом или строкой. |
| `localizePath` | Где угодно, кроме proxy | `getPathname` для произвольной строки, в том числе с query и hash: `localizePath('ru', '/about?tab=1#team') → '/ru/o-nas?tab=1#team'`. Касты нетипизированного `href` есть только в `navigation.ts` и в `@/shared/ui/Link`. |

`useRouter`, `usePathname`, `redirect` и `permanentRedirect` бери отсюда, а не из `next/navigation`: иначе не применятся ни `pathnames`, ни префикс. Импорт этих четырёх имён (и `next/link`) из Next.js запрещает правило ESLint `no-restricted-imports`. `useParams`, `useSearchParams` и `notFound` остаются из `next/navigation`.

> **Не импортируй `navigation.ts` в `proxy.ts`.** В proxy `next-intl/navigation` резолвится в серверный вариант. Тот читает конфиг запроса, `request.ts` импортирует `next/root-params`, а этот модуль доступен только в App Router. `next build` падает с двумя ошибками: `'next/root-params' can only be used inside the App Directory` и `Export locale doesn't exist in target module`. Как построить локализованный URL в proxy — в примере с auth ниже.

## 5. Плагин: `next.config.ts`

```ts
const withNextIntl = createNextIntlPlugin({
  requestConfig: './src/shared/i18n/request.ts',
  experimental: {
    // Generates en.d.json.ts next to en.json (on dev/build/`next typegen`) so
    // ICU arguments are strictly typed: t('items', { count: 'x' }) is a type
    // error, and `{min, plural, …}` requires a number.
    createMessagesDeclaration: './src/shared/i18n/messages/en.json',
  },
})
```

**`requestConfig`.** Плагин делает alias `next-intl/config` на этот файл, и через него серверные API (`getTranslations`, `getLocale`, `getFormatter`, …) находят конфиг. Клиент получает конфигурацию не от плагина, а от `NextIntlClientProvider`. Если провайдер отрендерен из Server Component, он наследует из `request.ts` `locale`, `timeZone` и `formats`. `messages` он тоже унаследовал бы, причём все, поэтому шаблон передаёт их явно и только нужные namespace через `<ClientMessages>` ([03-translations.md](./03-translations.md)). Без аргумента плагин ищет `./i18n/request.{ts,tsx,js,jsx}` и `./src/i18n/request.*`. Путь шаблона нестандартный, поэтому он задан явно. Путь должен быть **относительным**: с абсолютным под Turbopack плагин бросает ошибку. Если в `next.config` остался ключ `i18n` от Pages Router, удали его: плагин предупредит о конфликте, а `next build` упадёт.

**`createMessagesDeclaration`.** TypeScript выводит импортированный JSON как `{ title: string }` и теряет текст сообщений, а вместе с ним ICU-аргументы. Плагин генерирует рядом с `en.json` файл `en.d.json.ts` с литеральными типами, и `t('items', { count: 'x' })` становится ошибкой типов. Нужно три вещи:

1. `"allowArbitraryExtensions": true` в [tsconfig.json](../tsconfig.json). Без этого `tsc` падает на обычном импорте `en.json`, как в [tests/e2e/i18n.spec.ts](../tests/e2e/i18n.spec.ts): `TS6263: Module '…/en.json' was resolved to '…/en.d.json.ts', but '--allowArbitraryExtensions' is not set`.
2. `src/shared/i18n/messages/*.d.json.ts` в [.gitignore](../.gitignore): это сгенерированный файл.
3. `"typecheck": "next typegen && tsc --noEmit --incremental false"` в `package.json` (`--incremental false` — чтобы устаревший `tsconfig.tsbuildinfo` не маскировал правки ICU-аргументов). Файл создаётся при `next dev` (и пересоздаётся при правке `en.json`), `next build` и `next typegen`. На чистом checkout без `next typegen` `tsc` падает на `PageProps`, `LayoutProps` и `RouteContext`, а `next/root-params` и `en.json` получают рыхлые типы (`any`/`string`), и ICU-аргументы молча не проверяются.

Опция находится под `experimental`. Подробнее о типизации — [03-translations.md](./03-translations.md).

**Не включено: `experimental.messages.precompile`** (AOT-компиляция ICU-сообщений, −8,7 КБ gzip клиентского JS). Почему и как включить — в [03-translations.md](./03-translations.md#опционально-прекомпиляция-сообщений).

**Монорепозиторий.** Пути плагина считаются от рабочего каталога, а не от `next.config.ts`. Запуск из корня (`next build apps/web`) падает: «`createMessagesDeclaration` points to a non-existent file: …». Собирай из каталога приложения — `npm run build -w apps/web` из корня именно это и делает. Словари могут лежать в общем пакете: в `load-messages.ts` импортируй `` `@acme/messages/${locale}.json` ``, в `global.d.ts` — тип из `@acme/messages/en.json`, а в `createMessagesDeclaration` укажи `'../../packages/messages/en.json'`. Сборка и строгие типы аргументов при этом работают. Путь к словарям поправь и в `scripts/check-translations.ts`, `tests/unit/messages.test.ts`, `tests/e2e/i18n.spec.ts` и `.gitignore`: `en.d.json.ts` появится в общем пакете.

### Остальное в `nextConfig`

```ts
  cacheComponents: true,
  partialPrefetching: true,

  // Tailwind CSS v4 as a Turbopack loader.
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
```

- **`cacheComponents`, `partialPrefetching`** — дефолты `create-next-app`. Что они меняют для локализованных страниц и что делать проекту без них — в [02-app-router.md](./02-app-router.md#cache-components).
- **`turbopack.rules`** подключает Tailwind. Плагин next-intl добавляет в тот же блок `resolveAlias` для `next-intl/config`, твои настройки `turbopack` он сохраняет.
- **`experimental.optimisticRouting: false`** нужен из-за `localePrefix: 'as-needed'` ([06-navigation.md](./06-navigation.md#зачем-optimisticrouting-false)).
- **`headers()`** ставит минимальные защитные заголовки. CSP среди них нет, рецепты — [ниже](#композиция-csp-с-nonce).

**Грабли: своя функция `webpack`.** `next dev` и `next build` идут через Turbopack. Обычно Next.js валит сборку, если в конфиге есть `webpack`, но нет `turbopack`. С next-intl блок `turbopack` есть всегда, поэтому сборка проходит, а функция `webpack` **молча не вызывается**. Перенеси такие настройки в `turbopack` или собирай с `--webpack`. Во втором случае Tailwind подключай через `@tailwindcss/postcss`: loader из `turbopack.rules` там не работает. И у 404 из `[...rest]` во вкладке остаётся название сайта вместо заголовка страницы (Next.js 16.5.3).

## 6. `src/global.d.ts`

```ts
declare module 'next-intl' {
  interface AppConfig {
    Messages: typeof messages
    Locale: (typeof routing.locales)[number]
    // Makes named format strings ('short', 'currency', …) type-checked and
    // autocompleted. `formats` is the single source of truth in formats.ts.
    Formats: typeof formats
  }
}
```

- `Messages` — тип `en.json`. С `en.d.json.ts` он литеральный, поэтому проверяются и ключи, и аргументы.
- `Locale` — union `'en' | 'ru' | 'uk'`. Бери его как `import type { Locale } from 'next-intl'`, собственного типа в `routing.ts` нет. `getLocale()` и `useLocale()` возвращают этот union, а `hasLocale(routing.locales, value)` сужает строку до него. Новая локаль в `routing.locales` расширит тип автоматически.
- `Formats` — имена из `formats` в `formats.ts` проверяются и автодополняются в `format.dateTime(date, 'short')`.

## 7. `src/proxy.ts`

В Next.js 16 `middleware.ts` переименован в `proxy.ts`. Codemod (`npx @next/codemod@latest middleware-to-proxy .`) файл вида `export default createMiddleware(routing)` не трогает («1 unmodified»), переименуй его руками. Импорт остаётся `next-intl/middleware`. Proxy по умолчанию работает на Node.js runtime, а опцию `runtime` в этом файле задать нельзя.

```ts
const byVisitor = createMiddleware(routing)
const byUrl = createMiddleware({ ...routing, localeDetection: false })

function handleI18nRouting(request: NextRequest) {
  return request.headers.get('sec-fetch-dest') === 'empty' ? byUrl(request) : byVisitor(request)
}

export default handleI18nRouting

export const config = {
  // Run on every page path EXCEPT:
  // - the /api segment (/api, /api/… — but not /apiary), /_next…, /_vercel…;
  // - paths with a dot: /favicon.ico, /sitemap.xml, /robots.txt;
  // - an `opengraph-image` segment at any depth (/en/opengraph-image): served
  //   as-is, so `as-needed` doesn't redirect /en/… away (src/shared/seo/og-image.ts).
  // Excluded paths skip ALL proxy logic — keep that in mind when composing
  // auth or CSP into this file. tests/unit/proxy-matcher.test.ts pins it down.
  matcher: '/((?!api(?:/|$)|_next|_vercel|(?:.*/)?opengraph-image(?:/|$)|.*\\..*).*)',
}
```

На каждый подходящий запрос proxy делает три вещи:

1. **Определяет локаль**: префикс в URL, затем cookie `NEXT_LOCALE`, затем `Accept-Language`, затем `defaultLocale`. Для запросов клиентского роутера cookie и `Accept-Language` не учитываются.
2. **Отвечает redirect или rewrite.** `/about` переписывается во внутренний `/en/about`. `/en/about` редиректится на `/about`. `/ru/about` редиректится на `/ru/o-nas`, а `/ru/o-nas` переписывается в `/ru/about`. В рендер передаётся заголовок запроса с локалью.
3. **Синхронизирует cookie** ([13-locale-persistence.md](./13-locale-persistence.md#кто-и-когда-ставит-cookie)). Заголовок `Link` с hreflang не ставит, потому что `alternateLinks: false`.

**Зачем две копии middleware.** Язык посетителя решает, что показать при загрузке страницы. Префетчи и переходы роутера (`Sec-Fetch-Dest: empty`) остаются на языке своего URL. С одной копией ответ на префетч `/blog` зависел бы от cookie. Если посетитель переключил язык в соседней вкладке, пока первая ещё загружала ссылки, роутер получал редирект на `/ru/blog`, не мог сопоставить его с маршрутом и повторял префетчи без конца. В Chromium при задержке сети 150 мс так вышло в 6 прогонах из 6, около 13 запросов в секунду. При `localePrefix: 'never'` вторая копия не нужна и вредна ([08-pathnames.md](./08-pathnames.md#never)).

### Matcher: что важно знать

- `matcher` должен быть константой: Next.js разбирает его статически при сборке, переменные игнорируются.
- **Пути с точкой proxy не видит.** `/blog/v1.2` для основной локали не будет переписан и уйдёт в `[locale]=blog` → корневая английская 404. Если такие slug-и возможны, добавь отдельную запись в matcher. Для блога хватит `matcher: ['…текущая строка…', '/blog/:slug']`. Шаблон из документации next-intl, `'/([\\w-]+)?/users/(.+)'`, для блога не бери: `'/([\\w-]+)?/blog/(.+)'` захватит и `/en/blog/rss.xml`. Лента переедет на адрес без префикса, а русский браузер получит вместо английской русскую.
- **`api(?:/|$)`, а не `api`, как в официальном matcher next-intl.** Голый `api` отрезает любой путь, который начинается с этих букв: `/apiary` и `/api-docs` прошли бы мимо proxy и получили корневую английскую 404. С привязкой к сегменту они идут через proxy (`x-middleware-rewrite: /en/apiary`), а `/api` и `/api/foo` по-прежнему нет. Если переносишь matcher из документации next-intl или из старого проекта, исправь это место.
- **OG-картинки исключены по целому сегменту** `(?:.*/)?opengraph-image(?:/|$)` на любой глубине. Иначе `as-needed` редиректил бы `/en/opengraph-image` на путь без префикса ([07-metadata-seo.md](./07-metadata-seo.md)). Привязка к сегменту нужна, чтобы исключение не задело страницы вроде `/blog/designing-opengraph-images`. RSS тоже живёт мимо proxy, из-за точки в `rss.xml`, поэтому его адрес всегда с префиксом: `/en/blog/rss.xml`.
- Нелокализованный раздел (админка, вебхуки, docs) добавь в исключения. Иначе proxy перепишет `/admin` в `/en/admin`, и запрос упадёт в `[locale]/[...rest]` → 404.
- Matcher закреплён unit-тестом [tests/unit/proxy-matcher.test.ts](../tests/unit/proxy-matcher.test.ts). Тест читает строку или массив строк из `src/proxy.ts` и проверяет их через `unstable_doesMiddlewareMatch` из `next/experimental/testing/server`: какие пути идут через proxy, а какие нет. Меняешь matcher — дополни списки путей в тесте. Запуск: `npm run test:unit` (`node:test` через `tsx`, без сборки).

### Композиция: auth-проверка в proxy

Наивная проверка `request.nextUrl.pathname.startsWith('/admin')` при `localePrefix: 'as-needed'` пропускает `/ru/admin` и `/uk/admin/users`. Кроме того, в сыром пути стоит локализованный сегмент: `/ru/akkaunt` или, для кириллического URL, `/uk/%D0%BE%D0%B1%D0%BB…` открывают `/account`, а строковое сравнение этого не видит. Надёжнее проверять путь, **куда next-intl маршрутизирует запрос**. Это всегда `/<locale>/<канонический путь>` с развёрнутыми `pathnames`.

```ts
// src/proxy.ts — example: auth + next-intl
import { type NextRequest, NextResponse } from 'next/server'
import { hasLocale } from 'next-intl'
import createMiddleware from 'next-intl/middleware'

import { routing } from './shared/i18n/routing'

// byVisitor, byUrl and handleI18nRouting() stay as they are in the template.

// Canonical paths: no locale prefix, no localized segments from `pathnames`.
const PROTECTED_PATHS = ['/account', '/admin']

function isProtected(pathname: string) {
  return PROTECTED_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

function guard(request: NextRequest, signedIn: boolean) {
  const response = handleI18nRouting(request)

  // A redirect (/en/admin → /admin, / → /ru) is checked when the browser
  // follows it: that request passes through the proxy again.
  if (!response.ok) return response

  // Where next-intl routes the request: /<locale>/<canonical path>, with
  // `pathnames` resolved. /admin → /en/admin, /ru/admin → /ru/admin,
  // /ru/akkaunt → /ru/account (also for non-ASCII localized segments).
  const target = new URL(response.headers.get('x-middleware-rewrite') ?? request.url, request.url)
  const [, locale, ...rest] = target.pathname.split('/')
  const pathname = `/${rest.join('/')}`

  if (hasLocale(routing.locales, locale) && isProtected(pathname) && !signedIn) {
    // next-intl normalizes this URL on the next pass (/en/login → /login).
    const login = new URL(`/${locale}/login`, request.url)
    // The canonical path (/account), not the address bar (/ru/akkaunt).
    login.searchParams.set('returnTo', pathname + request.nextUrl.search)
    return NextResponse.redirect(login)
  }

  return response
}

export default function proxy(request: NextRequest) {
  // Optimistic check (cookie presence only). Verify the session again where
  // the data is read: Server Components, Server Actions, Route Handlers.
  return guard(request, request.cookies.has('session'))
}

export const config = {
  matcher: '/((?!api(?:/|$)|_next|_vercel|(?:.*/)?opengraph-image(?:/|$)|.*\\..*).*)',
}
```

Пример проверен `tsc`, ESLint и production-сборкой с Cache Components в копии шаблона. В копию добавили страницы `admin`, `admin/users`, `account`, `login` и запись `'/account': { en: '/account', ru: '/akkaunt', uk: '/обліковий-запис' }` в `pathnames`. Результаты без cookie `session` (к адресу логина добавляется ещё `?returnTo=…`, в таблице он опущен):

| Запрос | Ответ |
|---|---|
| `/admin`, `/account` | `307 → /en/login` (затем `307 → /login`) |
| `/ru/admin`, `/ru/akkaunt` | `307 → /ru/login` |
| `/uk/admin/users`, `/uk/обліковий-запис` | `307 → /uk/login` |
| `/en/admin` | `307 → /admin` (next-intl), затем проверка |
| `/admin` с `Accept-Language: ru` | `307 → /ru/admin` (next-intl), затем `→ /ru/login` |
| `POST /ru/admin` (Server Action), RSC-запрос роутера | `307 → /ru/login` |
| `/ru/o-nas`, `/login`, `/ru/login` | проходят без проверки |
| `/%61dmin`, `/ru/%61dmin`, `/r%75/admin` | `404`, в том числе с cookie: next-intl декодирует только то, что кодируют сами браузеры |
| с cookie `session` | `200` на всех защищённых страницах |

Почему код устроен именно так:

- **`response.ok`.** Редиректы next-intl (`/en/admin → /admin`, `/ → /ru`) пропускаются без проверки. Браузер повторит запрос, и он снова пройдёт через proxy.
- **`x-middleware-rewrite`.** Для основной локали next-intl делает rewrite (`/admin → /en/admin`). Для `/ru/admin` rewrite не нужен, и тогда путь берётся из `request.url`. Если используешь `basePath`, отрежь его перед разбором.
- **Логин строится как `/${locale}/login`**, а не через `localizePath`: `navigation.ts` в proxy не импортируется (раздел 4). Следующий проход next-intl сам приведёт URL к каноническому виду (`/en/login → /login`, локализованный путь, если он есть в `pathnames`). Цена — лишний редирект для основной локали.
- **Proxy — только оптимистичная проверка.** Документация Next.js (Authentication) о proxy: «it should not be your only line of defense in protecting your data». Поддельная cookie его пройдёт. `/api` исключён из matcher, поэтому Route Handlers защищай сами.

**Сама сессия проверяется там, где читаются данные.** С Cache Components такой компонент стоит под `<Suspense>`: чтение `cookies()` вне границы валит сборку.

```tsx
// src/shared/lib/session.ts — example
export async function verifySession() {
  const session = (await cookies()).get('session')?.value
  // Replace with a real lookup: the cookie alone proves nothing.
  if (session !== 'valid') redirect({ href: internalHref('/login'), locale: await getLocale() })
  return { user: 'Alex' }
}

// src/app/[locale]/admin/page.tsx — example
export default function AdminPage() {
  return (
    <section>
      <h1>{'Admin'}</h1>
      <Suspense fallback={<p>…</p>}>
        <Dashboard />
      </Suspense>
    </section>
  )
}

async function Dashboard() {
  const { user } = await verifySession()
  return <p>{user}</p>
}
```

`cookies` — из `next/headers`, `redirect` и `internalHref` — из `@/shared/i18n/navigation`, `getLocale` — из `next-intl/server`. Учти два следствия:

- всё, что вне `<Suspense>`, попадает в общую статическую оболочку. Личные данные рендери только после `verifySession()`;
- `redirect()` под `<Suspense>` срабатывает, когда ответ уже начался: поддельная cookie получает 200, а на `/ru/login` уводят роутер и `<meta http-equiv="refresh">`. Настоящий 307 отдаёт только proxy.

#### `returnTo` и библиотека входа

Человек открыл `/ru/akkaunt?tab=1`, вошёл и ждёт свой аккаунт, а не главную. Поэтому `guard` дописывает к адресу логина `returnTo=/account?tab=1`: канонический путь, без префикса и локализованного сегмента. После входа язык может смениться на язык профиля, и `/account` станет `/uk/обліковий-запис`. Адресу `/ru/akkaunt` достался бы второй префикс.

`returnTo` приходит от посетителя, и подставлять его в `redirect` без проверки нельзя. Форма, проверка и сам переход — в [13-locale-persistence.md](./13-locale-persistence.md#вернуть-на-страницу-с-которой-увели).

С готовой библиотекой меняется только экспорт по умолчанию. **Better Auth** (1.7.32):

```ts
import { getSessionCookie } from 'better-auth/cookies'

export default function proxy(request: NextRequest) {
  return guard(request, getSessionCookie(request) !== null)
}
```

`getSessionCookie` смотрит только, есть ли cookie, и настроек библиотеки не читает. Поменял `cookiePrefix` или имя cookie — передай их вторым аргументом: `getSessionCookie(request, { cookiePrefix: 'shop' })`.

**Auth.js v5** (всё ещё бета, 5.0.0-beta.32), где `src/auth.ts` экспортирует `auth` из `NextAuth({ … })`:

```ts
import { auth } from './auth'

export default auth((request) => guard(request, request.auth !== null))
```

Эта обёртка читает саму сессию, поэтому поддельная cookie тоже уводит на логин. Плата: свои cookie она ставит и на публичных страницах. Новый посетитель получает `authjs.csrf-token` и `authjs.callback-url`, а вошедший — обновлённую `authjs.session-token` с каждым ответом (сессия в JWT). На `/about` рядом с ней стоит `Cache-Control: s-maxage=31536000`: CDN, который кеширует ответ вместе с `Set-Cookie`, раздаст чужую сессию. Проверь это правило до релиза ([подробнее про CDN](./13-locale-persistence.md#cdn-и-кеширование)).

Оба варианта проверены на production-сборке с настоящими пакетами: без сессии 307 на логин с `returnTo`, с сессией 200, cookie `NEXT_LOCALE` на месте. Clerk и Supabase не проверялись.

### Композиция: CSP с nonce

Сначала реши, нужен ли nonce. Он свой у каждого запроса, поэтому статических страниц с ним не бывает. Варианты, проверенные на production-сборке шаблона в Chromium, Firefox и WebKit:

| Вариант | Страницы | 404 и `redirect()` | Итог |
|---|---|---|---|
| CSP без nonce, `script-src 'self' 'unsafe-inline'` | статические | 404 и 307 | Работает. Чужие домены закрыты, инлайн-скрипты — нет |
| nonce, Cache Components **выключены** | по запросу | 404 и 307 | Работает. Рецепт ниже |
| nonce, Cache Components включены | по запросу | **200 вместо 404 и 307** | Работает, но портит SEO |
| `experimental.sri` и `script-src 'self'`, как в документации Next.js | статические | 404 и 307 | **Не работает**: браузер блокирует инлайн-скрипты с RSC payload, гидрации нет |

**Без nonce** заголовок статический и задаётся в `headers()` из `next.config.ts`:

```ts
// next.config.ts — example: CSP without a nonce, pages stay static
const isDev = process.env.NODE_ENV === 'development'
const csp = [
  "default-src 'self'",
  // Next.js inlines the RSC payload as scripts: without a nonce they need
  // 'unsafe-inline'. React uses eval in development only.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

// in headers(): { key: 'Content-Security-Policy', value: csp },
```

**С nonce** заголовок ставит proxy. next-intl собирает свой rewrite/next-ответ из **копии `request.headers`** (`NextResponse.rewrite(url, { request: { headers } })`). Поэтому заголовки для рендера выставляются на `request` до вызова next-intl, а CSP-заголовок ответа — после:

```ts
// src/proxy.ts — example: CSP nonce + next-intl
import type { NextRequest } from 'next/server'
import createMiddleware from 'next-intl/middleware'

import { routing } from './shared/i18n/routing'

// byVisitor, byUrl and handleI18nRouting() stay as they are in the template.

export default function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const isDev = process.env.NODE_ENV === 'development'
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    // Not a nonce: libraries such as sonner inject <style> tags without one,
    // and a nonce in the list makes browsers ignore 'unsafe-inline'.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')

  // next-intl builds its rewrite/next response from a copy of request.headers,
  // so headers set here reach the render: Next.js reads the nonce from the
  // request's CSP header, Server Components read x-nonce via headers().
  request.headers.set('x-nonce', nonce)
  request.headers.set('Content-Security-Policy', csp)

  const response = handleI18nRouting(request)
  response.headers.set('Content-Security-Policy', csp)
  return response
}

export const config = {
  matcher: '/((?!api(?:/|$)|_next|_vercel|(?:.*/)?opengraph-image(?:/|$)|.*\\..*).*)',
}
```

Плюс `connection()` в корневом layout. Он переводит все страницы в рендеринг по запросу, иначе nonce не во что подставить: в пререндеренном HTML его нет, и CSP заблокирует все скрипты.

```tsx
// src/app/[locale]/layout.tsx — example
import { connection } from 'next/server'

export default async function LocaleLayout({ children }: LayoutProps<'/[locale]'>) {
  // A nonce exists only per request: render every page at request time.
  await connection()
  // ...
}
```

**Для такого проекта выключи Cache Components** ([как это сделать](./02-app-router.md#если-проект-не-может-включить-cache-components)). Статической оболочки всё равно не остаётся, а коды ответа с ними врут. Если они всё-таки нужны:

- добавь в layout `export const instant = false`, иначе сборка падает: `connection()` стоит вне `<Suspense>`;
- убери `ensureStatic` из `blog/[slug]/page.tsx`: он требует статической страницы, и сборка падает с «uncached or runtime data on a route that must be fully static»;
- `/ru/foo`, `/uk/blog/nope` и `/unknown.txt` ответят **200** с `noindex`, а редирект с чужого slug — 200, и на свой адрес уводит уже роутер в браузере. В `next dev` коды правильные, поэтому проверяй на production-сборке.

Что ещё показала проверка:

- Nonce из заголовка ответа стоит на всех `<script>` в HTML: и при rewrite (`/`, `/about`, `/ru/o-nas`), и при `next` (`/ru`). `x-nonce` читается через `(await headers()).get('x-nonce')`, например для `<Script nonce>`. Без nonce остаётся только JSON-LD (`type="application/ld+json"`), но CSP его не блокирует: он не исполняется.
- Ошибок CSP в консоли нет, гидрация, `LangSwitcher`, переходы по ссылкам и toast формы работают.
- **`style-src` с nonce ломает `sonner`:** он вставляет `<style>` без nonce. `'unsafe-inline'` рядом с nonce не помогает, браузеры его игнорируют.
- `/unknown.txt` и `/api/foo` идут мимо proxy, поэтому их 404 приходит без CSP.

## Дальше

- [02-app-router.md](./02-app-router.md) — `[locale]` как root layout, `generateStaticParams`, Cache Components.
- [03-translations.md](./03-translations.md) — server и client, `ClientMessages`, fallback, типизация, переводы вне Next.js.
- [08-pathnames.md](./08-pathnames.md) — локализованные URL и остальные опции `routing`.
- [13-locale-persistence.md](./13-locale-persistence.md) — cookie `NEXT_LOCALE` и язык пользователя.
- [14-testing.md](./14-testing.md), [15-production-checklist.md](./15-production-checklist.md) — проверки и чек-лист внедрения.
