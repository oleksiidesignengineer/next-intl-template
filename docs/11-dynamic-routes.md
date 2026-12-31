# Динамические роуты: `/blog/[slug]`

Блог показывает три ситуации, которые встречаются почти на любом многоязычном сайте с CMS:

| Пост | Что в нём показано | URL |
|---|---|---|
| `hello-world` | свой slug у каждого языка, один из них кириллицей | `/blog/hello-world`, `/ru/blog/привет-мир`, `/uk/blog/pryvit-svit` |
| `next-intl-tips` | один slug на все языки | `/blog/next-intl-tips`, `/ru/blog/next-intl-tips`, `/uk/blog/next-intl-tips` |
| `i18n-best-practices` | нет перевода на украинский | `/blog/i18n-best-practices`, `/ru/blog/i18n-best-practices`; `/uk/blog/i18n-best-practices` показывает оригинал |

Файлы:
- [src/entities/post/](../src/entities/post/index.ts) — данные;
- [src/app/[locale]/blog/page.tsx](../src/app/[locale]/blog/page.tsx) — список постов;
- [src/app/[locale]/blog/[slug]/page.tsx](../src/app/[locale]/blog/[slug]/page.tsx) — пост;
- [tests/e2e/blog.spec.ts](../tests/e2e/blog.spec.ts) — проверки всего, что описано ниже для шаблона.

Как локаль попадает в серверный код, описано в [02-app-router.md](./02-app-router.md). Навигация — в [06-navigation.md](./06-navigation.md). Замеры сделаны на `next start`, Next.js 16.5.3 и next-intl 4.17.5, с Cache Components.

## Данные: `src/entities/post`

```ts
export type BlogPost = {
  publishedAt: string // ISO date string
  /** Language the post was written in: shown where a translation is missing. */
  originalLocale: Locale
  /** Only the languages the post exists in, each with its own slug. */
  translations: Partial<Record<Locale, BlogPostTranslation>>
}
```

Slug лежит внутри перевода, а `translations` — `Partial`: перевода может не быть. Страницы работают не с этим типом, а с `LocalizedPost` — постом глазами одной локали. В нём уже есть тексты, готовый `href`, `contentLocale` (язык текстов) и `hrefs` со ссылками на все языковые версии. Так обычно отвечает и CMS, когда спрашиваешь у неё конкретный язык. Оба типа — в [model/types.ts](../src/entities/post/model/types.ts).

[api/posts.ts](../src/entities/post/api/posts.ts) экспортирует:

| Функция | Кому нужна |
|---|---|
| `getPosts(locale)` | списку и RSS: только переведённые посты |
| `findPost(locale, slug)` | странице поста: ищет сначала slug своей локали, потом любой другой |
| `getSlugs(locale)` | `generateStaticParams`: slug каждого поста на этом языке, у непереведённого — slug оригинала |
| `getAllPosts()`, `getPostHrefs(post)` | sitemap |

