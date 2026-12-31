# Обзор шаблона

Шаблон показывает, как локализовать Next.js-приложение на App Router с next-intl так, чтобы это выдержало продакшн: статический рендеринг всех локалей, строгие типы, минимум сообщений на клиенте, корректное SEO и проверки в CI. Этот документ описывает общую схему и объясняет, почему она устроена именно так. Детали каждого шага вынесены в отдельные главы, ссылки на них есть в тексте.

Источник истины — код. Если документ и код расходятся, верь коду, а расхождение поправь. Поведение Next.js и next-intl описано по замерам на Next.js 16.5.3 и next-intl 4.17.5.

## Как проходит запрос

```
GET /ru/o-nas
   │
   ▼
src/proxy.ts ── createMiddleware(routing) из next-intl/middleware
   │  • путь без префикса (/, /about): cookie NEXT_LOCALE → Accept-Language;
   │    не en → 307 на /ru/…, en → rewrite на /en/… (as-needed)
   │  • запрос клиентского роутера без префикса: всегда en, без редиректа
   │  • /en/about → 307 /about;  /ru/about → 307 /ru/o-nas (pathnames)
   │  • /ru/o-nas → внутренний rewrite на /ru/about
   │  • Set-Cookie NEXT_LOCALE: только document-запрос, локаль которого
   │    отличается от cookie (без cookie — от Accept-Language)
   ▼
готовая статическая страница: /en, /ru и /uk пререндерены при сборке
   │  всё, что ниже, выполняется в `next build`, а на запросе — только
   │  для URL, которых в сборке не было, и в Server Actions
   ▼
src/app/[locale]/layout.tsx ── ROOT layout: [locale] — root param
   │  getLocale(), getTranslations(), <ClientMessages namespaces={['error']}>
   ▼
src/shared/i18n/request.ts ── getRequestConfig
   │  locale = явный override ?? await rootParams.locale()
   │  неизвестная локаль → notFound()
   │  messages из load-messages.ts (en подложкой), timeZone, formats, onError
   ▼
├─ Server Components: getTranslations / useTranslations (не-async)
│    сообщения остаются на сервере
└─ Client Components: NextIntlClientProvider
     из layout приходит только namespace `error`,
     островок страницы получает своё через <ClientMessages namespaces={[…]}>
```

Ключевая идея: локаль знают **URL** и **root param**, её не нужно прокидывать через пропсы или `setRequestLocale`. Любой Server Component под root layout, включая `generateMetadata`, получает её из `request.ts`:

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

Выдержка из [src/shared/i18n/request.ts](../src/shared/i18n/request.ts). Подробности: [01-setup.md](./01-setup.md), [02-app-router.md](./02-app-router.md).

## Ключевые решения

### 1. `[locale]/layout.tsx` — корневой layout, `src/app/layout.tsx` нет

`next/root-params` видит только сегменты до root layout включительно. Если оставить pass-through `src/app/layout.tsx`, `[locale]` перестаёт быть root param, и `next typegen` генерирует для `next/root-params` пустую декларацию с комментарием «No root params detected». Поэтому `<html lang dir>` и `<body>` рендерятся в [src/app/[locale]/layout.tsx](../src/app/[locale]/layout.tsx).

Следствия:
- Над корневой 404 и `global-error.tsx` нет layout, поэтому оба файла рендерят свои `<html>`/`<body>`. Подробнее в разделе 8.
- `generateStaticParams` в `[locale]/layout.tsx` обязателен: он перечисляет локали для пререндеринга, и без него сборка с Cache Components падает.

Подробнее: [02-app-router.md](./02-app-router.md).

### 2. Локаль берётся из `next/root-params`, `setRequestLocale` не используется

`next/root-params` появился в Next.js 16.3 и работает без флагов. В next-intl `setRequestLocale` помечен deprecated с 4.13.5, а параметр `requestLocale` в `getRequestConfig` — с 4.13.6. В обоих случаях библиотека рекомендует переходить на root params. В шаблоне ни в одном page или layout нет `setRequestLocale`, но все страницы во всех локалях пререндерятся статически.

Грабли: `requestLocale` — геттер, который читает `headers()`. С Cache Components `await requestLocale` валит сборку, без них даже деструктуризация делает все страницы динамическими.

