# Локализованные URL и опции routing

Разбираем `pathnames` (разные URL одной страницы по локалям), то, как шаблон их урезал, и остальные опции `defineRouting`: `localePrefix`, `localeDetection`, `domains`, `localeCookie`, `alternateLinks`, а также `basePath` из `next.config`. Сам конфиг лежит в [src/shared/i18n/routing.ts](../src/shared/i18n/routing.ts), установка описана в [01-setup.md](./01-setup.md). Поведение проверено на next-intl 4.17.5 и Next.js 16.5.3.

## Как работает `pathnames`

Ключ — внутренний путь, то есть путь в файловой системе (`src/app/[locale]/about/page.tsx` → `/about`). Его же пишешь в `href`. Значение задаёт внешний URL: строку, общую для всех локалей, или объект с URL для каждой локали.

```ts
  pathnames: {
    '/about': { en: '/about', ru: '/o-nas', uk: '/pro-nas' },
  },
```

Как маппинг работает в обе стороны:

- **Входящий запрос.** Proxy переписывает `/ru/o-nas` → `/ru/about` внутри сервера, адрес у пользователя не меняется. Канонический путь в чужой локали получает редирект: `/ru/about` → 307 → `/ru/o-nas`, query сохраняется. Значения те же, запись может измениться (`%20` → `+`, `?flag` → `?flag=`): Next.js пересобирает query. Подписанные ссылки давай сразу на URL нужной локали.
- **Исходящие ссылки.** `Link`, `useRouter`, `redirect` и `getPathname` строят `/ru/o-nas` из `/about`. `Link` и `useRouter` берут текущую локаль сами, `redirect` и `getPathname` получают её аргументом `locale`.

### Когда локализовать URL

