# Metadata и SEO

Что шаблон отдаёт поисковикам и соцсетям на каждой странице каждой локали:

- `<title>` по шаблону `%s | <имя сайта>` и `description` на языке страницы;
- self-canonical и hreflang на все локали плюс `x-default`. Все URL абсолютные и строятся от одного origin;
- OpenGraph и Twitter со своими title/description, `og:locale` и картинкой своей локали;
- `sitemap.xml`, где у каждой пары «страница × локаль» свой `<url>`;
- RSS-лента блога на каждую локаль;
- `robots.txt`, `noindex` на демо-страницах, JSON-LD на `/about`.

| Файл | Что делает |
|---|---|
| [src/shared/config/site.ts](../src/shared/config/site.ts) | `SITE_URL`, `absoluteUrl()` |
| [src/shared/seo/metadata.ts](../src/shared/seo/metadata.ts) | `buildPageMetadata()`: вся metadata страницы одним вызовом |
| [src/shared/seo/alternates.ts](../src/shared/seo/alternates.ts) | `buildLanguageUrls()`, `buildAlternates()`: canonical и hreflang |
| [src/shared/seo/og-image.ts](../src/shared/seo/og-image.ts) | путь и размер OG-картинки |
| [src/shared/seo/og-locale.ts](../src/shared/seo/og-locale.ts) | `OG_LOCALE`: `ru` → `ru_RU` |
| [src/app/[locale]/opengraph-image.tsx](../src/app/[locale]/opengraph-image.tsx) | OG-картинка для каждой локали |
| [src/app/[locale]/blog/rss.xml/route.ts](../src/app/[locale]/blog/rss.xml/route.ts), [src/shared/seo/feed.ts](../src/shared/seo/feed.ts) | RSS-лента для каждой локали, её путь и `escapeXml` |
| [src/app/sitemap.ts](../src/app/sitemap.ts), [src/app/robots.ts](../src/app/robots.ts) | sitemap и robots |
| [src/app/[locale]/layout.tsx](../src/app/[locale]/layout.tsx) | `metadataBase`, шаблон title |

Примеры вывода и замеры ниже сняты с production-сборки (Next.js 16.5.3, next-intl 4.17.5) с `SITE_URL=https://example.com`.

## Один origin: `SITE_URL`

Все абсолютные URL строятся от одной константы в [site.ts](../src/shared/config/site.ts):

```ts
function resolveSiteUrl(): URL {
  if (process.env.SITE_URL) {
    const url = new URL(process.env.SITE_URL)
    // absoluteUrl() would drop a path from canonical and sitemap, metadataBase
    // would keep it in og:image.
    if (url.pathname !== '/') throw new Error(`SITE_URL must have no path, got "${process.env.SITE_URL}"`)
    return url
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
  }
  return new URL('http://localhost:3000')
}
```

Хост запроса для этого не годится. За reverse proxy, на preview и staging он не совпадает с каноническим, а canonical, hreflang, sitemap и robots должны называть один и тот же адрес. Google к тому же требует для hreflang полные URL со схемой: «Alternate URLs must be fully-qualified».

Что учесть:

