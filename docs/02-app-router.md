# App Router: `[locale]` как корневой layout

Все публичные маршруты лежат под `src/app/[locale]/`, и `[locale]/layout.tsx` — **корневой** layout приложения. Локаль задаёт URL, а серверный код получает её из `next/root-params` через [src/shared/i18n/request.ts](../src/shared/i18n/request.ts). Поэтому не нужны ни `setRequestLocale`, ни прокидывание `params`, и все страницы во всех локалях пререндерятся статически. Включены Cache Components — что из этого следует для локализации, описано [ниже](#cache-components).

Нижняя граница — Next.js 16.4: `next/root-params` появился в 16.3, а `ensureStatic`, на котором держится честный код 404, — в 16.4. Замеры в этой главе сделаны на Next.js 16.5.3 и next-intl 4.17.5.

## Структура `src/app`

```
src/app/
├── [locale]/
│   ├── layout.tsx            ← ROOT layout: <html lang dir>, <body>, провайдер, generateStaticParams
│   ├── page.tsx, about/, blog/, blog/[slug]/, contact/, demo/…
│   ├── blog/rss.xml/route.ts ← RSS своей локали (Route Handler)
│   ├── not-found.tsx         ← локализованная 404 внутри root layout
│   ├── [...rest]/page.tsx    ← notFound() для неизвестных путей внутри локали (/ru/foo)
│   ├── error.tsx
│   └── opengraph-image.tsx   ← OG-картинка своей локали
├── not-found.tsx             ← 404 без локали (/unknown.txt, /api/foo): свои <html>/<body>
├── global-error.tsx          ← ошибки самого root layout: свои <html>/<body>
├── robots.ts, sitemap.ts, favicon.ico
└── (layout.tsx НЕТ — и это намеренно)
```

## Почему нет `src/app/layout.tsx`

Root params в Next.js — это динамические сегменты, которые стоят **до** root layout. Root layout — это любой layout, над которым нет другого layout. Если оставить в `src/app/` pass-through layout (`return children`), корневым станет он, а `[locale]` превратится в обычный сегмент. Тогда `next typegen` пишет в `.next/types/root-params.d.ts` строку `// No root params detected.`, и импортировать `locale` из `next/root-params` нельзя: `next build` падает с «Export locale doesn't exist in target module». `tsc` эту ошибку не ловит, потому что без сгенерированных типов модуль объявлен «голым» (см. раздел про типы ниже). Без pass-through layout там появляется:

```ts
declare module 'next/root-params' {
  export function locale(): Promise<string>
}
```

Документация Next.js прямо описывает этот вариант: «The root layout can be under a **dynamic segment**, for example when implementing internationalization with `app/[lang]/layout.js`» ([layout.md](https://nextjs.org/docs/app/api-reference/file-conventions/layout#root-layout)). Root layout обязателен, но лежать именно в `app/layout.tsx` он не обязан.

Что из этого следует:

- `<html>` и `<body>` рендерит [src/app/[locale]/layout.tsx](../src/app/[locale]/layout.tsx). Над ним ничего нет.
- Файлы вне `[locale]` остаются без layout, поэтому [src/app/not-found.tsx](../src/app/not-found.tsx) и [src/app/global-error.tsx](../src/app/global-error.tsx) рендерят собственные `<html>`/`<body>`. Все уровни 404 и ошибок разобраны в [09-error-pages.md](./09-error-pages.md).
- Смена языка остаётся клиентской навигацией. Next.js делает полную перезагрузку при переходе между *разными* root layouts, но здесь root layout один, меняется только значение его параметра. Проверено в Chromium, Firefox и WebKit: при переключении с `/ru/o-nas` на английский (`/about`) новых document-запросов нет, состояние `window` сохраняется.

### Если нужен раздел без локали

В шаблоне такого нет. Если понадобится, например, `/admin` без префикса, вынеси его в route group со своим root layout под статическим сегментом: `app/(admin)/admin/layout.tsx`. Класть layout прямо в группу (`app/(admin)/layout.tsx`) нельзя: `next typegen` приравнивает его к `/` и пишет «No root params detected», `next/root-params` остаётся без типов, и `next build` падает на проверке типов `request.ts`. Учти три вещи:

- root layouts станет два. Тип `locale()` тогда — `Promise<string | undefined>`, а переход между разделами, по документации Next.js, вызывает полную перезагрузку страницы;
- `request.ts` вызывает `notFound()` для любого значения, не прошедшего `hasLocale`, в том числе для `undefined`. Если в разделе без локали нужны API next-intl, добавь фолбэк (такой паттерн показан в [блоге next-intl](https://next-intl.dev/blog/nextjs-root-params#multiple-root-layouts)):

  ```ts
  // example: src/shared/i18n/request.ts with a second root layout
  const param = await rootParams.locale()
  if (param !== undefined && !hasLocale(routing.locales, param)) notFound()
  locale = param ?? routing.defaultLocale
  ```

- исключи путь раздела из matcher в [src/proxy.ts](../src/proxy.ts): `api(?:/|$)` → `(?:api|admin)(?:/|$)`. Иначе proxy обработает `/admin` как путь локали (rewrite на `/en/admin` или редирект на `/ru/admin`), и запрос попадёт в `[locale]/[...rest]`, то есть в 404.

Проверено: `/admin` собирается как `○`, отвечает 200, и `getTranslations('site')` на ней переводит на `defaultLocale`. `/admin/foo` получает корневую английскую 404.

## `[locale]/layout.tsx`: что в нём важно

Целиком файл не дублирую, он короткий: [src/app/[locale]/layout.tsx](../src/app/[locale]/layout.tsx). Ключевые решения:

- **Локаль берётся из next-intl, а не из `params`**: `LocaleLayout({ children }: LayoutProps<'/[locale]'>)` и `const locale = await getLocale()`. `getLocale()` возвращает union `Locale` (`'en' | 'ru' | 'uk'`, выведен в [src/global.d.ts](../src/global.d.ts)), поэтому ни каст, ни `hasLocale` в layout не нужны: неизвестное значение уже отсеял `request.ts`.
- **`<html lang={locale} dir={TEXT_DIRECTION[locale]} className={geist.variable}>`**. Направление текста задаёт `TEXT_DIRECTION` в [src/shared/config/locales.ts](../src/shared/config/locales.ts). Это `Record<Locale, 'ltr' | 'rtl'>`, поэтому новая локаль в `routing.ts` без записи там — ошибка типов. Подмножества шрифта (`subsets: ['latin', 'cyrillic']`) расширяй вместе с новыми языками. Что делать с письменностями, которых нет в Geist, — в [10-faq.md](./10-faq.md#как-добавить-новую-локаль).
- **`generateStaticParams`** перечисляет локали для пререндеринга (см. [ниже](#generatestaticparams)).
- **`generateMetadata`** задаёт `metadataBase: SITE_URL` и шаблон заголовка `%s | <site.name>` из namespace `site`. Остальную metadata каждая страница собирает через `buildPageMetadata`, подробнее в [07-metadata-seo.md](./07-metadata-seo.md).
- **На клиент уходит только namespace `error`**, он нужен для `error.tsx`:

  ```tsx
  {/* Client Components of the whole tree get ONLY `error` (for
      [locale]/error.tsx). Page islands get their namespaces from a
      <ClientMessages> on their page (see contact/page.tsx). */}
  <ClientMessages namespaces={['error']}>
  ```

  [`<ClientMessages>`](../src/shared/i18n/ClientMessages.tsx) — это `NextIntlClientProvider` с `messages`, урезанными до перечисленных namespace. Без пропа `messages` провайдер, отрендеренный из Server Component, отдал бы клиенту весь словарь локали. Островки страниц получают свои namespace через собственный `<ClientMessages>`. Вложенный провайдер заменяет `messages` родителя, а не дополняет их. Подробнее в [03-translations.md](./03-translations.md).
- **`<Toaster … containerAriaLabel={t('notifications')} />`**. Без этого пропа sonner называет landmark по-английски («Notifications alt+T») на всех языках. Направление текста sonner берёт из `<html dir>`, а угол экрана — нет, поэтому `position` для RTL зеркалится руками.

## Как локаль доходит до Server Components

Любой серверный API next-intl (`getTranslations`, `getLocale`, `getFormatter`, `getMessages`, `useTranslations` в не-async Server Component) вызывает `getRequestConfig` из [src/shared/i18n/request.ts](../src/shared/i18n/request.ts). Тот читает локаль через `rootParams.locale()`, а если вызывающий передал `locale` явно, берёт её. Код и разбор — в [01-setup.md](./01-setup.md#откуда-берётся-локаль). Для маршрутов важны два следствия:

- **Статический рендеринг работает сам.** Root params доступны во время пререндеринга, поэтому `next build` помечает страницы каждой локали как `○` (static), хотя `setRequestLocale` нигде не вызывается.
- **Неизвестное значение → `notFound()`.** Пути, которые обрабатывает proxy, всегда получают известную локаль. `/xx/about` для proxy — путь без префикса (`xx` не локаль), поэтому он получает локаль посетителя (rewrite в `en` или редирект на `/ru/xx/about`) и локализованную 404 с шапкой через `[...rest]`. А вот пути, которые matcher proxy пропускает, доходят до `[locale]` как есть: у `/unknown.txt` локаль — `unknown.txt`, у `/api/foo` — `api`. Их отсекает `request.ts`, и ответом становится корневая [src/app/not-found.tsx](../src/app/not-found.tsx).

### `setRequestLocale` и `requestLocale` больше не нужны

Раньше next-intl требовал вызывать `setRequestLocale(locale)` в каждом page и layout под `[locale]`, иначе страница становилась динамической. Это был временный обходной путь, пока в Next.js не появился способ читать параметры глубоко в дереве. `next/root-params` закрыл эту потребность, и next-intl пометил старые API как deprecated:

- `setRequestLocale` — deprecated с next-intl 4.13.5;
- параметр `requestLocale` в `getRequestConfig` — deprecated с 4.13.6.

Оба по-прежнему работают ради обратной совместимости, но в шаблоне их нет.

**Грабли: `requestLocale` читает `headers()`.** Это геттер, и работает он уже при деструктуризации `async ({ locale, requestLocale }) => …`. Чем это кончается, зависит от режима:

- с Cache Components `await requestLocale` валит сборку: «Next.js encountered uncached or runtime data during prerendering». Одна деструктуризация без `await` на сборку не влияет;
- без Cache Components хватает деструктуризации: все страницы молча становятся динамическими (`ƒ`).

## Где root params нет: локаль передаётся явно

`next/root-params` работает только в Server Components. В остальных местах локаль передаётся вызову напрямую, а `request.ts` использует её как override.

| Где | Откуда берётся локаль | В шаблоне |
|---|---|---|
| Server Action | Привязывается в Server Component через `.bind(null, locale)`, в action проверяется `hasLocale` | [contact/page.tsx](../src/app/[locale]/contact/page.tsx), [features/contact/api/actions.ts](../src/features/contact/api/actions.ts) |
| Route Handler | Из `params`, URL или тела запроса, с проверкой `hasLocale`. Поддержку root params в Route Handlers Next.js планирует в будущих версиях | [blog/rss.xml/route.ts](../src/app/[locale]/blog/rss.xml/route.ts) |
| Metadata image routes (`opengraph-image`) | Из `params`, неизвестная локаль → `notFound()`. Эти маршруты ведут себя как Route Handlers | [`[locale]/opengraph-image.tsx`](../src/app/[locale]/opengraph-image.tsx) |
| `generateStaticParams` корневого layout | Нигде: эта функция сама перечисляет значения `[locale]` | [`[locale]/layout.tsx`](../src/app/[locale]/layout.tsx) |
| Client Component | `useLocale()` из ближайшего `NextIntlClientProvider`. Сам `next/root-params` в клиентском коде не импортируется: это ошибка сборки. В `global-error.tsx` провайдера нет, там `useParams()` и `hasLocale` | [LangSwitcher](../src/features/locale-switch/ui/LangSwitcher.tsx), [global-error.tsx](../src/app/global-error.tsx) |
| Письмо, cron, воркер очереди | Из профиля получателя. `request.ts` вне Next.js не работает, вместо него `createTranslator` и `loadMessages` ([03-translations.md](./03-translations.md#переводы-вне-nextjs)) | [confirmation-email.ts](../src/features/contact/api/confirmation-email.ts) |

Забытую локаль в пререндеренном Route Handler и в `opengraph-image` ловит сборка: `` used `import('next/root-params').locale()` inside a Route Handler ``. В Server Action ошибка всплывёт только при отправке формы, ответом 500.

Пример из Server Action. Page привязывает локаль:

```tsx
<ContactForm action={submitContact.bind(null, locale)} />
```

Action проверяет её и переводит с явной локалью:

```ts
const locale = hasLocale(routing.locales, requestedLocale)
  ? requestedLocale
  : routing.defaultLocale
const t = await getTranslations({ locale, namespace: 'contact.errors' })
```

Проверка обязательна: bound-аргументы проходят через клиент, и их можно подменить. `.bind` делается именно в Server Component: рядом с `useActionState` он вешает сервер при отправке формы без JS ([12-server-actions.md](./12-server-actions.md#почему-bind-в-server-component-а-не-в-форме)).

Ещё один случай для явного override, по документации next-intl: если UI одновременно показывает сообщения **нескольких** локалей.

**Вложенный `generateStaticParams`** (например, в `blog/[slug]`) к ограничениям не относится: `getLocale()` и `getTranslations('blog')` работают в нём без явной локали, Next.js вызывает функцию отдельно для каждого значения `[locale]`. Так `blog/[slug]` получает slug своего языка ([11-dynamic-routes.md](./11-dynamic-routes.md#generatestaticparams-каждой-локали--свои-slug)).

## Типы: `LayoutProps`, `PageProps` и `next typegen`

Глобальные типы `LayoutProps`, `PageProps` и `RouteContext` и объявление модуля `next/root-params` Next.js генерирует в `.next/types/` при `next dev`, `next build` или `next typegen`. Импортировать хелперы не нужно.

- **На свежем клоне их ещё нет.** До генерации `tsc` падает с `Cannot find name 'LayoutProps'`, а `next/root-params` объявлен «голым» модулем (`declare module 'next/root-params'`), то есть имеет тип `any`. Поэтому в [package.json](../package.json) `"typecheck": "next typegen && tsc --noEmit --incremental false"`. Та же генерация создаёт `en.d.json.ts` со строгими типами ICU-аргументов (см. [03-translations.md](./03-translations.md)).
- **Layout типизируй через `LayoutProps<'/[locale]'>`.** В нём `params` — это `Promise<{ locale: string }>`. Next.js проверяет default export layout строго: рукописный `Promise<{ locale: Locale }>` даёт ошибку TS2344. Сужение до `Locale` делается в runtime, и в шаблоне его уже сделал `request.ts`: `getLocale()` возвращает `Locale`.
- **Страницам `params` обычно не нужны.** Локаль даёт `getLocale()`. Если нужен свой параметр, используй `PageProps`:

  ```tsx
  type Props = PageProps<'/[locale]/blog/[slug]'>
  ```

  Это строка из [blog/[slug]/page.tsx](../src/app/[locale]/blog/[slug]/page.tsx). Для страниц сгенерированная проверка слабая (`{ params: … } & any`), и неправильный рукописный тип она не поймает. Поэтому лучше хелпер, а не ручной тип.
- **Route Handler** получает `params` через `RouteContext<'/[locale]/blog/rss.xml'>`.
- **Тип локали** — `import type { Locale } from 'next-intl'`. Он выведен из `routing.locales` в [src/global.d.ts](../src/global.d.ts). Собственного `Locale` в `routing.ts` нет.
- `rootParams.locale()` возвращает `Promise<string>`. `hasLocale(routing.locales, param)` сужает значение до `Locale`.

## `generateStaticParams`

```tsx
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}
```

С Cache Components функция обязательна: каждый root param должен получить хотя бы одно значение. Без неё сборка падает: «A required root parameter (locale) was not provided in generateStaticParams for /[locale]/blog, please provide at least one value». С ней каждая страница пререндерится в каждой локали:

```
├   /[locale]/about
│ ├ ◐ /[locale]/about
│ ├ ○ /en/about
│ ├ ○ /ru/about
│ └ ○ /uk/about
```

`○` — готовая статическая страница. `◐ /[locale]/about` — запасная оболочка для локали вне списка: такой запрос доходит до `notFound()` в `request.ts`.

Что ещё нужно знать:

- **Вложенные сегменты возвращают только свои параметры.** `blog/[slug]` возвращает `{ slug }`, локали приходят из layout. Next.js вызывает дочерний `generateStaticParams` один раз для каждого набора параметров родителя. Какие slug отдавать, если у каждого языка они свои, — в [11-dynamic-routes.md](./11-dynamic-routes.md#generatestaticparams-каждой-локали--свои-slug).
- **Пустой список валит сборку**, даже если постов нет только в одной локали: «all `generateStaticParams` functions must return at least one result». Чем его заменить — в [11-dynamic-routes.md](./11-dynamic-routes.md#пустой-список-останавливает-сборку).
- **Route Handler и `opengraph-image` стоят вне layout**, поэтому `generateStaticParams` у них собственный. С ним RSS и OG-картинки пререндерятся (`●`).
- **В манифесте пререндера пути внутренние**: `/ru/about`, а не `/ru/o-nas`. Локализованный URL proxy переписывает во внутренний (см. [08-pathnames.md](./08-pathnames.md)).
- **Список не закрыт.** Значение вне него рендерится по запросу. Неизвестная локаль упирается в `notFound()` в `request.ts`, неизвестный slug — в `notFound()` страницы, а slug другого языка страница редиректит на свой. Экспорт `dynamicParams = false`, который закрывал бы список, с Cache Components не поддерживается.
- `[locale]/[...rest]` в выводе сборки помечен `◐`. Это нормально: он только вызывает `notFound()`.

## Cache Components

В [next.config.ts](../next.config.ts) включены оба флага, которые ставит `create-next-app` 16.5:

```ts
  cacheComponents: true,
  partialPrefetching: true,
```

По документации Next.js, в следующей мажорной версии обе возможности будут включены везде, а флаги удалят. `partialPrefetching` задавай явно: без него Next.js пишет предупреждение.

Модель такая: всё, что не зависит от запроса, пререндерится. Данные запроса (`cookies()`, `headers()`, `searchParams`) и некешированные данные читаются под `<Suspense>` и приходят стримом. Локаль — root param, она известна при пререндере, поэтому обычные локализованные страницы статические сами по себе, `'use cache'` им не нужен.

### Что это значит для локализованного кода

| Что | Как в шаблоне | Что будет иначе |
|---|---|---|
| Текущее время | В `request.ts` нет `now` | `now: new Date()` валит сборку: «encountered the unstable value `new Date()` while prerendering». Относительное время — в [05-formatting.md](./05-formatting.md#относительное-время-и-now) |
| `useNow()` в островке | `use(browser())` первой строкой, снаружи `<Suspense>` ([demo/formats](../src/app/[locale]/demo/formats/page.tsx)) | Без `<Suspense>` сборка падает: «client rendering was requested outside a Suspense boundary». Без `use(browser())` на странице с данными запроса ломается гидрация |
| Неизвестная локаль | `notFound()` в `request.ts` и в Route Handlers | `dynamicParams = false` валит сборку: «Route segment config "dynamicParams" is not compatible with `nextConfig.cacheComponents`». То же с `dynamic`, `revalidate` и `runtime` |
| Компонент, который читает URL: `usePathname`, `useParams`, `useSelectedLayoutSegment(s)` | `LangSwitcher` и `NavLink` в `<Suspense>` в [SiteHeader](../src/widgets/site-header/ui/SiteHeader.tsx) | Динамический маршрут без `generateStaticParams` не соберётся: «encountered URL data `usePathname()` in a Client Component outside of `<Suspense>`». На пререндеренных страницах такой компонент остаётся в HTML и под `<Suspense>` |
| Шрифт OG-картинки | `'use cache'` в `loadGoogleFont` | `opengraph-image` перестаёт пререндериться (`ƒ`), и шрифт запрашивается у Google Fonts на каждый запрос картинки |
| Кешированная функция с переводами | `getLocale()`, `getTranslations()` и `getFormatter()` внутри `'use cache'` работают | Локаль сама попадает в ключ кеша, передавать её аргументом не нужно. В `unstable_cache` она в ключ не попадает — см. [ниже](#unstable_cache-путает-языки) |

Странице, которой нужны данные запроса, хватает границы `<Suspense>` вокруг компонента, который их читает. Заголовок и шапка тогда приходят сразу, на нужном языке:

```tsx
// example: src/app/[locale]/dyn/[id]/page.tsx, no generateStaticParams
export default async function Page({ params }: PageProps<'/[locale]/dyn/[id]'>) {
  const t = await getTranslations('site')
  return (
    <section>
      <h1>{t('name')}</h1>
      <Suspense fallback={<p>…</p>}>
        <Inner params={params} />
      </Suspense>
    </section>
  )
}

async function Inner({ params }: { params: Promise<{ id: string }> }) {
  return <p>{(await params).id} {(await headers()).get('accept-language')}</p>
}
```

В выводе сборки такая страница — `◐`.

### `unstable_cache` путает языки

`getTranslations('ns')` внутри `unstable_cache` ошибки не даёт, но и в ключ локаль не попадает: перевод, посчитанный первым, получают все языки. В замере `/en`, `/ru` и `/uk` показали «О шаблоне», с Cache Components и без них. В первой сборке путаницы может не быть: языки считаются параллельно, каждый успевает посчитать свой. Со следующей, когда кеш уже заполнен, он один на всех. Ошибку бросает только прямой вызов `rootParams.locale()`. Переходи на `'use cache'`, а пока `unstable_cache` остаётся, передавай локаль аргументом — аргументы входят в ключ:

```ts
// example
const getTitle = unstable_cache(
  async (locale: Locale) => (await getTranslations({ locale, namespace: 'about' }))('title'),
  ['about-title']
)
```

### 404: `ensureStatic` и `instant`

С `partialPrefetching` Next.js отдаёт оболочку страницы до того, как страница отрендерится, а вместе с оболочкой уходит статус 200. Если `notFound()` сработает позже, статус уже не изменить: первый запрос неизвестного slug получает 200 с `noindex` (soft 404), и только повторный — 404 из кеша. То же с `redirect()`: вместо 307 приходит 200, а переход выполняет браузер. Поэтому в [blog/[slug]/page.tsx](../src/app/[locale]/blog/[slug]/page.tsx) стоит:

```tsx
export const ensureStatic = 'navigation'
```

Next.js ждёт готовый статический результат, и 404 приходит с первого запроса. Это работает и для открытого списка slug из CMS. Цена:

- статическим обязан быть весь маршрут, включая layout над страницей. `cookies()`, `headers()`, `connection()`, серверный `searchParams`, некешированные данные и `'use cache'` с `expire` меньше 5 минут валят сборку даже внутри `<Suspense>`;
- маршруту нужен `generateStaticParams`, который возвращает хотя бы один полный набор параметров. Поэтому экспорт стоит на странице, а не в `[locale]/layout.tsx`: там сборка падает на `[...rest]`, у которого такой функции нет.

Если странице нужны данные запроса, `ensureStatic` не поможет: `notFound()` после `cookies()` всегда отвечает 200. Тогда slug проверяет proxy, до рендера ([рецепт](./09-error-pages.md#когда-вместо-404-приходит-200)).

Рядом стоит `export const instant = false`. Он отключает проверку «навигация показывает UI сразу»: страница целиком зависит от slug, и `next dev` просит обернуть её в `<Suspense>`. Здесь это вредно. Длинное содержимое `<Suspense>` React кладёт в скрытый `<div>`, который открывает только JavaScript, и без JS статьи не видно. Проверено на статье в 40 КБ; на коротких демо-постах эффекта нет, поэтому легко его не заметить. В `[...rest]/page.tsx` тот же экспорт только убирает лишнюю ошибку из консоли `next dev`.

Какой URL какую 404 получает и что в её HTML — в [09-error-pages.md](./09-error-pages.md).

### Неизвестные URL рендерятся один раз и кешируются

Список параметров открыт, поэтому `/uk/blog/nope` и `/unknown.txt` рендерятся при первом запросе и остаются в кеше: `x-nextjs-cache: MISS`, затем `HIT`, `Cache-Control: s-maxage=31536000`. Отсюда два следствия:

- 404 на slug, который запросили **до** публикации поста, живёт до ревалидации. Публикация в CMS должна сбрасывать и этот путь ([11-dynamic-routes.md](./11-dynamic-routes.md));
- `next start` хранит такие ответы на диске, в `.next/server/route-cache`: около 40 КБ на каждый неизвестный slug и около 16 КБ на каждый путь вида `/wp-login.php`. Пути вида `/ru/foo` хранятся одной записью на локаль. Если боты перебирают адреса, отсекай их до рендера — на CDN, а slug можно и в proxy (пути с точкой он не видит).

### Prefetch, `optimisticRouting` и скрытые страницы

- **`partialPrefetching`** заранее загружает только общую часть маршрута. Ссылки на посты несут `prefetch`, чтобы статическая статья загрузилась целиком ([06-navigation.md](./06-navigation.md#prefetch-что-загружается-заранее)).
- **`experimental.optimisticRouting: false`** в `next.config.ts` нужен из-за `localePrefix: 'as-needed'`. Без него после `/ru` роутер принимает `/about` за `[locale]=about`, и после переключения на английский префетчи отвечают 404 ([06-navigation.md](./06-navigation.md#зачем-optimisticrouting-false)). Это обход открытых багов Next.js, перепроверяй его при обновлениях.
- **Прошлая страница остаётся в DOM.** Next.js не размонтирует её, а прячет через React `<Activity>`. После смены языка на `/about` в документе два `<h1>`: видимый «About» и скрытый «О шаблоне». Черновик в форме переживает переход на другую страницу и обратно, но не смену языка: у другой локали своя копия страницы. В тестах ищи элементы через `getByRole` — скрытые он пропускает, а `locator('h1')` найдёт оба.

### Если проект не может включить Cache Components

Измени три места, без них сборка падает:

1. убери `cacheComponents` и `partialPrefetching` в `next.config.ts`;
2. убери `ensureStatic` и `instant` в `blog/[slug]/page.tsx`, `instant` в `[...rest]/page.tsx`;
3. убери `'use cache'` и `cacheLife('max')` в `loadGoogleFont` (`opengraph-image.tsx`).

На Next.js 16.5.3 так проходят все e2e шаблона в трёх браузерах. Отличия: страницы в выводе сборки помечены `●`, `[...rest]` — `ƒ`, а 404 на неизвестный slug честная с первого запроса и без `ensureStatic`. `optimisticRouting: false` **оставь**: без Cache Components ранний клик после смены языка мог показать пустую страницу.

Дальше — по желанию.

**Закрыть список параметров.** `export const dynamicParams = false` в `[locale]/layout.tsx` и `opengraph-image.tsx` отвечает 404 на неизвестные локали и slug, не рендеря страницу и ничего не кешируя. Учти:

- `false` в любом сегменте закрывает весь маршрут. `dynamicParams = true` в `blog/[slug]/page.tsx` его не откроет: slug вне `generateStaticParams` всё равно получит 404. С открытым списком из CMS ставь строку только в `[locale]/page.tsx`: посты вне списка рендерятся по запросу, а главная закрыта для неизвестных локалей;
- закрытый список отвечает 404 и на slug другого языка, вместо редиректа на свой. Верни из `generateStaticParams` поста [slug всех языков](./11-dynamic-routes.md#если-у-тебя-нет-cache-components);
- без `generateStaticParams` в layout сборка падает: «exports "dynamicParams: false" but the param "locale" is missing from the generated route params»;
- `/unknown.txt` перестаёт попадать в `[locale]`, и маршрута для него нет. Next.js рендерит `app/not-found.tsx` внутри собственного `<html>`, вложенные `<html>`/`<body>` ломают гидрацию (ошибка видна в `next dev`). Нужен отдельный файл и флаг `experimental.globalNotFound: true` в `nextConfig` (не в `experimental` плагина next-intl):

  ```tsx
  // example: src/app/global-not-found.tsx, only with dynamicParams = false
  import type { Metadata } from 'next'

  export const metadata: Metadata = { title: 'Page not found' }

  export default function GlobalNotFound() {
    return (
      <html lang="en">
        <body>
          <h1>404</h1>
          <p>Page not found</p>
          {/* A plain <a> for the same reason as in app/not-found.tsx. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/">Go home</a>
        </body>
      </html>
    )
  }
  ```

  `app/not-found.tsx` остаётся: он обслуживает `/api/foo`. Новый файл добавь рядом с ним в `ignores` правила `no-restricted-syntax` ([eslint.config.mjs](../eslint.config.mjs)): иначе ESLint остановится на английском тексте в JSX.

**Вернуть `now: new Date()` в `request.ts`.** Сборка это разрешает, но на статической странице это время сборки. Шаблон обходится без него в обоих режимах.

## Миграция со схемы `setRequestLocale`

Если твой проект устроен по-старому (pass-through `app/layout.tsx`, `setRequestLocale` в каждой странице, `requestLocale` в `request.ts`), порядок шагов — в [PORTABILITY.md](./PORTABILITY.md#миграция-со-старой-схемы-next-intl). Cache Components можно включить потом: схема работает и без них. Включаешь — пройди по [таблице выше](#что-это-значит-для-локализованного-кода).

## Ссылки

- [`next/root-params`](https://nextjs.org/docs/app/api-reference/functions/next-root-params) — API, ограничения, `generateStaticParams`.
- [Using `next/root-params` in Next.js 16.3](https://next-intl.dev/blog/nextjs-root-params) — блог next-intl: интеграция с `request.ts`, удаление `setRequestLocale` и pass-through layout.
- [`cacheComponents`](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents), [`ensureStatic`](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/ensureStatic), [`instant`](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/instant) — справочник.
- [Migrating to Cache Components](https://nextjs.org/docs/app/guides/migrating-to-cache-components) — чем заменить `dynamic`, `revalidate` и `fetchCache`.