Данные захардкожены. Как заменить их на CMS, показано [ниже](#много-постов). Импорт — только через барель `@/entities/post` (правило FSD, см. [FSD_GUIDE.md](./FSD_GUIDE.md)).

## `generateStaticParams`: каждой локали — свои slug

```tsx
export async function generateStaticParams() {
  return getSlugs(await getLocale()).map((slug) => ({ slug }))
}
```

Локали перечисляет `generateStaticParams` корневого layout, Next.js вызывает дочернюю функцию для каждой: 3 локали × 3 поста = 9 пререндеренных страниц. Возвращать `locale` из дочерней функции не нужно. Локаль есть и в аргументе `params`, но там это `string`: клиенту CMS, который ждёт `Locale`, удобнее `getLocale()`.

Чужой slug на страницу тоже приходит. Русский браузер открывает присланную английскую ссылку `/blog/hello-world`, proxy по `Accept-Language` уводит его на `/ru/blog/hello-world`. То же с переключателем языка: он сохраняет текущий slug. В сборке такого адреса нет, сервер рендерит его при первом запросе, и страница [редиректит на свой slug](#чужой-slug-редирект-на-свой). Поэтому `findPost` ищет slug среди всех языков, иначе рабочая ссылка заканчивалась бы 404.

Редиректы можно было бы и пререндерить, вернув каждой локали slug всех языков. Не делай так: сборка растёт как посты × языки × языки. Замер на 20 языках и 50 постах: 20 314 страниц и 1,6 ГБ, а со своими slug — 1 222 страницы и 179 МБ. У короткого списка два следствия:

- чужой slug рендерит работающий сервер, и CMS в этот момент должна отвечать;
- там, где по запросу ничего не рендерится (`output: 'export'`, `dynamicParams = false`), чужой slug — это 404. В таком проекте нужен [список slug всех языков](#если-у-тебя-нет-cache-components).

Slug разных постов не должны совпадать между языками. Иначе по чужой ссылке может открыться не тот пост.

### Пустой список останавливает сборку

С Cache Components `generateStaticParams` обязан вернуть хотя бы один элемент для каждой локали. Если CMS пуста, сборка падает: «When using Cache Components, all `generateStaticParams` functions must return at least one result». На этот случай верни заглушку, например `[{ slug: '_' }]`: она пререндерится как 404 и больше ничему не мешает.

## Страница

```tsx
export default async function BlogPostPage({ params }: Props) {
  const slug = await getSlug(params)
  const locale = await getLocale()
  const post = findPost(locale, slug)
  if (!post) notFound()
  // Slug of another language → the slug of this one.
  if (post.slug !== slug) redirect({ href: internalHref(post.href), locale })
```

- **`type Props = PageProps<'/[locale]/blog/[slug]'>`.** Глобальный хелпер, Next.js генерирует его при `next dev`, `next build` и `next typegen`. Из `params` страница читает только `slug`.
- **Локаль — из `getLocale()`, а не из `params`.** Она возвращает union `Locale`, а `params.locale` — это `string`, и сужать его пришлось бы вручную.
- **`internalHref`** нужен, потому что `redirect` принимает только маршруты из `pathnames`, а `/blog/[slug]` среди них нет ([06-navigation.md](./06-navigation.md#redirect-и-permanentredirect)).
- **`t('publishedOn', { date: new Date(post.publishedAt) })`** — сообщение `Published on {date, date, long}`. Стиль `long` здесь — глобальный формат из [formats.ts](../src/shared/i18n/formats.ts). На `/blog/hello-world` выходит «Published on April 12, 2026». Подробнее в [05-formatting.md](./05-formatting.md).

### Кириллица в slug

Next.js передаёт сегмент в `params` закодированным: `%D0%BF%D1%80%D0%B8…` вместо `привет-мир`. Поиск по такой строке пост не находит. Сборка при этом не падает: страница пререндерится как 404, а sitemap и hreflang на неё ссылаются. Поэтому страница и `generateMetadata` берут slug через `getSlug`, который его раскодирует.

Правила для не-ASCII slug:

- **Из `generateStaticParams` возвращай slug как есть.** С закодированным значением пререндерится 404.
- **В `href` кодируй** (`encodeURIComponent`, в шаблоне это делает `postHref`). `<a>` переживёт и сырую кириллицу, а `redirect` — нет: 500, `ERR_INVALID_CHAR` в заголовке `Location`.
- **Раскодируй с `try/catch`.** При рендере по запросу Next.js передаёт одно и то же значение то закодированным, то уже раскодированным. На `/blog/100%25` голый `decodeURIComponent('100%')` бросает `URIError`, и вместо 404 получается 500:

  ```ts
  async function getSlug(params: Props['params']) {
    const { slug } = await params
    try {
      return decodeURIComponent(slug)
    } catch {
      return slug
    }
  }
  ```
- **Держи кириллический slug короче 40 букв.** В имени файла кеша буква занимает 6 байт, предел имени — 255. Страница с более длинным slug открывается, но на диск не попадает: в логе `ENAMETOOLONG`, после каждого перезапуска она рендерится заново.
- **Храни slug в NFC** (`slug.normalize('NFC')` при сохранении). `й` и `ї` бывают одним символом или буквой со знаком: на вид адреса одинаковы, а второй отвечает 404.
- **Точка в slug (`v1.2`)** у дефолтной локали даёт 404, хотя список и sitemap на пост ссылаются. Нужна запись в matcher ([01-setup.md](./01-setup.md#matcher-что-важно-знать)).
- **Первый запрос после деплоя рендерит страницу заново.** Так на Next.js 16.5.3 с `partialPrefetching: true`: сборка кладёт страницу под именем `привет-мир`, а сервер ищет закодированный ключ и получает `x-nextjs-cache: MISS`, дальше `HIT`. Для посетителя разницы нет, но работающему серверу нужны и CMS, и `SITE_URL`: без неё canonical такой страницы указывает на `http://localhost:3000` ([07-metadata-seo.md](./07-metadata-seo.md#один-origin-site_url)). С `partialPrefetching: false` или без Cache Components сразу приходит `HIT`. Транслит в slug (`pryvit-svit`) снимает всё, кроме `try/catch`.

### Чужой slug: редирект на свой

`/ru/blog/hello-world` отвечает 307 на `/ru/blog/привет-мир`. Так заканчивается и путь русского браузера по английской ссылке, и смена языка на странице поста: `LangSwitcher` меняет только локаль, остальное делает страница. Первый запрос такого адреса сервер рендерит, дальше редирект отдаётся из кеша.

За это платишь четырежды:

- при смене языка один лишний запрос;
- пока он идёт, на месте статьи пусто: шапка уже на новом языке, а `<main>` пустой (≈300 мс при задержке сети 300 мс);
- теряется query: `/ru/blog/hello-world?utm=1` приходит на пост без `utm`;
- 307 кешируется вместе со страницей (`s-maxage` на год для захардкоженных данных). Сменил slug в CMS — ревалидируй, иначе старый адрес ведёт на старую цель. Прежний slug своего языка после переименования — уже неизвестный slug, то есть 404; редирект с него нужен отдельно.

**Альтернатива: готовые адреса для переключателя.** Страница отдаёт карту путей через клиентский контекст, `LangSwitcher` берёт путь оттуда. Лишнего запроса и пустой статьи нет, query сохраняется. Редирект чужого slug всё равно нужен: ссылку, которую перенаправил proxy, переключатель не исправит, а его собственные ссылки до гидрации и без JavaScript ведут на текущий slug. Поэтому в шаблоне только редирект.

```tsx
// example: src/features/locale-switch/model/locale-hrefs.tsx
'use client'

import type { Locale } from 'next-intl'
import { type ReactNode, createContext, useContext, useEffect, useMemo, useState } from 'react'

type LocaleHrefs = Partial<Record<Locale, string>>

const LocaleHrefsContext = createContext<{
  hrefs: LocaleHrefs | null
  setHrefs: (hrefs: LocaleHrefs | null) => void
}>({ hrefs: null, setHrefs: () => {} })

/** Wraps the header and the page in [locale]/layout.tsx. */
export function LocaleHrefsProvider({ children }: { children: ReactNode }) {
  const [hrefs, setHrefs] = useState<LocaleHrefs | null>(null)
  const value = useMemo(() => ({ hrefs, setHrefs }), [hrefs])
  return <LocaleHrefsContext value={value}>{children}</LocaleHrefsContext>
}

/** Rendered by a page whose slug differs per locale. */
export function PageLocaleHrefs({ hrefs }: { hrefs: LocaleHrefs }) {
  const { setHrefs } = useContext(LocaleHrefsContext)
  useEffect(() => {
    setHrefs(hrefs)
    return () => setHrefs(null)
  }, [hrefs, setHrefs])
  return null
}

export const useLocaleHrefs = () => useContext(LocaleHrefsContext).hrefs
```

```tsx
// example: in LangSwitcher, with `const hrefs = useLocaleHrefs()` above
{options.map(({ locale, name }) => {
  const href = hrefs?.[locale]
  const target = href ? { pathname: href } : { pathname, params }
  return (
    <li key={locale}>
      <Link
        href={target as never}
        // …the other props as in the template
        onClick={(event) => {
          // …as in the template, only the transition differs
          startTransition(() => {
            router.replace({ ...target, query } as never, { locale })
          })
        }}
      >
        {name}
      </Link>
    </li>
  )
})}
```

Провайдер оборачивает `<SiteHeader />` и `<main>` в layout, страница поста рендерит `<PageLocaleHrefs hrefs={post.hrefs} />`. `LocaleHrefsProvider` и `PageLocaleHrefs` экспортируй из бареля `@/features/locale-switch`. Проверено в Chromium, Firefox и WebKit: `/blog/hello-world?a=1&a=2` → `/ru/blog/привет-мир?a=1&a=2` одним запросом. После ухода на `/about`, кнопки «Назад» и перехода между постами карта остаётся верной.

### `ensureStatic` и `instant`

```tsx
export const ensureStatic = 'navigation'
export const instant = false
```

**`ensureStatic = 'navigation'` даёт честные коды ответа.** С `partialPrefetching` Next.js на неизвестный URL сразу отдаёт оболочку маршрута, а страницу дорисовывает следом. Статус 200 к этому моменту уже ушёл. Без `ensureStatic` первый запрос выглядит так:

| Запрос | Без `ensureStatic` | С `ensureStatic` |
|---|---|---|
| неизвестный slug | 200 и `noindex`, со второго раза 404 | 404 |
| чужой slug | 200, редирект выполняет JavaScript; со второго раза 307 | 307 |

С ним Next.js ждёт готовую статическую страницу. Взамен страница не может читать `cookies()`, `headers()` и некешированные данные: сборка останавливается с «encountered uncached or runtime data on a route that must be fully static». Остальные условия — в [02-app-router.md](./02-app-router.md#404-ensurestatic-и-instant).

**`instant = false` убирает предупреждение `next dev`.** Вся страница зависит от slug, и dev-сервер просит обернуть её в `<Suspense>`. Здесь этого делать не стоит: длинная статья под `<Suspense>` без JS не видна ([там же](./02-app-router.md#404-ensurestatic-и-instant)). Мгновенный переход даёт `prefetch` на ссылках.

## `generateMetadata`

```tsx
export async function generateMetadata({ params }: Props) {
  const post = findPost(await getLocale(), await getSlug(params))
  if (!post) {
    // The tab title of the localized 404 comes from the page that called
    // notFound() (see also [...rest]/page.tsx).
    const t = await getTranslations('notFound')
    return { title: t('title') }
  }

  return buildPageMetadata({
    href: post.hrefs,
    contentLocale: post.contentLocale,
    title: post.title,
    description: post.excerpt,
  })
}
```

- **`href` — карта, а не строка.** `post.hrefs` перечисляет пути только тех языков, на которых пост есть. canonical и hreflang получают slug своего языка: на `/ru/blog/привет-мир` стоит `hreflang="uk"` с `/uk/blog/pryvit-svit`. Подробнее в [07-metadata-seo.md](./07-metadata-seo.md).
- **Заголовок 404.** Название вкладки берётся от страницы, которая вызвала `notFound()`; metadata из `not-found.tsx` до браузера не доходит.

Sitemap получает ту же карту (`entriesFor(getPostHrefs(post))`), поэтому расходиться с `<head>` ему не в чем. Лента RSS строится из `getPosts(locale)` ([07-metadata-seo.md](./07-metadata-seo.md#rss-лента-для-каждой-локали)).

## Ссылки на пост

```tsx
<Link href={post.href} prefetch className="text-blue-600 hover:underline">
  {post.title}
</Link>
```

`post.href` — внутренний путь без локали (`/blog/%D0%BF…`), префикс добавляет `Link`. `/blog/[slug]` нет в `pathnames`: сам сегмент `/blog` одинаковый во всех локалях. `prefetch` загружает статью целиком, клик работает даже без сети. Без него заранее приходит только общая часть маршрута ([06-navigation.md](./06-navigation.md#prefetch-что-загружается-заранее)).

## Пост переведён не на все языки

`/uk/blog/i18n-best-practices` отвечает 200 и показывает оригинал в украинском интерфейсе:

```tsx
{contentLocale !== locale && (
  <p role="note" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
    {t('notTranslated', { language: format.displayName(contentLocale, { type: 'language' }) })}
  </p>
)}

<div lang={contentLocale} dir={TEXT_DIRECTION[contentLocale]} className="space-y-6">
```

- **Не 404.** Сюда приводят переключатель языка и proxy, и текст на чужом языке полезнее пустой страницы. Пометка говорит, что происходит: «Перекладу цієї статті поки немає. Мова оригіналу: англійська».
- **`lang` и `dir` на тексте.** `<html lang="uk">` относится к интерфейсу. Скринридер, переносы и направление текста смотрят на ближайший `lang` и `dir`.
- **canonical ведёт на оригинал**, hreflang у страницы нет, `og:locale` — `en_US`. Это делает `contentLocale` в `buildPageMetadata`. `noindex` вместо canonical не ставь: Google не советует выбирать им каноническую страницу.
- **В списке, RSS, sitemap и hreflang поста нет.** `/uk/blog` показывает два поста из трёх.

Если непереведённых страниц большинство (форум, отзывы), Google описывает другой вариант: hreflang между версиями, у которых переведён только шаблон.

## Страница есть не на всех языках

Акция, вакансия или условия бывают только для одного рынка: `/promo` есть на английском и русском, а на украинском её нет. Перечисли языки в одной карте. По ней работают сама страница, hreflang, sitemap и меню:

```ts
// example: src/shared/config/pages.ts
import type { Locale } from 'next-intl'

/** The languages the page exists in. */
export const PROMO_HREFS: Partial<Record<Locale, string>> = { en: '/promo', ru: '/promo' }
```

```tsx
// example: src/app/[locale]/promo/page.tsx
import { getLocale, getTranslations } from 'next-intl/server'

import { PROMO_HREFS } from '@/shared/config/pages'
import { internalHref, redirect } from '@/shared/i18n/navigation'
import { buildPageMetadata } from '@/shared/seo/metadata'

export async function generateMetadata() {
  const t = await getTranslations('promo')
  return buildPageMetadata({ href: PROMO_HREFS, title: t('title'), description: t('description') })
}

export default async function PromoPage() {
  const locale = await getLocale()
  // The language switcher and the proxy lead here from the other languages.
  if (!PROMO_HREFS[locale]) redirect({ href: internalHref('/'), locale })

  const t = await getTranslations('promo')
  return <h1 className="text-3xl font-bold">{t('title')}</h1>
}
```

Ещё два места:

```ts
// example: src/app/sitemap.ts — a type instead of `as const`, or the map doesn't fit
const STATIC_PAGES: readonly LocalizedHref[] = ['/', '/about', '/blog', '/contact', PROMO_HREFS]
```

```tsx
// example: the menu in SiteHeader.tsx
{PROMO_HREFS[await getLocale()] && <Link href="/promo">{t('promo')}</Link>}
```

`/promo` и `/ru/promo` отвечают 200, в hreflang и sitemap только `en`, `ru` и `x-default`. `/uk/promo` отвечает 307 на `/uk`. Редирект нужен, потому что сюда приходят по рабочим ссылкам: на `/uk/promo` ведёт переключатель языка, и туда же proxy уводит украинский браузер с присланной `/promo`.

- **Вместо редиректа можно вызвать `notFound()`**, но тогда рабочая ссылка кончится 404. Заголовок вкладки для неё верни из `generateMetadata`, [как у поста](#generatemetadata), и убери `/uk/promo` из `PAGES` в [fixtures.ts](../tests/e2e/fixtures.ts): обход ждёт от каждой страницы 200.
- **Текст полезен и на чужом языке?** Покажи оригинал, как [пост без перевода](#пост-переведён-не-на-все-языки).
- **`check:translations` попросит `promo` и в `uk.json`.** С `--allow-missing`, как в CI, это замечание, без флага — ошибка.
- **`next dev` на `/uk/promo` пишет в терминал** «Could not validate `instant` because an error prevented the target segment from rendering» с причиной `NEXT_REDIRECT`. Это сам редирект, сборке он не мешает.

### Список по страницам: `/blog/page/2`

Постов стало много, и список пора делить. Номер страницы держи в пути, а не в `?page=2`: иначе canonical [уйдёт из `<head>`](./07-metadata-seo.md#canonical-уехал-из-head-страница-читает-searchparams). Вторая трудность — разная длина: в английском блоге две страницы, в украинском одна, и hreflang с английской второй не должен вести на украинскую, которой нет.

```ts
// example: add to src/entities/post/api/posts.ts and export both from index.ts
import { routing } from '@/shared/i18n/routing'

const PAGE_SIZE = 2

/** One page of the list and the number of pages in this language. */
export function getPostsPage(locale: Locale, page: number) {
  const posts = getPosts(locale)
  return {
    posts: posts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    pageCount: Math.max(1, Math.ceil(posts.length / PAGE_SIZE)),
  }
}

/** Only the languages whose list is long enough to have this page. */
export function getPageHrefs(page: number): Partial<Record<Locale, string>> {
  return Object.fromEntries(
    routing.locales
      .filter((locale) => page <= getPostsPage(locale, page).pageCount)
      .map((locale) => [locale, page === 1 ? '/blog' : `/blog/page/${page}`])
  )
}
```

```tsx
// example: src/app/[locale]/blog/page/[page]/page.tsx
import { getLocale, getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'

import { getPageHrefs, getPostsPage } from '@/entities/post'
import { internalHref, redirect } from '@/shared/i18n/navigation'
import { buildPageMetadata } from '@/shared/seo/metadata'
import Link from '@/shared/ui/Link'

type Props = PageProps<'/[locale]/blog/page/[page]'>

export async function generateStaticParams() {
  const { pageCount } = getPostsPage(await getLocale(), 1)
  return Array.from({ length: pageCount }, (_, index) => ({ page: String(index + 1) }))
}

// Both as in blog/[slug]/page.tsx: a number past the end is a real 404.
export const ensureStatic = 'navigation'
export const instant = false

async function getPageNumber(params: Props['params']): Promise<number> {
  const { page } = await params
  // '02' and '2.0' would be copies of page 2; no language has a page NaN.
  return /^[1-9]\d*$/.test(page) ? Number(page) : NaN
}

export async function generateMetadata({ params }: Props) {
  const page = await getPageNumber(params)
  const hrefs = getPageHrefs(page)
  if (!hrefs[await getLocale()]) {
    return { title: (await getTranslations('notFound'))('title') }
  }

  const t = await getTranslations('blog')
  return buildPageMetadata({ href: hrefs, title: `${t('title')} – ${page}`, description: t('intro') })
}

export default async function BlogListPage({ params }: Props) {
  const page = await getPageNumber(params)
  const locale = await getLocale()
  const hrefs = getPageHrefs(page)
  if (!hrefs[locale]) {
    // The page exists in another language: the language switcher and the proxy
    // lead here, so show the start of the list instead of a 404.
    if (Object.keys(hrefs).length > 0) redirect({ href: internalHref('/blog'), locale })
    notFound()
  }

  // The heading and the markup of a post are the same as in blog/page.tsx.
  return (
    <ul>
      {getPostsPage(locale, page).posts.map((post) => (
        <li key={post.slug}>
          <Link href={post.href} prefetch>
            {post.title}
          </Link>
        </li>
      ))}
    </ul>
  )
}
```

Первая страница — сам `/blog`: возьми там `getPostsPage(await getLocale(), 1)`, а ссылку на `/blog/page/2` показывай, только если `pageCount` больше 1: в украинском блоге второй страницы нет. Адрес `/blog/page/1` тоже собирается, потому что [пустой список останавливает сборку](#пустой-список-останавливает-сборку), но canonical у него ведёт на `/blog`. Остальные страницы добавь в sitemap:

```ts
// example: src/app/sitemap.ts
const pageCount = Math.max(...routing.locales.map((locale) => getPostsPage(locale, 1).pageCount))

// in the returned array; page 1 is /blog
...Array.from({ length: pageCount - 1 }, (_, index) => getPageHrefs(index + 2)).flatMap(entriesFor),
```

С тремя постами шаблона и `PAGE_SIZE = 2` выходит так: `/blog/page/2` отвечает 200, в hreflang `en` и `ru`; `/uk/blog/page/2` — 307 на `/uk/blog`; `/blog/page/3` и `/blog/page/02` — 404. e2e проходят в трёх браузерах, кроме теста ленты: он сравнивает RSS со списком на `/blog`, а там теперь только первая страница. Замени в [blog.spec.ts](../tests/e2e/blog.spec.ts) `expect(links)` на `expect(links.slice(0, hrefs.length))`.

## 404 при неизвестном slug

`findPost` ничего не нашёл — страница вызывает `notFound()`, и рендерится [src/app/[locale]/not-found.tsx](../src/app/[locale]/not-found.tsx) с шапкой и правильным `lang`. По e2e `/uk/blog/<неизвестный slug>` отвечает 404 с первого запроса, с заголовком «Сторінку не знайдено» на странице и во вкладке. Содержимое появляется в браузере, HTML с сервера — пустая оболочка ([09-error-pages.md](./09-error-pages.md)).

**404 кешируется так же, как страница** (`MISS`, затем `HIT`). Для захардкоженных постов это безразлично. С CMS — нет: URL открыли до публикации (бот, превью, рассылка), и после публикации он отдаёт прежнюю 404, пока её не [сбросят](#сброс-вебхук-cms). Каждый новый неизвестный slug `next start` ещё и сохраняет на диск ([02-app-router.md](./02-app-router.md#неизвестные-url-рендерятся-один-раз-и-кешируются)).

> **Грабли: чужой регистр затирает пост, если диск не различает регистр.** Так бывает в macOS и Windows. Запрос `/ru/blog/Next-intl-tips` записывает свою 404 в тот же файл, где лежит готовый `next-intl-tips`, и пост отвечает 404 даже после перезапуска. Помогает только новая сборка. То же с OG-картинкой и лентой: запрос `/EN/opengraph-image` или `/RU/blog/rss.xml` ломает `/en/opengraph-image` и `/ru/blog/rss.xml`. Причина в файловом кеше `next start` (Next.js 16.5.3), с Cache Components и без них одинаково. На диске, который регистр различает, как на обычном Linux-сервере, пост остаётся на месте. Увидел локально необъяснимую 404 на существующем посте — пересобери проект.

## Много постов

С CMS список slug открыт: пререндеришь свежие посты, остальные рендерятся при первом заходе. Код ниже проверен на копии шаблона с тестовой CMS.

### Чтение: `'use cache'`, тег и срок

```ts
// example: src/entities/post/api/posts.ts
import { cacheLife, cacheTag } from 'next/cache'

async function fetchPost(slug: string): Promise<BlogPost | undefined> {
  'use cache'
  cacheTag('posts')
  cacheLife('max')
  const res = await fetch(`${process.env.CMS_URL}/posts/${encodeURIComponent(slug)}`)
  if (res.status === 404) return undefined
  if (!res.ok) throw new Error(`CMS: ${res.status}`)
  return res.json()
}

export async function findPost(locale: Locale, slug: string): Promise<LocalizedPost | undefined> {
  const post = await fetchPost(slug)
  return post && localize(post, locale)
}

/** Slugs of the latest posts only: the others are rendered on their first visit. */
export async function getLatestSlugs(locale: Locale): Promise<string[]> {
  const latest = (await getAllPosts()).slice(0, 20)
  return latest.map((post) => localize(post, locale).slug)
}
```

`getAllPosts` устроена так же: функция с `'use cache'` и тем же тегом. `generateStaticParams` берёт `getLatestSlugs(locale)` вместо `getSlugs(locale)`, в остальных местах вызова (страницы блога, sitemap, RSS) добавляется только `await`. CMS должна находить пост по slug любого языка, иначе чужой slug даст 404, а не редирект.

- **`'use cache'` обязателен.** Страница с `ensureStatic` не соберётся с некешированным `fetch`. `unstable_cache` вместо него не бери: локаль не попадает в его ключ, и все языки получают один перевод ([02-app-router.md](./02-app-router.md#unstable_cache-путает-языки)).
- **Ошибку CMS бросай, а не превращай в `undefined`.** Тогда недоступная CMS даёт 500, который не кешируется, и после её возвращения страница открывается. С `undefined` вышла бы закешированная 404.
- **`cacheLife('max')`** — 30 дней до фоновой проверки, для случая, когда об изменениях сообщает вебхук. Без `cacheLife` действует профиль по умолчанию, 15 минут. Тот же срок получает и 404. Вебхука нет — оставь 15 минут или выбери профиль `'hours'`.

Пост вне `generateStaticParams` при первом запросе отвечает 200 (`MISS`), дальше `HIT`. Ссылка с `prefetch` запускает этот рендер ещё до клика, как только попадает в экран.

### Сброс: вебхук CMS

```ts
// example: src/app/api/cms-webhook/route.ts
import { revalidateTag } from 'next/cache'

export async function POST(request: Request) {
  const secret = process.env.CMS_WEBHOOK_SECRET
  // Without the first check a missing variable would accept "Bearer undefined".
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 })
  }
  // Not 'max': that profile would serve the old page (or the old 404) once more.
  revalidateTag('posts', { expire: 0 })
  return Response.json({ revalidated: true })
}
```

Один вызов обновляет всё, что читает посты: страницы, списки, редиректы чужих slug, sitemap, RSS и закешированные 404.

| Чем сбрасывать | Откуда | Первый запрос после сброса |
|---|---|---|
| `revalidateTag('posts', { expire: 0 })` | Route Handler, Server Action | новая версия |
| `revalidateTag('posts', 'max')` | Route Handler, Server Action | старая ещё раз (`STALE`), в том числе старая 404; следующий — новая |
| `updateTag('posts')` | только Server Action: в Route Handler бросает ошибку | новая версия |
| `revalidatePath('/ru/blog/new-post')` | Route Handler, Server Action | новая версия, но только одного URL |

- **Второй аргумент `revalidateTag` обязателен.** Форма с одним аргументом устарела. Документация Next.js рекомендует `'max'`: посетитель не ждёт перегенерации. Для правок текста так и делай, для публикации и смены slug нужен `{ expire: 0 }`. Цена второго: старой версии больше нет, и если CMS в этот момент лежит, страница отвечает 500. С `'max'` она продолжает отдавать прежнюю.
- **`updateTag` — для своей админки.** Автор сохранил пост в Server Action и сразу видит результат.
- **`revalidatePath` принимает внутренний путь с кодом локали**: `/en/blog/new-post`, а не `/blog/new-post`. Внешний путь молча ничего не сбрасывает ([08-pathnames.md](./08-pathnames.md#грабли)).
- **О сбросе знает только тот процесс, который принял вебхук, и только до перезапуска.** Другие экземпляры и тот же сервер после нового `next start` отдают страницы из сборки: прежний текст, прежнюю 404, снятый с публикации пост. Один экземпляр — вызывай вебхук после каждого старта сервера. Несколько — храни кеш и теги в общем хранилище через оба обработчика: [`cacheHandler`](https://nextjs.org/docs/app/api-reference/config/next-config-js/incrementalCacheHandlerPath) для готовых страниц, sitemap и RSS и [`cacheHandlers`](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheHandlers#distributed-tag-coordination) для функций с `'use cache'`. Одного `cacheHandlers` мало: готовую страницу Next.js отдаёт, не обращаясь к нему.
- **CDN перед приложением чисти отдельно**: ревалидация Next.js до него не доходит.
- **`SITE_URL` нужна и работающему серверу**: перегенерированные страницы читают её заново ([07-metadata-seo.md](./07-metadata-seo.md#один-origin-site_url)).

## Локализованный сегмент: `/blog` → `/stati`

Свой slug и свой сегмент — независимые вещи, их можно совместить: `/blog/hello-world` ↔ `/ru/stati/привет-мир` ↔ `/uk/statti/pryvit-svit`. В шаблоне сегмент общий, ниже рецепт.

```ts
// example: src/shared/i18n/routing.ts
pathnames: {
  '/about': { en: '/about', ru: '/o-nas', uk: '/pro-nas' },
  '/blog': { en: '/blog', ru: '/stati', uk: '/statti' },
  '/blog/[slug]': { en: '/blog/[slug]', ru: '/stati/[slug]', uk: '/statti/[slug]' },
},
```

Одного конфига мало. next-intl сопоставляет с `pathnames` только ключи, а строка `/blog/hello-world` ключом не является. Со строковым `href` ссылки, canonical, hreflang и sitemap указывали бы на `/ru/blog/…` — на URL, который отвечает 307. Поэтому путь поста должен стать объектом:

```ts
// example: src/entities/post — the type and the only place that builds hrefs
export type PostHref = { pathname: '/blog/[slug]'; params: { slug: string } }

function postHref(slug: string): PostHref {
  return { pathname: '/blog/[slug]', params: { slug: encodeURIComponent(slug) } }
}
```

```ts
// example: src/shared/i18n/navigation.ts
export type AnyHref = string | { pathname: string; params?: Record<string, string> }

export function localizePath(locale: Locale, href: AnyHref): string {
  if (typeof href !== 'string') return getPathname({ locale, href: href as never })
  // …the string branch stays as is
}
```

```ts
// example: src/shared/seo/alternates.ts
export type LocalizedHref = AnyHref | Partial<Record<Locale, AnyHref>>

// in buildLanguageUrls:
const localeHref = typeof href === 'string' || 'pathname' in href ? href : href[locale]
```

Осталось поменять на `PostHref` типы `href` и `hrefs` в `LocalizedPost` и результат `getPostHrefs`. Список постов импортирует `Link` из `@/shared/i18n/navigation`: маршрут теперь в карте, и типы совпадают. Из `redirect` на странице поста по той же причине уходит `internalHref`. `LangSwitcher` не меняется: `usePathname()` вернёт шаблон, `useParams()` — slug.

Проверено: все 20 URL из sitemap отвечают 200 без редиректов, `/ru/blog/hello-world` приходит на `/ru/stati/привет-мир`, смена языка ru → uk → en работает в трёх браузерах. RSS остаётся на `/ru/blog/rss.xml`: путь с точкой идёт мимо proxy. Статические страницы рядом (`/blog/archive`) тоже добавь в карту ([08-pathnames.md](./08-pathnames.md#динамические-и-catch-all-сегменты)).

## Если у тебя нет Cache Components

Полный список правок — в [02-app-router.md](./02-app-router.md#если-проект-не-может-включить-cache-components). Для блога важно вот что:

- `ensureStatic` и `instant` убери: без `cacheComponents` сборка с ними падает. Честный статус здесь и так: неизвестный slug отвечает 404 с первого раза (`MISS`, затем `HIT`).
- Закрыть список slug можно экспортом `dynamicParams = false` (с Cache Components он ломает сборку). `false` в любом сегменте закрывает весь маршрут: вложенный `dynamicParams = true` его не открывает. Для CMS список должен быть открыт. Чужой slug при закрытом списке отвечает 404, а не редиректом, поэтому здесь нужны slug всех языков:

  ```ts
  // example: a closed list, so every locale has the slugs of all languages
  export function generateStaticParams() {
    const slugs = getAllPosts().flatMap(({ translations }) =>
      Object.values(translations).map(({ slug }) => slug)
    )
    return [...new Set(slugs)].map((slug) => ({ slug }))
  }
  ```

  Тест `the build has only the slugs of each language, the others redirect` в [blog.spec.ts](../tests/e2e/blog.spec.ts) с таким списком упадёт: убери из него проверку, что чужого slug в сборке нет.
- Открыв `[locale]`, оставь `experimental.optimisticRouting: false`, иначе при `as-needed` ранний клик после смены языка может показать пустую страницу ([06-navigation.md](./06-navigation.md#зачем-optimisticrouting-false)).
- Вместо `'use cache'` тег ставится на запрос: `fetch(url, { next: { tags: ['posts'] } })`. `revalidateTag`, `updateTag` и `revalidatePath` работают так же.