- **Переменная нужна и при сборке, и при запуске.** Пререндеренные страницы, sitemap и robots получают значение при сборке. Но всё, что Next.js рендерит на работающем сервере, читает `SITE_URL` из его окружения: страница после `revalidatePath` или `revalidateTag`, slug вне `generateStaticParams`, страница с кириллическим slug ([11-dynamic-routes.md](./11-dynamic-routes.md#кириллица-в-slug)). Проверено: сборка с `SITE_URL`, `next start` без него — после ревалидации canonical страницы и URL в sitemap стали `http://localhost:3000/…`. В Docker это значит `ARG` для сборки и `ENV` для запуска.
- После смены `SITE_URL` проект нужно пересобрать.
- Задай `SITE_URL` во всех окружениях, где адрес отличается от production-домена Vercel: preview, staging, self-hosted. Если его нет, на Vercel URL укажут на production-домен, а вне Vercel — на `http://localhost:3000`.
- e2e сравнивают URL с тем `SITE_URL`, с которым собрана сборка (см. [README](../README.md)).

`metadataBase: SITE_URL` в layout нужен для **относительных** URL в metadata: Next.js достраивает их до абсолютных. `buildPageMetadata` отдаёт только абсолютные, их строит `absoluteUrl()`. Относительной остаётся og:image из file convention, её наследует страница без своей metadata. Без `metadataBase` сборка не падает: Next.js берёт для такой картинки запасной origin ([документация](https://nextjs.org/docs/app/api-reference/functions/generate-metadata#metadatabase): «Without it, social images use a fallback origin and can produce a warning»). Вне Vercel это `http://localhost:3000`, и в выводе сборки есть только предупреждение «metadataBase property in metadata export is not set…». На Vercel берётся адрес preview-деплоя или production-домен, без предупреждения. og:image такой страницы становится `http://localhost:3000/ru/opengraph-image`, так что пропажу легко не заметить.

## Title: шаблон в layout, заголовок на странице

Layout задаёт `metadataBase`, шаблон заголовка и описание по умолчанию. `openGraph` и `twitter` в нём нет, почему — [ниже](#почему-хелпер-а-не-metadata-в-layout).

```ts
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('site')
  return {
    // Resolves relative URLs in metadata against the canonical origin, not the
    // request host: og:image of a page without buildPageMetadata.
    metadataBase: SITE_URL,
    title: { default: t('name'), template: `%s | ${t('name')}` },
    description: t('description'),
  }
}
```

Страница отдаёт только свой `title`, а Next.js подставляет его в шаблон. На `/ru/contact` получается «Связаться с нами | Шаблон next-intl», это проверяет e2e. К главной шаблон не применяется, и её заголовок — просто имя сайта: `title.template` действует только на вложенные сегменты, а главная лежит в том же `[locale]/`, что и layout.

**Явная локаль в `generateMetadata` не нужна.** Это серверный код под root layout `[locale]`. `request.ts` читает локаль через `next/root-params`, поэтому `getTranslations('about')` и `getLocale()` работают без аргументов. Явная локаль нужна там, где root params недоступны: в OG-картинке и RSS-ленте (см. ниже), Server Actions и других Route Handlers ([02-app-router.md](./02-app-router.md)).

## `buildPageMetadata`: metadata страницы одним вызовом

Каждая страница собирает metadata одним хелпером, например [about/page.tsx](../src/app/[locale]/about/page.tsx):

```ts
export async function generateMetadata() {
  const t = await getTranslations('about')
  return buildPageMetadata({
    href: '/about',
    title: t('seo.title'),
    description: t('seo.description'),
  })
}
```

### Почему хелпер, а не metadata в layout

Next.js сливает metadata сегментов **поверхностно**: ключ верхнего уровня, заданный страницей, целиком заменяет такой же ключ из layout ([документация](https://nextjs.org/docs/app/api-reference/functions/generate-metadata#merging)). С `openGraph` отсюда две ловушки:

1. Страница не задала `openGraph` и унаследовала объект layout. Если og:title лежит в layout, он у всех страниц один: `/about` с `<title>About | …</title>` отдаёт `og:title` главной.
2. Страница задала свой `openGraph`, пусть даже только ради og:title. Тогда объект layout пропадает весь: `og:locale`, `og:locale:alternate`, `siteName` и картинка из file convention.

Поэтому `openGraph` и `twitter` в layout не задаются, а [`buildPageMetadata`](../src/shared/seo/metadata.ts) каждый раз собирает полный набор:

```ts
  // Resolved from next/root-params via src/shared/i18n/request.ts.
  const locale = await getLocale()
  const t = await getTranslations('site')
  const pageLocale = contentLocale ?? locale
  const { canonical, languages } = buildAlternates(pageLocale, href)
  const image = { url: absoluteUrl(ogImagePath(locale)), ...OG_IMAGE_SIZE, alt: t('name') }

  return {
    title,
    description,
    alternates: { canonical, ...(pageLocale === locale && { languages }) },
    openGraph: {
      type: 'website',
      siteName: t('name'),
      url: canonical,
      title,
      description,
      locale: OG_LOCALE[pageLocale],
      alternateLocale: routing.locales
        .filter((other) => other !== pageLocale && languages[other])
        .map((other) => OG_LOCALE[other]),
      images: [image],
    },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
    ...(noindex && { robots: { index: false, follow: true } }),
  }
```

| Параметр | Что передавать |
|---|---|
| `href` | внутренний путь без префикса локали и до маппинга `pathnames`: `'/about'`. Если путь зависит от языка или страница есть не во всех локалях — карта: `{ en: '/blog/hello-world', uk: '/blog/pryvit-svit' }` |
| `contentLocale` | язык текста, если он не совпадает с локалью URL: непереведённый пост на языке оригинала |
| `title`, `description` | уже переведённые строки. `title` попадает в `<title>` через шаблон и в og/twitter как есть |
| `noindex` | убрать страницу из индекса (демо) |

Локаль хелпер получает сам через `getLocale()`.

**`contentLocale`: страница без перевода.** `/uk/blog/i18n-best-practices` показывает английский текст в украинском интерфейсе. Для Google это дубль оригинала: «Localized versions of a page are only considered duplicates if the main content of the page remains untranslated». Поэтому с `contentLocale: 'en'` canonical ведёт на `/blog/i18n-best-practices`, hreflang у страницы нет, а `og:locale` равен `en_US`. Сама страница отвечает 200 и открыта для чтения; откуда берётся `contentLocale`, показано в [11-dynamic-routes.md](./11-dynamic-routes.md#пост-переведён-не-на-все-языки).

Что из этого следует:

- Новое OG-поле для всех страниц (`type: 'article'` и `publishedTime` для постов, другая картинка) добавляй в хелпер, а не в layout. В layout оно потеряется на первой же странице со своим `openGraph`.
- Страница без `generateMetadata` получит из layout title по умолчанию и description. Из file convention `[locale]/opengraph-image.tsx` она унаследует og:image, а Next.js добавит og:title и og:description, равные этим title и description. canonical, hreflang, og:url, og:locale и og:site_name у неё не будет. Проверено на пробной странице без metadata.

## canonical, hreflang и `x-default`

URL всех локалей считает [alternates.ts](../src/shared/seo/alternates.ts):

```ts
export type LocalizedHref = string | Partial<Record<Locale, string>>

export function buildLanguageUrls(
  href: LocalizedHref
): Partial<Record<Locale | 'x-default', string>> {
  const urls: Partial<Record<Locale | 'x-default', string>> = {}
  for (const locale of routing.locales) {
    const localeHref = typeof href === 'string' ? href : href[locale]
    if (localeHref) urls[locale] = absoluteUrl(localizePath(locale, localeHref))
  }
  const fallback = urls[routing.defaultLocale]
  return fallback ? { ...urls, 'x-default': fallback } : urls
}

/** `alternates` for Metadata: self-referencing canonical + hreflang for all language versions. */
export function buildAlternates(locale: Locale, href: LocalizedHref) {
  const languages = buildLanguageUrls(href)
  return { canonical: languages[locale], languages }
}
```

- **`LocalizedHref` — строка или карта.** Строка годится, когда внутренний путь один на все языки. Карту передаёт страница, у которой путь у каждого языка свой (slug из CMS) или которая есть не везде. Локали без записи в карте не попадают ни в hreflang, ни в sitemap, и ссылок на 404 не появляется. Нет записи для дефолтной локали — нет и `x-default`.
- **`localizePath` применяет маппинг `pathnames`**: `/about` превращается в `/ru/o-nas`. Склейка вручную, `/${locale}${href}`, дала бы `/ru/about`, а этот URL proxy редиректит на `/ru/o-nas` (проверяет e2e). Строковый `href` пропускается в `getPathname` через каст `as never` внутри `localizePath`, тем же компромиссом, что и в `@/shared/ui/Link`. Query и hash переносятся: `/about?tab=1#team` превращается в `/ru/o-nas?tab=1#team`. Подробности в [06-navigation.md](./06-navigation.md#localizepath--путь-строкой-вне-jsx).
- **canonical ссылается на саму страницу.** Каждая языковая версия каноническая для себя, на английскую её не направляют: переводы для Google не дубли. Исключение — страница, текст которой не переведён (`contentLocale` выше).
- **`x-default` совпадает с URL дефолтной локали.** По Google это вариант, который «is used when no other language/region matches the user's browser setting». В шаблоне это URL без префикса. С `localeDetection: true` proxy уводит с него посетителя, у которого cookie или `Accept-Language` указывают на `ru`/`uk`, на его язык ([08-pathnames.md](./08-pathnames.md#localedetection)).
- **Набор один на все каналы.** `buildLanguageUrls` вызывают и metadata, и sitemap, поэтому URL в `<head>` и в `sitemap.xml` совпадают по построению. Разница одна: у главной `en` Next.js пишет в `<head>` `https://example.com` без завершающего слэша. Это тот же URL.

Что получается в `<head>` на `/ru/o-nas` (вывод сборки):

```html
<link rel="canonical" href="https://example.com/ru/o-nas"/>
<link rel="alternate" hrefLang="en" href="https://example.com/about"/>
<link rel="alternate" hrefLang="ru" href="https://example.com/ru/o-nas"/>
<link rel="alternate" hrefLang="uk" href="https://example.com/uk/pro-nas"/>
<link rel="alternate" hrefLang="x-default" href="https://example.com/about"/>
```

На `/about` и `/uk/pro-nas` набор `alternate` тот же, меняется только canonical.

Для чего hreflang: по документации Google он помогает «point users to the most appropriate version of your page by language or region». О влиянии на ранжирование на этой странице Google ничего не пишет.

### canonical уехал из `<head>`: страница читает `searchParams`

Ты сделал каталог с `?page=2` или фильтрами, открыл исходный код `/ru/catalog`, а canonical, hreflang и `<title>` стоят в `<body>`. У `/ru/o-nas` они на месте, в `<head>`.

Причина — `generateMetadata`, который читает `searchParams` или `cookies()`. Его ответ известен только во время запроса, поэтому Next.js сразу отдаёт оболочку страницы, а metadata дописывает следом. Параметров в адресе для этого не нужно, хватает самого чтения. В Chromium, Firefox и WebKit canonical так и остаётся в `<body>`.

Что получают разные User-Agent (Next.js 16.5.3):

| Кто | Где canonical и hreflang |
|---|---|
| Bingbot, YandexBot, DuckDuckBot, `facebookexternalhit`, Twitterbot, LinkedInBot, Slackbot, WhatsApp | в `<head>`, ответ ждёт `generateMetadata` |
| Googlebot, GPTBot, браузеры, `curl` | в `<body>` |
| `Google-InspectionTool` (проверка URL в Search Console) | в `<head>`, то есть не то, что получает сам Googlebot |

Источники расходятся. Google пишет, что canonical «is only accepted if it appears in the `<head>` section», Next.js — что Googlebot читает и дописанные теги. Что Google в итоге индексирует, не проверялось. Чтобы от этого не зависеть, есть три выхода:

1. **Номер страницы в пути**: `/blog/page/2` вместо `/blog?page=2`. Страница статическая, metadata в `<head>`, номер за концом списка отвечает 404. Бери для списков, которые должны быть в поиске. Код — в [11-dynamic-routes.md](./11-dynamic-routes.md#список-по-страницам-blogpage2).
2. **Не читай `searchParams` в `generateMetadata`**, только в самом списке под `<Suspense>`. Подходит для фильтров и сортировки: у `/ru/catalog?sort=old` будет canonical `/ru/catalog`. Для номеров страниц не подходит: `?page=2` получит canonical первой страницы. С `cookies()` поступай так же: имя посетителя в `<title>` поисковику не нужно.
3. **Добавь Googlebot к ботам, которые ждут metadata.** Документация Next.js этого не советует: по её словам, Googlebot прочитает теги и так. Цена — для Googlebot каждая страница сайта рендерится на каждый запрос, как сейчас для Bingbot. Посетители по-прежнему получают `x-nextjs-cache: HIT`.

   ```ts
   // example: next.config.ts
   import { HTML_LIMITED_BOT_UA_RE } from 'next/dist/shared/lib/router/utils/html-bots'

   // in nextConfig; the option replaces the default list, hence its source here
   htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|Googlebot`, 'i'),
   ```

   Путь импорта внутренний, проверяй его при обновлении Next.js.

**Не ставь `htmlLimitedBots: /.*/`**, хотя такой пример есть в документации Next.js. canonical вернётся в `<head>`, но на каждый запрос начнёт рендериться весь сайт и для всех посетителей: даже `/ru/o-nas` придёт с `Cache-Control: private, no-store` вместо `x-nextjs-cache: HIT`.

## Почему `alternateLinks: false`

Отдать hreflang можно тремя способами: HTTP-заголовком `Link`, тегами `<link>` в `<head>` и в sitemap. По умолчанию proxy next-intl добавляет заголовок `Link` к ответам, которые через него проходят. Google о сочетании способов: «While you can use all three methods at the same time, there's no benefit in Search».

Шаблон оставляет `<head>` и sitemap, а заголовок выключает в [routing.ts](../src/shared/i18n/routing.ts):

```ts
  // hreflang is emitted by page metadata and sitemap.xml with the canonical
  // SITE_URL (src/shared/seo). The proxy's `Link` header would duplicate it
  // using the request host, which differs behind reverse proxies/previews.
  alternateLinks: false,
```

Почему:

- Заголовок строится от хоста запроса: next-intl берёт `x-forwarded-host`, а если его нет — `host`. `<head>` и sitemap строятся от `SITE_URL`. За прокси, который не передаёт `x-forwarded-host`, `/ru/o-nas` получает заголовок со ссылками на `http://internal:3000/…`, а в `<head>` стоит `https://example.com/…`: два разных набора URL для одной страницы.
- Заголовок уходит и с ответами 404 (`/ru/foobar`). Ответы 4xx Google не индексирует («Google doesn't index URLs that return a 4xx status code»), так что вреда нет, но это шум.
- canonical всё равно нужен в `<head>`, поэтому основной канал естественно держать там же.

next-intl называет поводами для отключения страницы, которых нет в части локалей, и пути из CMS. Оба случая в шаблоне есть: у постов свой slug на каждый язык, а один пост не переведён. Если вернёшь заголовок (например, для страниц без своей metadata), проверь, что прокси передаёт правильный `x-forwarded-host`.

e2e проверяет, что в заголовке `Link` нет hreflang.

## sitemap.xml: свой `<url>` для каждой пары «страница × локаль»

Записи строит [sitemap.ts](../src/app/sitemap.ts):

```ts
function entriesFor(href: LocalizedHref): MetadataRoute.Sitemap {
  const languages = buildLanguageUrls(href)
  return routing.locales.flatMap((locale) => {
    const url = languages[locale]
    return url ? [{ url, alternates: { languages } }] : []
  })
}
```

Так требует Google: «Create a separate `<url>` element for each URL», и каждый элемент «lists every alternate version of the page, including itself». Примеры в документации Next.js и next-intl делают одну запись на страницу. Тогда `/ru/o-nas` и `/uk/pro-nas` попадают в sitemap только как `xhtml:link`, без собственного `<loc>`. Шаблон следует спецификации Google.

Две из трёх записей для `/about` (вывод сборки):

```xml
<url>
<loc>https://example.com/about</loc>
<xhtml:link rel="alternate" hreflang="en" href="https://example.com/about" />
<xhtml:link rel="alternate" hreflang="ru" href="https://example.com/ru/o-nas" />
<xhtml:link rel="alternate" hreflang="uk" href="https://example.com/uk/pro-nas" />
<xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/about" />
</url>
<url>
<loc>https://example.com/ru/o-nas</loc>
<xhtml:link rel="alternate" hreflang="en" href="https://example.com/about" />
<!-- …the same four links… -->
</url>
```

Что важно:

- В sitemap попадают только страницы, которые должны индексироваться: `STATIC_PAGES = ['/', '/about', '/blog', '/contact']` и посты из `getAllPosts()`. Демо исключены, у них `noindex`. Новую страницу добавь в `STATIC_PAGES` или закрой через `noindex`: e2e находит пререндеренную страницу, у которой нет ни того, ни другого.
- Посты передают карту путей (`entriesFor(getPostHrefs(post))`), поэтому у поста без украинского перевода нет ни украинского `<url>`, ни `hreflang="uk"`.
- `sitemap.ts` лежит в корне `app/`, вне `[locale]`. Путь с точкой matcher proxy пропускает, а локаль `localizePath` получает явно. `/sitemap.xml` пререндерится при сборке (`○`). Если посты приходят из CMS через `'use cache'` с тегом, `revalidateTag` обновляет и sitemap ([11-dynamic-routes.md](./11-dynamic-routes.md#много-постов)).
- `lastModified` не задан: у статических страниц нет дат изменения. Если даты есть (CMS), добавь их из данных. `new Date()` вместо даты ничего не говорит поисковику, а с Cache Components ещё и отключает пререндер: сборка помечает `/sitemap.xml` как `ƒ`, и каждый запрос получает новое `<lastmod>`. [Документация](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap) лечит это директивой `'use cache'` с `cacheLife`.
- Для большого сайта sitemap делят вложенными `sitemap.ts` в сегментах или через [`generateSitemaps`](https://nextjs.org/docs/app/api-reference/functions/generate-sitemaps). С `generateSitemaps` файлы лежат по адресам `/sitemap/<id>.xml`, а `/sitemap.xml` отвечает 404. Перечисли их в `robots.ts`: `sitemap` принимает массив.

## OpenGraph-картинка для каждой локали

[`src/app/[locale]/opengraph-image.tsx`](../src/app/[locale]/opengraph-image.tsx) рисует PNG 1200×630 с названием и описанием сайта на языке локали: `/en/opengraph-image`, `/ru/opengraph-image`, `/uk/opengraph-image`.

```tsx
// Pre-render the known locales; the notFound() below keeps unknown ones out.
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export default async function OpenGraphImage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) notFound()

  const t = await getTranslations({ locale, namespace: 'site' })
```

**Локаль берётся из `params`.** Metadata image routes ведут себя как Route Handlers, `next/root-params` в них недоступен. Поэтому локаль приходит из `params` и передаётся в `getTranslations({ locale, namespace })` явно. Неизвестную отсекает `notFound()`: `/xx/opengraph-image` отвечает 404, это проверяет e2e.

**Картинки пререндерятся при сборке**, и для этого нужны два условия. Проверяй по выводу `next build`: должно быть `● /ru/opengraph-image`, а не `ƒ /[locale]/opengraph-image`.

1. Собственный `generateStaticParams`. Тот, что в `[locale]/layout.tsx`, на картинку не распространяется.
2. `'use cache'` в функции, которая качает шрифт. Без неё с Cache Components картинка рендерится заново на каждый запрос.

**`alt`.** Экспорта `alt` у файла нет: он задаёт одну строку на все локали. Переведённый `og:image:alt` (`site.name`) задаёт `buildPageMetadata`.

**Длинное название.** Заголовок обрезается после третьей строки (`lineClamp`), четвёртая легла бы на описание. Многоточие тоже нужно передать в загрузчик шрифта, иначе вместо него будет пустой квадрат.

**Шрифт.** Дефолтный шрифт `next/og` — Geist Regular, в нём только начертание 400, кириллица есть. Заголовок картинки набран начертанием 600, ради него шаблон передаёт свой шрифт. Geist 600 берётся из Google Fonts с параметром `text=`, и Google отдаёт подмножество только с нужными глифами:

```ts
async function loadGoogleFont(family: string, text: string): Promise<ArrayBuffer> {
  // Without it the images aren't pre-rendered: the font would be fetched again
  // for every request of an image.
  'use cache'
  // The default lifetime is 15 minutes: the running server would download the
  // font again and redraw the image after it. 'max' is 30 days.
  cacheLife('max')
  const url = `https://fonts.googleapis.com/css2?family=${family}&text=${encodeURIComponent(text)}`
  const css = await fetch(url).then((res) => (res.ok ? res.text() : ''))
  const source = css.match(/src: url\((.+?)\) format\('(?:opentype|truetype)'\)/)?.[1]
  const font = source ? await fetch(source) : undefined
  if (!font?.ok) throw new Error(`Failed to load font ${family} for the OpenGraph image`)
  return font.arrayBuffer()
}
```

Сборке нужен доступ к fonts.googleapis.com, как и для `next/font/google` в layout. Если семейства нет или сеть закрыта, `loadGoogleFont` бросает ошибку, и сборка останавливается на `/[locale]/opengraph-image`. Собираешь без сети — положи `.ttf` в репозиторий и читай его через `fs.readFile` в той же функции. `'use cache'` нужен и тогда: без него маршрут картинки — `ƒ`.

Кеш шрифта не вечный. `cacheLife('max')` — это 30 дней, а без него срок всего 15 минут. Первый запрос картинки после этого срока запускает перегенерацию на работающем сервере, и шрифт скачивается снова. Если сети у сервера нет, он отдаёт прежнюю картинку (`x-nextjs-cache: STALE`) и пишет ошибку в лог.

**Другая письменность.** Нехватку глифов сборка сама не ловит. Google Fonts отвечает `400`, только если в шрифте нет ни одного символа текста, а пробел или латинское название бренда уже есть. Недостающее `next/og` молча берёт из другого шрифта обычным начертанием: в «Ελλάδα» на Geist 600 жирными будут только «λλ». Поэтому для новой письменности передай шрифт, в котором она есть, и посмотри на картинку глазами.

**Арабский, иврит, хинди и тайский.** `next/og` рисует их с ошибками (Next.js 16.5.3):

- Арабский текст роняет сборку с Geist, Noto Sans Arabic, Noto Kufi Arabic и Amiri: `lookupType: 5 - substFormat: 3 is not yet supported`. Рендерятся IBM Plex Sans Arabic, Cairo, Tajawal, Vazirmatn.
- `next/og` не поддерживает bidi. Слова арабской фразы идут слева направо, буквы ивритского слова стоят в обратном порядке, `direction: 'rtl'` ничего не меняет. Если разложить слова по flex-элементам с `row-reverse`, порядок становится верным, но промежутки выходят неровными и часть слов слипается (проверено на пяти арабских шрифтах).
- В хинди знаки гласных стоят не на своих местах и распадаются лигатуры, в тайском знак тона сливается с гласной под ним («ที่» выходит как «ที»). Ошибки `next/og` при этом не выдаёт (проверено с Noto Sans Devanagari и Noto Sans Thai).

Надёжный выход — готовый PNG для такой локали, скрипт для него — ниже. Положи картинку в `public/og/`, верни путь из `ogImagePath` и закрой для этой локали генерацию:

```ts
// example: src/shared/seo/og-image.ts
export const STATIC_OG_IMAGES: Partial<Record<Locale, string>> = { ar: '/og/ar.png' }

export function ogImagePath(locale: Locale): string {
  return STATIC_OG_IMAGES[locale] ?? `/${locale}/opengraph-image`
}
```

```ts
// example: src/app/[locale]/opengraph-image.tsx
export function generateStaticParams() {
  return routing.locales
    .filter((locale) => !STATIC_OG_IMAGES[locale])
    .map((locale) => ({ locale }))
}

// …and in the component:
if (!hasLocale(routing.locales, locale) || STATIC_OG_IMAGES[locale]) notFound()
```

Проверено на копии с локалью `ar`: сборка проходит, og:image и twitter:image страниц `/ar/*` ведут на `/og/ar.png`, `/ar/opengraph-image` отвечает 404. Остальное про RTL — в [10-faq.md](./10-faq.md).

**Скрипт для готовой картинки.** Chromium, который стоит в проекте ради e2e, рисует арабский, иврит, хинди и тайский правильно. Пусть он и сделает PNG:

```ts
// example: scripts/og-cards.mts — npx tsx scripts/og-cards.mts ar he
import { chromium } from '@playwright/test'
import type { Locale } from 'next-intl'

import { TEXT_DIRECTION } from '../src/shared/config/locales'
import { loadMessages } from '../src/shared/i18n/load-messages'
import { escapeXml } from '../src/shared/seo/feed'
import { OG_IMAGE_SIZE } from '../src/shared/seo/og-image'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: OG_IMAGE_SIZE })

for (const locale of process.argv.slice(2) as Locale[]) {
  const { site } = await loadMessages(locale)
  await page.setContent(`
    <html lang="${locale}" dir="${TEXT_DIRECTION[locale]}">
      <style>
        body { display: flex; flex-direction: column; justify-content: center; box-sizing: border-box;
               height: 100vh; margin: 0; padding: 80px; background: #0f172a; color: #f8fafc; font-family: system-ui }
        h1 { margin: 0; font-size: 72px; font-weight: 600 }
        p { margin: 24px 0 0; font-size: 36px; color: #cbd5e1 }
      </style>
      <h1>${escapeXml(site.name)}</h1>
      <p>${escapeXml(site.description)}</p>
    </html>`)
  await page.screenshot({ path: `public/og/${locale}.png` })
}

await browser.close()
```

Запускай его у себя и коммить PNG, в CI не выноси: скрипт берёт системные шрифты, а в CI нужного может не быть. Расширение `.mts` не меняй: в `.ts` этот `await` на верхнем уровне `tsx` не примет. Проверено на macOS: карточки `ar`, `he`, `hi` и `th` верные. Поменял `site.name` или `site.description` — запусти скрипт снова.

**Почему ссылка на картинку прописана явно.** File convention добавляет og:image сегменту `[locale]`, и вложенные страницы его наследуют. Но только пока страница не задаёт свой `openGraph`, а `buildPageMetadata` задаёт его всегда (ради og:title). Поэтому путь указан явно в [og-image.ts](../src/shared/seo/og-image.ts):

```ts
export function ogImagePath(locale: Locale): string {
  return `/${locale}/opengraph-image`
}
```

Абсолютным его делает `absoluteUrl`: `<meta property="og:image" content="https://example.com/ru/opengraph-image"/>`. `twitter:image` указывает на ту же картинку.

**Исключение из matcher.** Путь картинки всегда с префиксом, даже у `en`. При `localePrefix: 'as-needed'` proxy редиректил бы `/en/opengraph-image` на URL без префикса. Краулер получил бы редирект вместо картинки, а с `Accept-Language: ru` ещё и второй: `/opengraph-image` уводит его на `/ru/opengraph-image`. Поэтому matcher в [proxy.ts](../src/proxy.ts) эти пути пропускает. Исключение привязано к целому сегменту: пост `/blog/opengraph-image-tips` proxy обрабатывает, а `/en/opengraph-image` и `/ru/blog/hello-world/opengraph-image` — нет. Для исключённых путей не работает никакая логика proxy, в том числе auth и CSP, если ты их туда добавишь ([01-setup.md](./01-setup.md#matcher-что-важно-знать)).

e2e проверяет, что `/en/opengraph-image` отвечает 200 без редиректа, а `/xx/opengraph-image` — 404. og:image страницы `/uk/blog/pryvit-svit` должен вести на `/uk/opengraph-image` и отдавать `image/png`.

**`og:locale`.** [`OG_LOCALE`](../src/shared/seo/og-locale.ts) переводит код локали в формат `language_TERRITORY`: `en_US`, `ru_RU`, `uk_UA`. Тип у него `Record<Locale, string>`, поэтому пропущенная локаль — ошибка компиляции.

## RSS-лента для каждой локали

У блога три ленты: `/en/blog/rss.xml`, `/ru/blog/rss.xml`, `/uk/blog/rss.xml`. Это обычный Route Handler [blog/rss.xml/route.ts](../src/app/[locale]/blog/rss.xml/route.ts) и образец для любого локализованного файла: ICS, PDF, JSON для мобильного приложения.

- **Локаль и `generateStaticParams`** — как у любого Route Handler: из `params` с проверкой `hasLocale` и со своим списком локалей. Код и причины — в [12-server-actions.md](./12-server-actions.md#route-handlers).
- **Путь всегда с префиксом**, даже у `en`: matcher пропускает пути с точкой мимо proxy, и `/blog/rss.xml` никто не перепишет в `/en/blog/rss.xml` — там 404. Поэтому путь строит [`blogFeedPath`](../src/shared/seo/feed.ts), а не `localizePath`.
- **Только переведённые посты** (`getPosts(locale)`) и те же URL, что в canonical.
- **Значения экранируются** (`escapeXml` в [feed.ts](../src/shared/seo/feed.ts)): `&` или `<` в заголовке из CMS сломали бы XML. Управляющие символы функция удаляет: в XML 1.0 их нельзя записать никак, и одна вертикальная табуляция, вставленная из Word, делает нечитаемой всю ленту.

Читалки находят ленту по тегу `<link rel="alternate" type="application/rss+xml">` на странице блога. Next.js сливает metadata поверхностно, поэтому `types` добавляется к результату `buildPageMetadata`, а не вместо него ([blog/page.tsx](../src/app/[locale]/blog/page.tsx)):

```ts
  const types = { 'application/rss+xml': [{ url: absoluteUrl(blogFeedPath(locale)), title: t('title') }] }
  return { ...metadata, alternates: { ...metadata.alternates, types } }
```

## Web app manifest для каждой локали

В шаблоне манифеста нет. Файловая конвенция `app/manifest.ts` работает только в корне `app/` и даёт один язык на всех. Если приложение устанавливают на телефон, имя на домашнем экране должно быть на языке пользователя. Рецепт — тот же Route Handler, что и у RSS:

```ts
// example: src/app/[locale]/manifest.webmanifest/route.ts
import type { MetadataRoute } from 'next'
import { notFound } from 'next/navigation'
import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'

import { TEXT_DIRECTION } from '@/shared/config/locales'
import { routing } from '@/shared/i18n/routing'

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export async function GET(
  _request: Request,
  { params }: RouteContext<'/[locale]/manifest.webmanifest'>
) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) notFound()

  const t = await getTranslations({ locale, namespace: 'site' })
  const manifest: MetadataRoute.Manifest = {
    id: '/',
    name: t('name'),
    description: t('description'),
    lang: locale,
    dir: TEXT_DIRECTION[locale],
    // Prefixed for the default locale too: a bare / opens in the browser's language.
    start_url: `/${locale}`,
    display: 'standalone',
    icons: [{ src: '/favicon.ico', sizes: 'any', type: 'image/x-icon' }],
  }
  return Response.json(manifest, { headers: { 'Content-Type': 'application/manifest+json' } })
}
```

```ts
// example: generateMetadata in src/app/[locale]/layout.tsx
manifest: `/${await getLocale()}/manifest.webmanifest`,
```

Проверено: три манифеста пререндерятся (`●`), на `/ru/o-nas` стоит `<link rel="manifest" href="/ru/manifest.webmanifest">`, Chromium читает его без ошибок и берёт имя «Шаблон next-intl». `id` общий на все языки, поэтому сайт остаётся одним приложением. Иконки замени на свои, 192×192 и 512×512. Установка на устройство не проверялась.

## `noindex` для демо-страниц

Демо-страницы передают `noindex: true`, например [demo/formats/page.tsx](../src/app/[locale]/demo/formats/page.tsx):

```ts
  return buildPageMetadata({
    href: '/demo/formats',
    title: t('title'),
    description: t('intro'),
    noindex: true,
  })
```

В `<head>` получается `<meta name="robots" content="noindex, follow"/>`. `nofollow` нет, поэтому по ссылкам со страницы Google может находить другие страницы: «Google may use the links on the page to discover those linked pages».

- Демо нет в sitemap: sitemap перечисляет только то, что должно индексироваться.
- В `robots.txt` демо **не** закрыты, и это сделано намеренно. Google видит `noindex`, только если может загрузить страницу: «For the noindex rule to be effective, the page or resource must not be blocked by a robots.txt file».
- 404-ответы получают `noindex` от самого Next.js, см. [09-error-pages.md](./09-error-pages.md).

## JSON-LD

На `/about` есть структурированные данные с языком страницы ([about/page.tsx](../src/app/[locale]/about/page.tsx)):

```tsx
      <script
        type="application/ld+json"
        // Escape `<` so a `</script>` inside any string value (e.g. a future
        // CMS-sourced translation) can't break out of the JSON-LD block.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
        }}
      />
```

- `inLanguage: locale` берётся из `getLocale()`, `name` и `description` — переведённые строки.
- `JSON.stringify` не экранирует HTML. Строка с `</script>`, например перевод из CMS, закрыла бы тег, и после него можно было бы внедрить разметку. Замена `<` на `\u003c` — способ из [документации Next.js](https://nextjs.org/docs/app/guides/json-ld).
- JSON-LD рендерится тегом `<script>` в странице, а не через metadata. Так рекомендует Next.js.

## robots.txt

Один [robots.ts](../src/app/robots.ts) на весь сайт:

```ts
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/' }],
    sitemap: absoluteUrl('/sitemap.xml'),
  }
}
```

`robots.txt` живёт в корне origin, а не в каждой локали. На него приходится один sitemap для всех языков, связи между которыми задаёт hreflang внутри. Вывод:

```
User-Agent: *
Allow: /

Sitemap: https://example.com/sitemap.xml
```

Закрывать preview от индексации шаблон не умеет. Если нужно, правило можно сделать зависимым от окружения:

```ts
// example: not in the template
rules: process.env.VERCEL_ENV === 'production'
  ? [{ userAgent: '*', allow: '/' }]
  : [{ userAgent: '*', disallow: '/' }],
```

## Как перенести в свой проект

1. Возьми [site.ts](../src/shared/config/site.ts) и задай `SITE_URL` во всех окружениях — и для сборки, и для запуска.
2. Добавь `localizePath` в свой `navigation.ts` ([06-navigation.md](./06-navigation.md#localizepath--путь-строкой-вне-jsx)) вместе с `splitHref` из [src/shared/lib/href.ts](../src/shared/lib/href.ts) (query строкой требует next-intl 4.16+) и скопируй `src/shared/seo/*`.
3. В root layout `[locale]` задай `metadataBase` и шаблон title. `openGraph` и `twitter` в layout не задавай.
4. В каждой странице сделай `generateMetadata` → `buildPageMetadata({ href, title, description })`. Утилитарным страницам передавай `noindex: true`.
5. Перенеси `sitemap.ts` и `robots.ts`, впиши в `STATIC_PAGES` свои индексируемые страницы и добавь динамический контент.
6. Перенеси `opengraph-image.tsx` вместе с его `generateStaticParams` и `'use cache'`, иначе картинка будет рендериться на каждый запрос. Без Cache Components директиву убери, а `/xx/opengraph-image` можно закрыть ещё и экспортом `dynamicParams = false`. Исключи `opengraph-image` из matcher proxy с привязкой к сегменту и выбери шрифт под свои письменности. Если сборка идёт без доступа к Google Fonts, используй локальный файл шрифта.
7. Поставь `alternateLinks: false`, если hreflang у тебя отдают metadata и sitemap.
8. Есть блог или новости — перенеси `blog/rss.xml/route.ts` и `feed.ts`.
9. Перенеси проверки из [tests/e2e/seo.spec.ts](../tests/e2e/seo.spec.ts), [tests/e2e/blog.spec.ts](../tests/e2e/blog.spec.ts) и [tests/unit/proxy-matcher.test.ts](../tests/unit/proxy-matcher.test.ts).

## Проверка

[tests/e2e/seo.spec.ts](../tests/e2e/seo.spec.ts) на production-сборке проверяет:

- canonical и hreflang всех локалей с `x-default` на `/ru/o-nas`;
- свои description, og:title, og:site_name, og:locale, og:url, twitter:card у поста, og:image своей локали (`/uk/opengraph-image`), который отвечает 200 и `image/png`;
- `/en/opengraph-image` без редиректа, `/xx/opengraph-image` — 404, картинка и RSS отдаются из пререндера;
- шаблон title, `inLanguage` в JSON-LD;
- `noindex` у всех демо-страниц и его отсутствие на `/about`;
- `<loc>` для каждой локали в sitemap, `x-default`, отсутствие `/demo/`;
- каждый URL из sitemap: 200 без редиректа, canonical на себя, те же hreflang, что в sitemap;
- каждая страница сборки без `noindex` есть в sitemap;
- `Sitemap:` и отсутствие `Disallow` в `robots.txt`, отсутствие hreflang в заголовке `Link`.

[tests/e2e/blog.spec.ts](../tests/e2e/blog.spec.ts) проверяет SEO постов: hreflang и canonical со своим slug каждого языка, canonical непереведённого поста и его отсутствие в sitemap, RSS-ленту каждой локали (ссылки, даты, порядок) и ссылку на неё. [tests/unit/feed.test.ts](../tests/unit/feed.test.ts) — экранирование в RSS.

[tests/unit/proxy-matcher.test.ts](../tests/unit/proxy-matcher.test.ts) без сборки проверяет, какие пути matcher отдаёт proxy, а какие пропускает.

Как запускать и как устроен CI — в [14-testing.md](./14-testing.md).