- **Стоит:** публичные контентные и маркетинговые страницы. Google в [URL structure best practices](https://developers.google.com/search/docs/crawling-indexing/url-structure) советует «Use words in your audience's language in the URL (and, if applicable, transliterated words)».
- **Не стоит:** кабинеты, админки и SaaS за логином. SEO там не важно, а URL обычно состоят из ID.
- **Цена:** каждый локализованный URL становится публичным контрактом. Переименовал `/o-nas` — старый адрес отдаёт 404, если не добавить редирект, например в `redirects` в `next.config` (они выполняются до proxy).

## Шаблон: в `pathnames` только маршруты с разными URL

В карте только `/about`. Остальные страницы (`/`, `/blog`, `/blog/[slug]`, `/contact`, `/demo/*`) в ней не перечислены. Документация next-intl прямо разрешает так делать в runtime: «Unknown routes will be passed through as-is, but will receive relevant locale prefixes in case of absolute pathnames». Так и есть: HTML `/ru/o-nas` содержит `<a href="/ru/blog">` и `<a href="/ru/demo/plurals">`.

**Это осознанное отступление от дефолта.** В примере конфигурации next-intl и в официальных example-приложениях при включённом `pathnames` перечислены все маршруты, включая одинаковые (`'/': '/'`, `'/blog': '/blog'`). Причина в типах: «the navigation APIs are strictly typed and only allow routes specified in the `pathnames` config». Для неизвестных маршрутов документация предлагает отключать проверку типов «on a case-by-case basis». Шаблон отключает её централизованно, в трёх местах:

- [`@/shared/ui/Link`](../src/shared/ui/Link.tsx) — обёртка с `href: string`;
- [`localizePath`](../src/shared/i18n/navigation.ts) — `getPathname` для произвольного пути;
- [`internalHref`](../src/shared/i18n/navigation.ts) — произвольный путь для `useRouter` и `redirect`.

Подробности — в [06-navigation.md](./06-navigation.md).

## Trade-off: что теряешь с обёрткой

**Что получаешь.** В конфиге только реальные маппинги, и новая страница не требует правки `routing.ts`.

**Чем платишь:**

1. **Опечатки в `href`.** `<Link href="/abuot">` скомпилируется. Ошибку увидишь только в runtime, в виде локализованной 404.
2. **Типизированные `params`.** Проверка `{ pathname: '/news/[slug]', params: { slug } }` есть только для маршрутов из `pathnames`. Обёртка принимает лишь строку, поэтому путь динамического маршрута вне карты собираешь сам. В шаблоне это делает `postHref` в [posts.ts](../src/entities/post/api/posts.ts): он же кодирует slug, а страницам отдаёт готовый `post.href`.
3. **`useRouter`, `redirect`, `getPathname` остаются строгими.** `router.push('/blog')` и `redirect({ href: '/blog', locale })` не компилируются (проверено `tsc`). Для `router.push` это TS2345 `Argument of type '"/blog"' is not assignable to parameter of type '"/about" | …'`, для `redirect` — TS2322 на поле `href`. Выходов два:
   - `internalHref`: `router.push(internalHref('/blog'))`, `redirect({ href: internalHref('/blog'), locale })`. От опечаток он не защищает, как и обёртка;
   - добавить маршрут в `pathnames` (`'/blog': '/blog'`).
4. **Query и hash в строке.** Типизированный `Link` такую строку просто не пропустит. А вот после каста next-intl ищет в `pathnames` всю строку, и `'/about?x=1'` превращается в `/ru/about?x=1` с лишним 307. В `@/shared/ui/Link`, `localizePath` и `internalHref` это лечит разбор строки ([src/shared/lib/href.ts](../src/shared/lib/href.ts), подробности в [06-navigation.md](./06-navigation.md)). Маршрутам из `pathnames` query можно передать и отдельно, объектом или строкой: `{ pathname: '/about', query: 'x=1' }` (строку next-intl принимает с 4.16.0). Hash у `useRouter` и `redirect` пропадает: в их объектной форме такого поля нет (TS2353), а `internalHref('/about#team')` его молча отбрасывает.

**Как вернуть строгость.** Перечисли все маршруты в `pathnames`, как в документации, и импортируй `Link` прямо из `@/shared/i18n/navigation`. Обёртка тогда не нужна. Так стоит сделать, если в проекте много программной навигации (`router.push`, `redirect`) или много динамических маршрутов с локализованными сегментами: там типизированные `params` окупают бойлерплейт.

## Динамические и catch-all сегменты

В шаблоне не используется. Пример из документации next-intl:

```ts
// Example
pathnames: {
  '/news/[articleSlug]': { de: '/neuigkeiten/[articleSlug]' },
  '/categories/[...slug]': { de: '/kategorien/[...slug]' },
}
```

```tsx
// Example: typed Link from @/shared/i18n/navigation (the wrapper takes strings only)
<Link href={{ pathname: '/news/[articleSlug]', params: { articleSlug: 'launch' } }}>…</Link>
```

- **Статический маршрут важнее динамического.** Если значение параметра совпало с таким маршрутом (`/news/just-in`), proxy с next-intl 4.17.5 редиректит на его локализованный URL.
- **Статических соседей локализованного динамического маршрута тоже перечисляй.** Допустим, в карте есть `'/blog/[slug]': { ru: '/stati/[slug]', … }`, а страницы `/blog/archive` в ней нет. Тогда `/ru/blog/archive` попадает под шаблон и уходит в 307 на `/ru/stati/archive`. Страница откроется, но каждая ссылка на неё ведёт через редирект. Если URL одинаковый во всех локалях, хватит `'/blog/archive': '/blog/archive'`.
- **В объекте перечисляй все локали, и дефолтную тоже.** С `'/blog/archive': { ru: '/stati/arhiv' }` запрос `/ru/blog/archive` идёт через два редиректа, с добавленным `en: '/blog/archive'` — через один.
- **Не-ASCII сегменты** (`/über-uns`, `/о-нас`) next-intl кодирует сам. Обратно он узнаёт только ту форму, которую дают браузеры, — с заглавными hex-цифрами (`%D0%BE`). Тот же URL в нижнем регистре (`%d0%be`) получает 404. Если ссылки приходят из систем, которые кодируют иначе, приводи их к верхнему регистру до proxy или бери транслит, как в шаблоне (`/o-nas`).
- **Кириллица в значении параметра** — отдельный случай: slug приходит в `params` закодированным ([11-dynamic-routes.md](./11-dynamic-routes.md#кириллица-в-slug)).
- **Путь с точкой** (`'/rss.xml': { ru: '/lenta.xml' }`) в шаблоне не сработает: matcher в [src/proxy.ts](../src/proxy.ts) пропускает такие пути мимо proxy. Для них нужна отдельная запись в `matcher`.
- `usePathname` на динамическом маршруте вернёт шаблон `/news/[articleSlug]`, поэтому LangSwitcher передаёт `params`.
- Slug на языке страницы из CMS (`/de/neuigkeiten/produktneuheit`) — отдельная задача: [11-dynamic-routes.md](./11-dynamic-routes.md).

## `localePrefix`: `as-needed`, `always`, `never`

| | `as-needed` (шаблон) | `always` (дефолт next-intl) | `never` |
|---|---|---|---|
| URL дефолтной локали | `/about` | `/en/about` | `/about` |
| URL остальных локалей | `/ru/o-nas` | `/ru/o-nas` | `/o-nas` |
| От чего зависит ответ на URL без префикса | cookie, `Accept-Language` | всегда 307 на префикс | cookie, `Accept-Language` |
| Уникальный URL на каждую локаль (hreflang) | да | да | нет |
| CDN-кеш по одному URL | только префиксные URL | да (кроме редиректов) | нет |

### `as-needed` — что важно знать

Ниже реальное поведение шаблона (production-сборка):

- **URL без префикса нестабилен для конкретного пользователя.** `/about` с `Accept-Language: ru` даёт 307 → `/ru/o-nas`. `/` с `Cookie: NEXT_LOCALE=uk` даёт 307 → `/uk`. Если поделиться английской ссылкой, у человека с русским браузером она откроется по-русски. Поэтому у каждой страницы должна быть версия в каждой локали, иначе верная ссылка приведёт на 404 ([11-dynamic-routes.md](./11-dynamic-routes.md#чужой-slug-редирект-на-свой)). Версии нет — [поставь редирект](./11-dynamic-routes.md#страница-есть-не-на-всех-языках). Googlebot `Accept-Language` не присылает и видит английскую версию.
- **Редирект по языку получает только загрузка страницы.** Префетчи и клики клиентского роутера остаются на языке своего URL, зачем — в [01-setup.md](./01-setup.md#7-srcproxyts).
- **Если браузер блокирует cookie, на дефолтную локаль не перейти:** `/en/about` → `/about` → `/ru/o-nas`, как и с `localeCookie: false`. Если это важно, бери `localePrefix: 'always'` или `localeDetection: false`.
- **Лишний префикс дефолтной локали убирается редиректом.** `/en/about` → 307 → `/about`. На document-запросе proxy заодно переписывает cookie на `en`, если она указывала на другую локаль.
- **Не меняй этот 307 на 308**, даже если о постоянном редиректе просит SEO-специалист. Chromium запоминает 308, и `/en/about` больше не доходит до proxy, а cookie на `en` переписывает именно он. Посетитель с cookie `ru`, который второй раз открывает английскую ссылку, попадает на `/ru/o-nas`. Firefox и WebKit в той же проверке открывали `/about`. Поисковику адрес называет canonical, он уже ведёт на `/about` (в самом поиске не проверялось).
- **Явно выбрать дефолтную локаль можно только через `/en/...`.** Это делают `<Link locale>` и `router.replace(..., { locale })`, которые вдобавок пишут cookie на клиенте. Иначе detection по cookie или `Accept-Language` вернёт пользователя обратно. Серверный `redirect({ ..., forcePrefix: true })` cookie не пишет, это делает proxy, если браузер идёт по редиректу document-запросом. Из Server Action при включённом JS это не так: страница откроется на английском, но в адресе останется `/en`, а cookie — старая (проверено). Там cookie ставь сам ([13-locale-persistence.md](./13-locale-persistence.md#после-логина-язык-из-профиля)).
- **Matcher proxy должен ловить пути без префикса.** В [src/proxy.ts](../src/proxy.ts) так и сделано.
- **Клиентский роутер не знает о rewrite.** После `/ru` он принимает `/about` за локаль `about`, поэтому в шаблоне стоит `experimental.optimisticRouting: false` ([06-navigation.md](./06-navigation.md#зачем-optimisticrouting-false)).
- **Ответ на URL без префикса зависит от заголовков запроса.** Отсюда требования к CDN: [13-locale-persistence.md](./13-locale-persistence.md#cdn-и-кеширование).

### `always`

У каждого URL есть префикс. `/` и любой путь без префикса отвечают 307 по результату detection, а страницы целиком определяются URL. Кешировать это проще всего, канонические URL однозначны. Платишь лишним редиректом с `/` и префиксом `/en` у основного рынка.

### `never`

Префикса в URL нет, локаль берётся из cookie и `Accept-Language`, а proxy переписывает запрос на `/[locale]/...` внутри сервера, так что статический рендеринг сохраняется. Документация next-intl называет два случая: на каждом домене одна локаль или локаль задаёт cookie при статическом рендеринге. Если локаль берётся из настроек пользователя (приложение за логином), она советует сначала подумать, нужна ли маршрутизация по локали вообще. Минусы:

- URL не уникальны по локалям, поэтому next-intl отключает `alternateLinks`, а поисковик на одном URL видит один язык;
- кеш должен различать cookie;
- выбор хранится только в cookie, поэтому документация советует подумать о долгом `maxAge` (см. [13-locale-persistence.md](./13-locale-persistence.md#почему-cookie-сессионная));
- клиентский роутер после смены языка бесконечно повторяет prefetch (Next.js 16.5.3): адрес у всех языков один, а ответ на него другой.

Поэтому для `never` нужны ещё три правки, проверены вместе в трёх браузерах:

1. В [src/proxy.ts](../src/proxy.ts) оставь `export default createMiddleware(routing)`. С `handleI18nRouting` из шаблона каждый клик открывал бы страницу дефолтной локали: `byUrl` не смотрит на cookie, а URL о языке не говорит.
2. Меняй язык перезагрузкой. В `onClick` у `LangSwitcher` вместо всего, что идёт после `if (locale === current) return`:

   ```ts
   // example
   document.cookie = `NEXT_LOCALE=${locale}; path=/; samesite=lax`
   window.location.reload()
   ```

   Для работы без JS править ничего не нужно: ссылка меню ведёт на `/ru/o-nas`, proxy ставит cookie и отвечает 307 на `/o-nas`.
3. В обёртке [`Link`](../src/shared/ui/Link.tsx) поставь `prefetch={false}`: язык может сменить и соседняя вкладка.

### Как переключиться

Поменяй `localePrefix` в `routing.ts`. При переходе на `always` навигационные API и `localizePath` подстроятся сами, а с ними hreflang и sitemap. Проверь две вещи: захардкоженные абсолютные URL и e2e-тесты на URL дефолтной локали. Это редиректы и cookie в `routing.spec.ts`, canonical и hreflang в `blog.spec.ts` и `seo.spec.ts`, sitemap в `seo.spec.ts`. `optimisticRouting: false` после этого можно убрать.

С `never` так не выйдет. Кроме правок [выше](#never), меняется SEO: `localizePath` тогда возвращает один URL для всех локалей: `localizePath('ru', '/blog')` даёт `/blog`, отличаются только маршруты из `pathnames`. В результате [src/shared/seo/alternates.ts](../src/shared/seo/alternates.ts) выдаст hreflang, где все языки указывают на один адрес, а [src/app/sitemap.ts](../src/app/sitemap.ts) — повторяющиеся `<url>`. hreflang и sitemap придётся перестроить, например от доменов.

## `localeDetection`

`localeDetection: false` выключает выбор локали по cookie и `Accept-Language`: локаль задаёт только префикс (и домен, если он используется). При `as-needed` URL без префикса всегда отдаёт дефолтную локаль. Учти, что proxy продолжает писать cookie, пока она не выключена: `syncCookie` смотрит на `localeCookie`, а `localeDetection` не проверяет. Если cookie больше не нужна, ставь вместе с `localeCookie: false`.

Google прямо советует не редиректить пользователей автоматически с одной языковой версии на другую. Чем заменить автоопределение, показано в рецепте [«Предложить язык вместо редиректа»](./13-locale-persistence.md#предложить-язык-вместо-редиректа).

## Региональные варианты: `en` и `en-GB`

Рынку часто нужны свои даты, орфография и пара фраз, а не полный перевод. Для этого добавь локаль `en-GB` рядом с `en` и оставь в её словаре только отличия:

```json
// example: src/shared/i18n/messages/en-GB.json
{ "about": { "title": "About (British edition)" } }
```

Остальные ключи `loadMessages` возьмёт из словаря дефолтной локали. `check:translations` такой неполный файл пропускает: вариант языка-источника может хранить только отличия. Для пары `pt` + `pt-BR` при дефолтном `en` это не работает: недостающее придёт из `en`, а не из `pt`, поэтому словарь `pt-BR` держи полным.

Что меняется (проверено на копии с `en-GB`):

- **Форматы.** `dateStyle: 'short'` даёт `3/4/26` в `en` и `04/03/2026` в `en-GB`, время — `6:30 PM` и `18:30`. Валюта от локали не зависит: это свойство цены или рынка ([05-formatting.md](./05-formatting.md)).
- **Определение языка.** `Accept-Language: en-GB` уводит на `/en-GB/about`. Туда же попадают `en-AU`, `en-IE`, `en-IN` и `en-NZ`, а `en-US` и `en-CA` остаются на `/about`: next-intl подбирает ближайший вариант.
- **hreflang.** Рядом с `en` появляется `en-GB`, `x-default` не меняется.
- **Контент.** Посты ищутся точно по локали, поэтому без доработки `/en-GB/blog` пуст, а сам пост считается непереведённым. Для варианта бери записи базового языка: в `getPosts` и `localize` ищи сначала `en-GB`, потом `en`.

`TEXT_DIRECTION`, `OG_LOCALE` и тексты в `global-error.tsx` TypeScript потребует дополнить сам.

**Короткий префикс** задаёт `prefixes`:

```ts
// example
localePrefix: { mode: 'as-needed', prefixes: { 'en-GB': '/gb' } },
```

Ссылки, canonical и hreflang становятся `/gb/about`. OG-картинка и RSS остаются на `/en-GB/…`: они идут мимо proxy, и в `[locale]` должна прийти сама локаль. Старый адрес `/en-GB/about` при этом перестаёт работать: proxy считает его путём, ответ — 404 (в британском браузере — после редиректа на `/gb/en-GB/about`). Префикс `/uk` для Британии не бери, если в проекте есть украинский: код `uk` уже занят, и `/uk/about` открывает `en-GB`.

## Прочие опции, кратко

- **`localePrefix: { mode, prefixes }`** задаёт пользовательские префиксы, например `'en-US': '/us'`, `'de-AT': '/eu/at'`. В `[locale]` всё равно приходит локаль, а не префикс. Matcher proxy должен ловить и эти префиксы. Пример — [выше](#региональные-варианты-en-и-en-gb).
- **`domains`** — локали по доменам, см. [ниже](#домены).
- **`localeCookie`** — атрибуты cookie или `false`. С `false` есть ловушка: при `as-needed` и включённом `localeDetection` пользователь, чей `Accept-Language` не совпадает с дефолтной локалью, не может остаться на ней. `/about` → `Accept-Language: ru` → 307 `/ru/o-nas` на каждом заходе: без cookie запомнить выбор негде (`/en/about` → 307 `/about` без `Set-Cookie`, затем снова 307 `/ru/o-nas`). Поэтому `localeCookie: false` ставь вместе с `localeDetection: false`. Остальное про cookie — в [13-locale-persistence.md](./13-locale-persistence.md).
- **`alternateLinks`** — HTTP-заголовок `Link` с hreflang от proxy. В шаблоне он `false`: заголовок строится от хоста запроса, а за reverse proxy или на preview-деплое этот хост отличается от канонического. hreflang выдают metadata и sitemap от `SITE_URL` ([07-metadata-seo.md](./07-metadata-seo.md)).
- **`basePath` и `trailingSlash`** из `next.config` подхватывают и proxy, и навигационные API. Исключение — `getPathname`, а значит и `localizePath`: он возвращает путь без `basePath`. При `basePath` в matcher нужна отдельная запись `'/'`: без неё главная (`/base`) отвечает 404. Ещё поправь два места: `absoluteUrl` — `new URL('/base' + (path === '/' ? '' : path), SITE_URL)`, через него идут canonical, hreflang, sitemap, og:image, RSS и письма; и ссылку «Go home» в корневой `not-found.tsx` — это обычный `<a>`, Next.js префикс к нему не добавит. С `trailingSlash: true` допиши слэш в `ogImagePath` и в `localizePath` для `/`: `getPathname` отдаёт `/ru`, и иначе og:image и главные `/ru` и `/uk` в sitemap отвечают 308.

## Домены

В шаблоне не используется. Каждый домен получает свой список локалей и свою локаль по умолчанию:

```ts
// example
domains: [
  { domain: 'example.com', defaultLocale: 'en', locales: ['en'] },
  { domain: 'example.com.ua', defaultLocale: 'uk', locales: ['uk', 'ru'] },
],
```

- Домен берётся из `x-forwarded-host`, а если его нет — из `host`. На неизвестном хосте, например `localhost`, работает обычная логика префиксов.
- С `as-needed` украинская страница открывается на `example.com.ua/pro-nas`, русская — на `example.com.ua/ru/o-nas`. Локаль чужого домена proxy отправляет на её домен, query сохраняется: `example.com/uk/pro-nas?utm=1` → 307 на `example.com.ua`.
- Локаль может принадлежать только одному домену. О повторе `defineRouting` предупреждает только в `next dev`, сборка проходит молча. Один язык на двух рынках — это региональные варианты (`en-US`, `en-GB`). Каждый домен может переопределить `localePrefix`.
- **canonical, hreflang и sitemap придётся доработать.** `getPathname` о домене не сообщает, а [alternates.ts](../src/shared/seo/alternates.ts) строит всё от одного `SITE_URL`. Заведи origin на каждую локаль и подставь его вместо `absoluteUrl` (то же в RSS-ленте):

  ```ts
  // example: src/shared/seo/alternates.ts
  const LOCALE_ORIGIN: Record<Locale, string> = {
    en: 'https://example.com',
    uk: 'https://example.com.ua',
    ru: 'https://example.com.ua',
  }

  // in buildLanguageUrls:
  if (localeHref) urls[locale] = new URL(localizePath(locale, localeHref), LOCALE_ORIGIN[locale]).toString()
  ```

- **Смена языка между доменами** — полная перезагрузка страницы. Клиентский переход упирается в CORS, Next.js пишет об этом ошибку в консоль и открывает адрес обычной навигацией. Страница и cookie нового домена при этом верные. Cookie у каждого домена своя.

## Статический экспорт (`output: 'export'`)

Лендинг на S3 или GitHub Pages: сервера нет, есть папка `out/` с HTML. Proxy там не работает, и вместе с ним пропадают `/about` без префикса, `/ru/o-nas` и определение языка. Сборка об этом не скажет: с `proxy.ts` и `pathnames` она проходит с одним предупреждением, а ссылки ведут на файлы, которых в `out/` нет. Поэтому сначала упрости схему.

**1. `next.config.ts`.** Убери `cacheComponents`, `partialPrefetching` (с экспортом они не работают), `optimisticRouting` и `headers()` — заголовки теперь настраиваются на хостинге. Добавь:

```ts
// example: next.config.ts, in nextConfig
output: 'export',
// /ru → ru/index.html: any static host can serve it.
trailingSlash: true,
```

**2. Маршрутизация.** Удали `src/proxy.ts` и `proxy-matcher.test.ts`, а в `localize-path.test.ts` поправь адреса. `pathnames` удали целиком: с `pathnames: {}` не проходит typecheck.

```ts
// example: src/shared/i18n/routing.ts
export const routing = defineRouting({
  locales: ['en', 'ru', 'uk'],
  defaultLocale: 'en',
  localePrefix: 'always',
  localeDetection: false,
})
```

`getPathname` без `pathnames` не ставит завершающий слэш, и адреса в sitemap разошлись бы с canonical:

```ts
// example: src/shared/i18n/navigation.ts
export function localizePath(locale: Locale, href: string): string {
  const { pathname, search, hash } = new URL(getPathname({ locale, href }), 'http://localhost')
  // getPathname knows nothing about trailingSlash: true.
  return pathname.replace(/\/?$/, '/') + search + hash
}
```

**3. Страницы.**

- Удали `[locale]/[...rest]`: все его адреса заранее не перечислить.
- Удали страницу `contact` или отправляй форму на внешний сервис: Server Actions в экспорте нет. Убери её из `NAV_ITEMS` и `STATIC_PAGES`.
- В `blog/[slug]/page.tsx` убери `ensureStatic` и `instant` и верни из `generateStaticParams` [slug всех языков](./11-dynamic-routes.md#если-у-тебя-нет-cache-components). Отрендерить чужой slug по запросу некому, и без этого смена языка на посте кончится 404.
- В `robots.ts`, `sitemap.ts` и `blog/rss.xml/route.ts` добавь `export const dynamic = 'force-static'`.
- **Убери `prefetch` со всех ссылок**, в шаблоне он стоит на списке постов (`prefetch={false}` в переключателе языка оставь). В экспорте клик по такой ссылке не делает ничего, и в консоли пусто: так в Chromium, Firefox и WebKit, и для постов, и для обычных страниц.

**4. OG-картинка.** Файл `opengraph-image` в `out/` лежит без расширения, и простой сервер отдаёт его как `application/octet-stream`. Перенеси `opengraph-image.tsx` в `[locale]/og.png/route.tsx`, убери из него `'use cache'` и `cacheLife`, а начало поменяй так:

```tsx
// example: src/app/[locale]/og.png/route.tsx, instead of `size`, `contentType` and the component
export const dynamic = 'force-static'

export async function GET(_request: Request, { params }: RouteContext<'/[locale]/og.png'>) {
```

В [og-image.ts](../src/shared/seo/og-image.ts) путь станет `/${locale}/og.png`.

**5. Стартовая страница.** Язык для `/` теперь выбирает браузер: сначала по cookie, которую ставит переключатель, потом по своим настройкам.

```html
<!-- example: public/index.html -->
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Choose your language</title>
    <script>
      const known = ['en', 'ru', 'uk'] // routing.locales; the first one is the default
      const cookie = document.cookie.match(/NEXT_LOCALE=([\w-]+)/)?.[1]
      const match = [cookie, ...navigator.languages]
        .map((tag) => known.find((code) => tag === code || tag?.startsWith(code + '-')))
        .find(Boolean)
      location.replace(`/${match ?? known[0]}/${location.search}`)
    </script>
  </head>
  <body>
    <a href="/en/">English</a> <a href="/ru/">Русский</a> <a href="/uk/">Українська</a>
  </body>
</html>
```

Собери и открой результат:

```bash
npm run build && python3 -m http.server 4000 -d out
```

`next start` с экспортом не работает, поэтому e2e шаблона нужно перевести на такой же сервер, а проверки proxy из них убрать. В `next dev` корень `/` отвечает 404, открывай сразу `/en/`.

Проверено в трёх браузерах на трёх простых серверах: стартовая страница, меню, посты, смена языка и чужой slug. Все адреса из sitemap отвечают 200. Что останется:

- **`/ru/about` без слэша** зависит от хостинга. Один сервер перенаправит на `/ru/about/`, другой ответит 404, поэтому в рекламу и письма давай адреса со слэшем.
- **404 одна на все языки**, английская: `404.html` из `src/app/not-found.tsx`.
- **Чужой slug без JavaScript — пустая страница**: редирект на свой выполняет браузер.
- На настоящих S3 и GitHub Pages это не проверялось. Если сайт лежит в подкаталоге (`user.github.io/repo`), понадобится ещё [`basePath`](#прочие-опции-кратко), а в `public/index.html` — тот же префикс.

## Грабли

- **Static export (`output: 'export'`)** собирается и с `pathnames`, но ссылки в нём битые. Что поменять — [выше](#статический-экспорт-output-export).
- **`revalidatePath` принимает только внутренний путь.** Передавай путь из файловой системы с кодом локали: `/ru/blog/hello-world`, а не `/ru/stati/hello-world`. Дефолтной локали при `as-needed` код тоже нужен: `/en/blog/hello-world`, а не `/blog/hello-world`. Путь из адресной строки ничего не сбрасывает и ошибки не даёт. Проверено на `next start` и для страниц из `generateStaticParams`, и для отрендеренных по запросу. Документация Next.js пишет о rewrites то же самое: «you must pass the **destination** path». Документация next-intl для страниц, отрендеренных по запросу, советует внешний путь (`/de/neuigkeiten/some-article`), замер это не подтвердил.
- **`revalidatePath` с шаблоном требует второй аргумент.** `revalidatePath('/[locale]/blog/[slug]', 'page')` сбрасывает все локали и slug сразу. Без `'page'` вызов ничего не делает, в логе сервера остаётся только предупреждение. Если пути заранее неизвестны, удобнее теги: [11-dynamic-routes.md](./11-dynamic-routes.md#много-постов).