### 3. Где root params нет, локаль передаётся явно

`next/root-params` доступен в Server Components, включая `generateMetadata` и вложенный `generateStaticParams`. В Server Actions и Route Handlers его нет, а metadata-картинки вроде `opengraph-image` ведут себя как Route Handlers. Там локаль передаётся вызову напрямую: `getTranslations({ locale, namespace })`. Письма и фоновые задачи вообще обходятся без `request.ts`:

| Где | Откуда берётся локаль |
|---|---|
| Server Action ([features/contact/api/actions.ts](../src/features/contact/api/actions.ts)) | Привязывается в Server Component через `submitContact.bind(null, locale)`. В action она проверяется `hasLocale`, потому что bound-аргументы проходят через клиент |
| Route Handler ([`[locale]/blog/rss.xml/route.ts`](../src/app/[locale]/blog/rss.xml/route.ts)) | Из `params` с проверкой `hasLocale` |
| Metadata image route ([`[locale]/opengraph-image.tsx`](../src/app/[locale]/opengraph-image.tsx)) | Из `params` с проверкой `hasLocale` |
| Письмо ([confirmation-email.ts](../src/features/contact/api/confirmation-email.ts)), cron, очередь | Аргумент функции. Переводит `createTranslator`, словарь даёт `loadMessages` ([03-translations.md](./03-translations.md#переводы-вне-nextjs)) |

`.bind` делается именно в Server Component ([contact/page.tsx](../src/app/[locale]/contact/page.tsx)). Если вызвать `.bind` в том же Client Component, где стоит `useActionState`, отправка формы без JS вешает сервер: ответа нет, `next-server` занимает целое ядро CPU и не отвечает на другие запросы. Подробнее: [12-server-actions.md](./12-server-actions.md).

### 4. На клиент уходят только нужные сообщения

`NextIntlClientProvider`, отрендеренный из Server Component, без пропа `messages` по умолчанию отдаёт клиенту **все** сообщения локали. Шаблон делает иначе:

- layout оборачивает дерево в [`<ClientMessages>`](../src/shared/i18n/ClientMessages.tsx) только с namespace `error`, он нужен для `error.tsx`. `ClientMessages` — async Server Component: `NextIntlClientProvider`, которому передаются лишь перечисленные namespace:
  ```tsx
  <ClientMessages namespaces={['error']}>
  ```
- клиентский островок страница оборачивает в собственный `<ClientMessages>`. У формы свой namespace `contactForm`, а серверные строки страницы (`contact`) на клиент не уходят:
  ```tsx
  <ClientMessages namespaces={['contactForm']}>
    {/* Server Actions can't read next/root-params, so the locale is bound
        here, on the server, and the action translates its errors with it. */}
    <ContactForm action={submitContact.bind(null, locale)} />
  </ClientMessages>
  ```
- если строк всего пара, их проще перевести на сервере и передать пропом. Так сделаны `LangSwitcher` (label и нативные названия языков) и `ErrorTrigger`.

Грабли:
- Вложенный провайдер **заменяет** `messages`, а не сливает их с родительскими, поэтому перечисляй все namespace поддерева. `locale`, `timeZone` и `formats` наследуются из `request.ts`.
- `onError` и `getMessageFallback` действуют только на сервере: функции не сериализуются в клиентский провайдер.
- Забытый namespace даёт ошибку `MISSING_MESSAGE` в консоли браузера, и e2e на этом падают.

Подробнее: [03-translations.md](./03-translations.md).

### 5. Типы выводятся из `en.json` и `routing.ts`

- [src/global.d.ts](../src/global.d.ts) расширяет `AppConfig` в next-intl: `Messages` берётся из `en.json`, `Locale` — из `routing.locales`, `Formats` — из `formats` в `formats.ts`. Тип локали импортируется так: `import type { Locale } from 'next-intl'`.
- Опция `experimental.createMessagesDeclaration` в [next.config.ts](../next.config.ts) генерирует `en.d.json.ts`, а `allowArbitraryExtensions` в `tsconfig.json` позволяет TypeScript подхватить эту декларацию для `en.json`. Сгенерированный файл в `.gitignore`. Благодаря ему ICU-аргументы типизированы строго: `t('items', { count: 'x' })` — ошибка компиляции.
- Поэтому `npm run typecheck` = `next typegen && tsc --noEmit --incremental false`. Route types (`LayoutProps`, `PageProps`, `RouteContext`), `next/root-params` и декларация сообщений — сгенерированные файлы.

Подробнее: [03-translations.md](./03-translations.md), [05-formatting.md](./05-formatting.md).

### 6. Маршрутизация: `as-needed`, минимальный `pathnames`, сессионная cookie

Настройки собраны в [src/shared/i18n/routing.ts](../src/shared/i18n/routing.ts).

- `localePrefix: 'as-needed'`. Английский живёт без префикса, остальные языки — с префиксом. Путь без префикса подчиняется определению языка: посетителя с cookie или `Accept-Language` для `ru` proxy уведёт на `/ru/…`. Префетчи и клики клиентского роутера остаются на языке своего URL ([13-locale-persistence.md](./13-locale-persistence.md#где-cookie-влияет-на-язык-а-где-нет)).
- `pathnames` содержит только маршруты, URL которых **различается** по локалям (сейчас это `/about`). Чтобы не перечислять там все остальные ради типов, [`@/shared/ui/Link`](../src/shared/ui/Link.tsx) принимает `href: string`. Строку с query или hash обёртка разбирает в объект, иначе `/about?x=1` потерял бы маппинг. Разбираются только абсолютные внутренние пути: якоря, внешние ссылки и `mailto:`/`tel:` обёртка не трогает. Для `redirect` и `useRouter` то же делает `internalHref(path)`, а готовый путь строкой для серверного кода даёт `localizePath(locale, href)`: оба в [navigation.ts](../src/shared/i18n/navigation.ts).
- `localeCookie` не задан, поэтому `NEXT_LOCALE` — сессионная cookie (дефолт next-intl 4). Proxy ставит её и посетителю, который язык не выбирал, например пришедшему по ссылке на `/ru/…` из англоязычного браузера. Поэтому годовая cookie упирается в вопрос согласия по GDPR/ePrivacy и включается явно: `localeCookie: { maxAge }`. Когда именно cookie ставят proxy и клиентская навигация, разобрано в [13-locale-persistence.md](./13-locale-persistence.md#кто-и-когда-ставит-cookie).
- `alternateLinks: false`. hreflang отдают metadata и sitemap от `SITE_URL`, а `Link`-заголовок proxy строился бы от хоста запроса, который за reverse proxy или на preview другой.
- Отдельного Route Handler для смены языка нет: при префиксной маршрутизации язык задаёт URL. Язык из профиля после логина можно выставить в Server Action через `(await cookies()).set('NEXT_LOCALE', …)` и `redirect({ href, locale })`: рецепт в [13-locale-persistence.md](./13-locale-persistence.md#после-логина-язык-из-профиля), в самом шаблоне логина нет.

Подробнее: [06-navigation.md](./06-navigation.md), [08-pathnames.md](./08-pathnames.md), [13-locale-persistence.md](./13-locale-persistence.md).

### 7. SEO строится от одного origin и одного хелпера

- [src/shared/config/site.ts](../src/shared/config/site.ts) задаёт `SITE_URL` (env → домен Vercel → localhost). От него строятся `metadataBase`, canonical, hreflang, sitemap и robots.
- Каждая страница вызывает `buildPageMetadata({ href, title, description, contentLocale?, noindex? })` из [shared/seo/metadata.ts](../src/shared/seo/metadata.ts). Хелпер собирает в одном месте canonical и hreflang, `og:url`, `og:locale` с `alternateLocale`, `og:site_name`, Twitter-теги и картинку. Без него страница получила бы от Next.js только og:title из шаблонного `<title>` («О шаблоне | Шаблон next-intl»), og:description, Twitter-теги и картинку из file convention, но ни canonical, ни hreflang, ни `og:url`, ни `og:locale`, ни `og:site_name`.
- og:image явно указывает на картинку своей локали (`/<locale>/opengraph-image`). Next.js сливает metadata поверхностно: страница со своим `openGraph` заменяет объект родителя целиком и теряет картинку из file convention, поэтому путь прописан руками. Matcher proxy исключает `opengraph-image`, иначе `as-needed` редиректил бы `/en/opengraph-image`. Шрифт Geist 600 для картинки грузится из Google Fonts на этапе сборки (только нужные глифы через `text=`). Встроенный шрифт `next/og` — Geist Regular: кириллица в нём есть, но жирного начертания нет, и `fontWeight: 600` без своего шрифта рисуется обычным. Арабского, иврита и CJK во встроенном шрифте нет, для таких локалей свой шрифт нужен в любом случае. Загрузчик шрифта помечен `'use cache'`, иначе картинка рендерилась бы на каждый запрос.
- [sitemap.ts](../src/app/sitemap.ts) содержит по `<url>` на каждую пару «страница × локаль, в которой она есть» с полным набором hreflang и `x-default`. Demo-страницы в sitemap не попадают и помечены `noindex`.
- У поста блога свой slug в каждом языке, и переведён он может быть не на все языки. Поэтому `href` принимает и карту `{ en: '/blog/hello-world', ru: '/blog/…' }`, а `contentLocale` у непереведённого поста направляет canonical на оригинал. Подробнее: [11-dynamic-routes.md](./11-dynamic-routes.md).

Подробнее: [07-metadata-seo.md](./07-metadata-seo.md).

### 8. Ошибки и 404 на трёх уровнях

| Файл | Когда срабатывает |
|---|---|
| [`[locale]/not-found.tsx`](../src/app/[locale]/not-found.tsx) | `notFound()` внутри локали: из страницы поста для неизвестного slug или из [`[locale]/[...rest]/page.tsx`](../src/app/[locale]/[...rest]/page.tsx) для любого неизвестного пути. Это Server Component с `useTranslations`: в не-async Server Components хук работает, и namespace `notFound` на клиент не уходит |
| [`src/app/not-found.tsx`](../src/app/not-found.tsx) | `notFound()` из `request.ts` для невалидной локали. Сюда попадают только пути, которые proxy пропускает (`/unknown.txt`, `/api/foo`). Свои `<html lang="en">`/`<body>` |
| [`[locale]/error.tsx`](../src/app/[locale]/error.tsx) / [`global-error.tsx`](../src/app/global-error.tsx) | Ошибки рендера: страниц и самого root layout. Над `global-error.tsx` провайдера нет, поэтому тексты на всех языках лежат в нём самом, а язык он берёт из URL. Проп `retry` стабилен с Next.js 16.3. Типы — `Pick<ErrorInfo, 'error' \| 'retry'>` из `next/error` |

404 приходит с кодом 404 и `noindex`, но в HTML только пустая оболочка `<html id="__next_error__">`: саму страницу браузер строит из RSC payload. Это поведение Next.js, а не шаблона.

Код 404 на неизвестный slug честный с первого запроса благодаря `ensureStatic = 'navigation'` на странице поста. Без него Next.js с Cache Components сначала ответил бы 200 ([02-app-router.md](./02-app-router.md#404-ensurestatic-и-instant)).

Какой URL какую 404 получает: [09-error-pages.md](./09-error-pages.md#какой-url-куда-попадает).

### 9. Словари и форматы отдельно от `request.ts`

`loadMessages` в [load-messages.ts](../src/shared/i18n/load-messages.ts) кладёт `en.json` подложкой под активную локаль. Слияние глубокое, поэтому ключ, которого нет в `ru.json` или у которого там пустая строка, покажется по-английски, а не путём `namespace.key`. Сам next-intl между локалями не подставляет. Загрузчик вынесен из `request.ts`, потому что тот работает только внутри Next.js, а словарь нужен и письмам, и cron, и unit-тестам. По той же причине `formats` и `TIME_ZONE` лежат в [formats.ts](../src/shared/i18n/formats.ts).

Подробнее: [03-translations.md](./03-translations.md#fallback-на-defaultlocale).

### 10. Cache Components включены

`cacheComponents` и `partialPrefetching` — дефолты `create-next-app` 16.5. Локаль — root param, она известна при пререндере, поэтому страницы остаются статическими без `'use cache'`. Что из этого следует:

- в `request.ts` нет `now`: чтение текущего времени при пререндере валит сборку. Относительное время считается от явной даты или в клиентском островке под `<Suspense>` ([05-formatting.md](./05-formatting.md#относительное-время-и-now));
- `dynamicParams = false` не поддерживается, неизвестные локали и slug отсекает `notFound()`;
- `LangSwitcher` и `NavLink` читают URL, поэтому стоят под `<Suspense>`;
- `experimental.optimisticRouting: false` защищает от бага роутера с `localePrefix: 'as-needed'`: без флага после смены языка префетчи отвечают 404 ([06-navigation.md](./06-navigation.md#зачем-optimisticrouting-false)).

Полный список и что делать проекту без Cache Components: [02-app-router.md](./02-app-router.md#cache-components).

## Что сознательно не включено

| Что | Почему | Как включить |
|---|---|---|
| Content-Security-Policy | Зависит от скриптов проекта. С nonce страницы перестают быть статическими, а вместе с Cache Components 404 и редиректы отвечают 200 | Два проверенных рецепта: [01-setup.md](./01-setup.md#композиция-csp-с-nonce) |
| Прекомпиляция сообщений (`experimental.messages.precompile`) | Экспериментальная опция. Экономит 8,7 КБ gzip клиентского JS, но несовместима с `t.raw`, а сообщения из CMS нужно компилировать самому. Официальный example её не включает | Опция плагина в [next.config.ts](../next.config.ts), см. [03-translations.md](./03-translations.md#опционально-прекомпиляция-сообщений) |
| Годовая cookie `NEXT_LOCALE` | Proxy ставит cookie и тем, кто язык не выбирал, поэтому долгоживущая cookie упирается в вопрос согласия (GDPR/ePrivacy) | `localeCookie: { maxAge }` в `routing.ts`, см. [13-locale-persistence.md](./13-locale-persistence.md) |
| Предложение языка вместо редиректа | Google не советует автоматически уводить посетителя на другую языковую версию. Шаблон редиректит, но только с URL без префикса: зато первый экран сразу на языке браузера | Рецепт с баннером — в [13-locale-persistence.md](./13-locale-persistence.md#предложить-язык-вместо-редиректа) |
| Линтер сообщений `@eloqnt/cli` | Есть в официальном example-app-router. Находит неиспользуемые ключи, но пропускает неполные plural-формы, которые ловит `npm run check:translations` | Конфиг — в [14-testing.md](./14-testing.md#eloqnt-lint--официальная-опция) |
| `useExtracted` | Экспериментальная модель, в которой словари пишет плагин. Поверх готовых словарей стирает переводы | [03-translations.md](./03-translations.md#useextracted-стирает-словари) |

## Карта файлов

Шаблон организован по [Feature-Sliced Design](./FSD_GUIDE.md). Импорт из чужого слайса разрешён только через его `index.ts`, это правило проверяет ESLint (`no-restricted-imports`). Клиентские островки одной страницы лежат рядом с ней в `_components/`.

### i18n-ядро и общие модули (`src/shared/`, корень `src/`)

| Путь | Роль |
|---|---|
| [`src/proxy.ts`](../src/proxy.ts) | Proxy (бывший `middleware.ts`, Next.js 16): `createMiddleware(routing)` и matcher |
| [`src/global.d.ts`](../src/global.d.ts) | `AppConfig` для next-intl: `Messages`, `Locale`, `Formats` |
| [`src/shared/i18n/routing.ts`](../src/shared/i18n/routing.ts) | Локали, `localePrefix`, `localeDetection`, `pathnames`, `alternateLinks` |
| [`src/shared/i18n/request.ts`](../src/shared/i18n/request.ts) | `getRequestConfig`: локаль из root params, словарь, `onError`, `getMessageFallback` |
| [`src/shared/i18n/formats.ts`](../src/shared/i18n/formats.ts) | `formats` и `TIME_ZONE`: общие для страниц и писем |
| [`src/shared/i18n/load-messages.ts`](../src/shared/i18n/load-messages.ts) | `loadMessages`: словарь локали с фолбэком на `en` по отдельным ключам. Работает и вне Next.js |
| [`src/shared/i18n/navigation.ts`](../src/shared/i18n/navigation.ts) | `Link`, `redirect`, `permanentRedirect`, `useRouter`, `usePathname`, `getPathname` из `createNavigation`, `internalHref` и `localizePath` |
| [`src/shared/i18n/ClientMessages.tsx`](../src/shared/i18n/ClientMessages.tsx) | `<ClientMessages>` и `pickNamespaces`: какие namespace уходят на клиент |
| [`src/shared/i18n/messages/`](../src/shared/i18n/messages/en.json) | `en.json` (источник истины), `ru.json`, `uk.json`. `en.d.json.ts` генерируется |
| [`src/shared/ui/Link.tsx`](../src/shared/ui/Link.tsx) | `Link` с `href: string` и разбором query/hash |
| [`src/shared/lib/href.ts`](../src/shared/lib/href.ts) | `splitHref` и `toLinkHref`: внутренний путь с query/hash → объект для next-intl |
| [`src/shared/config/site.ts`](../src/shared/config/site.ts) | `SITE_URL`, `absoluteUrl()` |
| [`src/shared/config/locales.ts`](../src/shared/config/locales.ts) | `LOCALE_NATIVE_NAMES` через `Intl.DisplayNames`, `TEXT_DIRECTION` для `<html dir>` |
| [`src/shared/seo/`](../src/shared/seo/metadata.ts) | `buildPageMetadata`, `buildLanguageUrls`/`buildAlternates`, пути OG-картинки и RSS, `OG_LOCALE` |

### Слайсы

| Путь | Роль |
|---|---|
| [`src/entities/post/`](../src/entities/post/index.ts) | Посты блога: свой slug у каждого языка, перевод не на все языки (`getPosts`, `findPost`, `getSlugs`, `getPostHrefs`) |
| [`src/features/contact/`](../src/features/contact/index.ts) | Server Action `submitContact`, zod-схема с переведёнными ошибками, письмо на языке получателя, `ContactForm` |
| [`src/features/locale-switch/`](../src/features/locale-switch/index.ts) | `LangSwitcher`: кнопка и меню ссылок на языки (Client Component, тексты приходят пропами) |
| [`src/widgets/site-header/`](../src/widgets/site-header/index.ts) | `SiteHeader` (Server Component): навигация и переключатель. `NavLink` отмечает открытую страницу (`aria-current`) |

### Маршруты (`src/app/`)

| Путь | Роль |
|---|---|
| [`[locale]/layout.tsx`](../src/app/[locale]/layout.tsx) | Root layout: `<html lang dir>`, `generateStaticParams`, `metadataBase`, шаблон title, провайдер с namespace `error`, `Toaster` |
| [`[locale]/page.tsx`](../src/app/[locale]/page.tsx), [`about/`](../src/app/[locale]/about/page.tsx), [`blog/`](../src/app/[locale]/blog/page.tsx), [`blog/[slug]/`](../src/app/[locale]/blog/[slug]/page.tsx), [`contact/`](../src/app/[locale]/contact/page.tsx) | Страницы: `getTranslations` без явной локали, `buildPageMetadata`. На `/about` есть JSON-LD |
| [`[locale]/blog/rss.xml/route.ts`](../src/app/[locale]/blog/rss.xml/route.ts) | RSS-лента для каждой локали, образец локализованного Route Handler |
| [`[locale]/demo/`](../src/app/[locale]/demo/plurals/page.tsx) | `plurals`, `formats`, `errors`: демо ICU, форматирования и error boundary (`noindex`) |
| [`[locale]/opengraph-image.tsx`](../src/app/[locale]/opengraph-image.tsx) | Локализованная OG-картинка: по одной на локаль, пререндер на сборке |
| [`[locale]/[...rest]/page.tsx`](../src/app/[locale]/[...rest]/page.tsx) | Превращает неизвестный путь внутри локали в `notFound()` |
| [`[locale]/not-found.tsx`](../src/app/[locale]/not-found.tsx), [`[locale]/error.tsx`](../src/app/[locale]/error.tsx) | Локализованные 404 и error boundary |
| [`not-found.tsx`](../src/app/not-found.tsx) | Корневая 404 для запросов без локали, свои `<html>`/`<body>` |
| [`global-error.tsx`](../src/app/global-error.tsx) | Ошибка самого root layout, свои `<html>`/`<body>` и тексты на всех языках |
| [`sitemap.ts`](../src/app/sitemap.ts), [`robots.ts`](../src/app/robots.ts) | sitemap с hreflang, robots от `SITE_URL` |

### Конфигурация и проверки

| Путь | Роль |
|---|---|
| [`next.config.ts`](../next.config.ts) | Плагин next-intl (`requestConfig`, `createMessagesDeclaration`), Cache Components, Tailwind для Turbopack, `optimisticRouting: false`, базовые security-заголовки |
| [`scripts/check-translations.ts`](../scripts/check-translations.ts) | Ключи и типы значений, ICU-синтаксис, имена форматов, аргументы и их вид (текст/число/дата), склонение по числу, ключи `select`, теги, пустые строки, plural-категории CLDR, повторы ключей и точки в них |
| [`tests/unit/`](../tests/unit/proxy-matcher.test.ts) | `node:test` без сборки: matcher proxy, `splitHref` и `localizePath`, fallback переводов, письмо, схема и рендер формы, сам `check:translations` |
| [`tests/e2e/`](../tests/e2e/fixtures.ts), [`playwright.config.ts`](../playwright.config.ts) | E2e против production-сборки в Chromium, Firefox и WebKit, тест падает на любой console error |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | CI: translations → lint → typecheck → build → `npm test` (unit, затем e2e) |
| [`.github/dependabot.yml`](../.github/dependabot.yml) | Еженедельные pull request с новыми версиями npm-пакетов и GitHub Actions |
| [`AGENTS.md`](../AGENTS.md) | Короткие правила для AI-агентов. Два блока в нём ведёт сам `next dev` |

## Куда дальше

- Начинаешь свой продукт из копии шаблона: [PORTABILITY.md, «Свой продукт из шаблона»](./PORTABILITY.md#свой-продукт-из-шаблона).
- Подключаешь локализацию к готовому проекту: начни с [PORTABILITY.md](./PORTABILITY.md), потом пройди [15-production-checklist.md](./15-production-checklist.md).
- Разбираешься, как устроено: читай главы по порядку, от [01-setup.md](./01-setup.md) до [13-locale-persistence.md](./13-locale-persistence.md).
- Проверки и CI описаны в [14-testing.md](./14-testing.md), частые вопросы собраны в [10-faq.md](./10-faq.md).

Все документы по порядку (с описаниями — в [README](../README.md#документация)):

1. [00-overview.md](./00-overview.md) — этот обзор
2. [01-setup.md](./01-setup.md) — установка и конфигурация
3. [02-app-router.md](./02-app-router.md) — `[locale]` как root layout, `next/root-params`, Cache Components
4. [03-translations.md](./03-translations.md) — переводы на сервере, клиенте и вне Next.js, типизация
5. [04-icu-messages.md](./04-icu-messages.md) — ICU-сообщения
6. [05-formatting.md](./05-formatting.md) — форматирование, `now`, `timeZone`
7. [06-navigation.md](./06-navigation.md) — навигация и `LangSwitcher`
8. [07-metadata-seo.md](./07-metadata-seo.md) — metadata и SEO
9. [08-pathnames.md](./08-pathnames.md) — локализованные URL и опции routing
10. [09-error-pages.md](./09-error-pages.md) — страницы ошибок и 404
11. [10-faq.md](./10-faq.md) — FAQ и грабли
12. [11-dynamic-routes.md](./11-dynamic-routes.md) — динамические роуты
13. [12-server-actions.md](./12-server-actions.md) — Server Actions
14. [13-locale-persistence.md](./13-locale-persistence.md) — cookie `NEXT_LOCALE`, CDN
15. [14-testing.md](./14-testing.md) — тестирование и CI
16. [15-production-checklist.md](./15-production-checklist.md) — чек-лист для продакшна
17. [FSD_GUIDE.md](./FSD_GUIDE.md) — Feature-Sliced Design
18. [PORTABILITY.md](./PORTABILITY.md) — перенос в существующий проект
