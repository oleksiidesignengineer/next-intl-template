# Навигация

Внутренние ссылки, переходы и редиректы идут через обёртки next-intl. Они делают то, чего нет у `next/link` и `next/navigation`: добавляют префикс локали и применяют маппинг `pathnames` (`/about` → `/ru/o-nas`). Клиентские `Link` и `useRouter` при смене языка ещё и синхронизируют cookie `NEXT_LOCALE`, серверный `redirect` её не трогает.

Смежные темы:
- почему `pathnames` минимальный и чем за это платишь — [08-pathnames.md](./08-pathnames.md);
- динамические роуты — [11-dynamic-routes.md](./11-dynamic-routes.md);
- кто и когда ставит cookie — [13-locale-persistence.md](./13-locale-persistence.md).

Замеры ниже сделаны на production-сборке с Next.js 16.5.3 и next-intl 4.17.5.

## Что откуда импортировать

| Задача | API | Откуда |
|---|---|---|
| Внутренняя ссылка | `Link` (default export) | `@/shared/ui/Link` |
| Переход из обработчика события | `useRouter` | `@/shared/i18n/navigation` |
| Текущий путь без префикса локали | `usePathname` | `@/shared/i18n/navigation` |
| Редирект на сервере | `redirect`, `permanentRedirect` | `@/shared/i18n/navigation` |
| Локализованный путь строкой (metadata, sitemap) | `localizePath` | `@/shared/i18n/navigation` |
| Значения динамических сегментов, `notFound()` | `useParams`, `notFound` | `next/navigation` |
| Внешний URL, якорь на текущей странице | `<a>` | — |

Всё, что выше помечено `@/shared/i18n/navigation`, лежит в [src/shared/i18n/navigation.ts](../src/shared/i18n/navigation.ts): один вызов `createNavigation(routing)` и хелпер `localizePath` поверх его `getPathname`. Из `next/navigation` берём только API, которые не строят URL.

## `Link` — обёртка `@/shared/ui/Link`

Типизированный `Link` из next-intl при заданном `pathnames` принимает только ключи этой карты. В шаблоне там один маршрут (`/about`), поэтому `<Link href="/blog">` из `@/shared/i18n/navigation` не скомпилируется. Обёртка [src/shared/ui/Link.tsx](../src/shared/ui/Link.tsx) принимает любую строку и делает каст в одном месте:

```tsx
type LinkProps = Omit<ComponentProps<typeof I18nLink>, 'href'> & {
  href: string
}

export default function Link({ href, ...rest }: LinkProps) {
  // '/about?tab=1' → { pathname, query } so `pathnames` still applies;
  // anchors, external and mailto: links pass through untouched.
  return <I18nLink href={toLinkHref(href) as never} {...rest} />
}
```

Это сознательное отступление от документации next-intl, в которой при `pathnames` перечисляют все маршруты. Что именно теряется, разобрано в [08-pathnames.md](./08-pathnames.md#trade-off-что-теряешь-с-обёрткой).

Что получается на `/ru/...` (HTML с сервера):

| `href` | Результат |
|---|---|
| `/about` | `/ru/o-nas` |
| `/blog` | `/ru/blog` (маршрута нет в `pathnames`, добавляется только префикс) |
| `/about?ref=terms` | `/ru/o-nas?ref=terms` |
| `/about#team` | `/ru/o-nas#team` |
| `/about?tag=a&tag=b#team` | `/ru/o-nas?tag=a&tag=b#team` |
| `/about` с `locale="en"` | `/en/about` и `hreflang="en"` на `<a>` |
| `#team`, `?page=2`, `https://example.com/a?b=1`, `mailto:…`, `tel:…` | без изменений |
| `//cdn.example.com/a?b=1` | `https://cdn.example.com/a?b=1`: без обёртки next-intl считает protocol-relative URL внутренним путём и отдаёт `/ru//cdn.example.com/a?b=1`, поэтому `toLinkHref` подставляет `https:` |

### Query и hash: почему строка разбирается

next-intl ищет в `pathnames` всю строку `href` целиком. Строка `'/about?ref=terms'` там не найдётся, и голый next-intl `Link` отрендерит `/ru/about?ref=terms` вместо `/ru/o-nas?ref=terms`. В HTML окажется неканоничная ссылка, а клик даст лишний 307 от proxy. Поэтому обёртка раскладывает абсолютный внутренний путь с `?` или `#` в объектную форму через [src/shared/lib/href.ts](../src/shared/lib/href.ts):

```ts
export function splitHref(href: string): string | HrefObject {
  if (!href.startsWith('/') || href.startsWith('//') || !/[?#]/.test(href)) return href

  const { pathname, search, hash } = new URL(href, 'http://localhost')
  return {
    pathname,
    // A string, not an object: it keeps repeated params and the original
    // encoding. Without the '?', or next/link would render '??tab=1'.
    ...(search && { query: search.slice(1) }),
    ...(hash && { hash: hash.slice(1) }),
  }
}
```

- Разбираются только пути, которые начинаются с одного `/`. Якорь `#team`, `?page=2`, относительный путь, `https://…`, `mailto:` и `tel:` возвращаются как есть, и next-intl оставляет их без префикса.
- Query уходит строкой, next-intl принимает её с 4.16.0. Повторяющиеся параметры (`?tag=a&tag=b`), `%20` и `?flag` без значения остаются как были.
- Ведущий `?` срезан намеренно. `useRouter`, `redirect` и `getPathname` его допускают, а `Link` отдаёт строку в `next/link`, и получается `/ru/o-nas??tag=a`.

Покрытие тестами:
- unit — [tests/unit/href.test.ts](../tests/unit/href.test.ts): разбор и все пропускаемые формы;
- e2e — `the shared Link localizes pathnames, also with a query string` в [tests/e2e/routing.spec.ts](../tests/e2e/routing.spec.ts).

### `locale` на ссылке

`<Link href="/about" locale="en">` всегда рендерит префикс, даже для дефолтной локали при `as-needed`: `/en/about`. Так задумано в next-intl. Остальное включается, только если `locale` отличается от текущей локали страницы. Тогда:

- Если по ссылке кликнут до гидрации, браузер сделает обычный document-запрос, proxy обновит cookie и редиректнет `/en/about` → `/about`.
- После гидрации cookie выставляет обработчик клика (`document.cookie`).
- Prefetch отключён: по документации next-intl, он «would otherwise result in prematurely overwriting the locale cookie». Если передать `prefetch` вместе с `locale`, next-intl в dev выведет `console.error`.

### Prefetch: что загружается заранее

В [next.config.ts](../next.config.ts) включён `partialPrefetching`. `Link` без пропа `prefetch` загружает не страницу конкретной ссылки, а общую часть маршрута — App Shell, одну на все ссылки, ведущие на него. Что это значит на деле (Chromium, вкладка сети и клик без сети):

- `/about`, `/contact`, `/blog` и другие страницы без своих параметров загружаются целиком. Клик открывает их и при отключённой сети.
- У `/blog/[slug]` своя страница на каждый slug. Без `prefetch` из списка постов заранее приходит только одна, остальные запрашиваются по клику.

Поэтому ссылки на посты в [blog/page.tsx](../src/app/[locale]/blog/page.tsx) несут `prefetch`:

```tsx
<Link href={post.href} prefetch className="text-blue-600 hover:underline">
```

С ним каждый видимый пост загружен целиком, и клик не делает ни одного запроса; e2e проверяет это с отключённой сетью. Ставь `prefetch` там, где страница статическая, а клик вероятен. Если страница читает `cookies()` или `headers()`, каждая такая видимая ссылка может стоить рендера на сервере.

Prefetch работает только в production-сборке.

### Зачем `optimisticRouting: false`

Роутер Next.js предсказывает маршрут для URL, который ещё не запрашивал (`experimental.optimisticRouting`, по умолчанию включено). О rewrite в proxy он не знает: после `/ru` он принимает URL дефолтной локали `/about` за `/[locale]` со значением `about`. После переключения на английский префетчи `/about`, `/blog` и `/contact` отвечают 404.

В проекте без Cache Components от этого защищает `dynamicParams = false` в `[locale]/layout.tsx`. Без этой строки последствия хуже: ранний клик после смены языка оставлял пустую страницу в 8 прогонах из 12 при задержке сети 150 мс.

Поэтому в [next.config.ts](../next.config.ts) стоит `optimisticRouting: false`: с ним ноль ошибок и ноль пустых страниц. Нужен он только при `localePrefix: 'as-needed'`, с `'always'` проблемы нет. В документации Next.js флаг не описан, поэтому перепроверяй его при обновлениях. Открытые issue: [#96893](https://github.com/vercel/next.js/issues/96893), [#102906](https://github.com/vercel/next.js/issues/102906), [#103846](https://github.com/vercel/next.js/issues/103846).

## `useRouter`

```tsx
// Example
'use client'
import { useRouter } from '@/shared/i18n/navigation'

const router = useRouter()
router.push('/about')                      // on /ru/... → /ru/o-nas
router.push({ pathname: '/about', query: { tab: 'team' } }) // or query: 'tab=team'
router.replace('/about', { locale: 'uk' }) // → /uk/pro-nas, cookie NEXT_LOCALE=uk
```

- С опцией `locale` роутер, как и `Link`, принудительно ставит префикс: переход на `en` идёт через `/en/...` → 307 → `/about`. Перед навигацией он пишет cookie через `document.cookie`.
- То же делает `router.prefetch(href, { locale })`: он тоже пишет cookie. Не префетчи страницы другой локали.
- Hash роутер не сохраняет: из объектного `href` он берёт только `pathname`, `params` и `query`. Обход через строку query — [ниже](#hash-при-смене-языка).
- Типы у роутера строгие, обёртки для него нет: `router.push('/blog')` даёт TS2345, потому что `/blog` нет в `pathnames`. Варианты описаны в [08-pathnames.md](./08-pathnames.md#trade-off-что-теряешь-с-обёрткой).

## `usePathname`

Возвращает канонический внутренний путь: без префикса локали и без локализованного сегмента.

| Где пользователь | `next/navigation` | `@/shared/i18n/navigation` |
|---|---|---|
| `/ru/o-nas` | `/ru/o-nas` | `/about` |
| `/uk/blog/pryvit-svit` | `/uk/blog/pryvit-svit` | `/blog/pryvit-svit` (маршрута нет в `pathnames`) |
| динамический маршрут из `pathnames` | фактический URL | шаблон, например `/news/[slug]` (значения нужно брать из `useParams`) |

`usePathname` и `useParams` читают URL. С Cache Components компонент, который их вызывает на динамическом маршруте без `generateStaticParams`, должен стоять внутри `<Suspense>`, иначе сборка падает. Поэтому `LangSwitcher` в шапке обёрнут: шапка есть на каждой странице, в том числе на тех, которые ты добавишь.

## `redirect` и `permanentRedirect`

```ts
// Example
import { redirect } from '@/shared/i18n/navigation'

redirect({ href: '/about', locale: 'ru' }) // → /ru/o-nas
redirect({ href: { pathname: '/about', query: { ref: 'mail' } }, locale: 'ru' }) // → /ru/o-nas?ref=mail
```

- `locale` обязателен. В Server Component текущую локаль даёт `getLocale()` из `next-intl/server`. В Server Action и Route Handler root params недоступны, поэтому локаль передаётся явно ([12-server-actions.md](./12-server-actions.md)).
- **Query передавай внутри `href`.** В документации next-intl в одном примере `query` стоит рядом с `href`. TypeScript такой вызов не пропускает (TS2353), а сама функция это поле не читает.
- **Не-ASCII в пути кодируй сам** (`encodeURIComponent`), если маршрута нет в `pathnames`. Иначе ответ — 500: `ERR_INVALID_CHAR` в заголовке `Location` ([11-dynamic-routes.md](./11-dynamic-routes.md#кириллица-в-slug)).
- Коды ответа задаёт Next.js: `redirect` отвечает 307, `permanentRedirect` — 308. В Server Action при включённом JS выполняется клиентская навигация, а при отправке формы без JS Next отвечает 303.
- `redirect` бросает исключение, поэтому в `try/catch` его вызывают снаружи блока. Чтобы TypeScript сузил тип после вызова, пиши `return redirect(...)`: без `return` переменная остаётся возможным `undefined` (TS18048).
- Редирект со статической страницы пререндерится и кешируется вместе с ней: query запроса до цели не доходит.
- Серверный `redirect` cookie не трогает. Если язык меняется на сервере, cookie ставь сам ([13-locale-persistence.md](./13-locale-persistence.md#после-логина-язык-из-профиля)).
- `forcePrefix: true` принудительно ставит префикс и для дефолтной локали.

## `localizePath` — путь строкой вне JSX

`getPathname` строго типизирован так же, как `Link`. Для произвольного внутреннего пути шаблон даёт хелпер [src/shared/i18n/navigation.ts](../src/shared/i18n/navigation.ts) с тем же кастом и тем же разбором строки, что у `Link`:

```ts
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

Результаты:
- `localizePath('ru', '/about')` → `/ru/o-nas`;
- `localizePath('en', '/blog')` → `/blog`;
- `localizePath('ru', '/about?x=1')` → `/ru/o-nas?x=1`;
- `localizePath('ru', '/about#team')` → `/ru/o-nas#team`.

Hash хелпер дописывает сам: `getPathname` берёт из объекта только `pathname`, `params` и `query`. На `localizePath` построены canonical, hreflang, sitemap и RSS ([src/shared/seo/alternates.ts](../src/shared/seo/alternates.ts), подробно — в [07-metadata-seo.md](./07-metadata-seo.md)).

Две оговорки:

- `getPathname` возвращает путь без `basePath`. Если включишь `basePath`, добавляй его при сборке абсолютного URL.
- Не-ASCII в пути вне `pathnames` остаётся как есть: `/blog/привет-мир` → `/ru/blog/привет-мир`. Для `<a href>` этого хватает, браузер закодирует сам, а в HTTP-заголовок такую строку класть нельзя.

## LangSwitcher

[src/features/locale-switch/ui/LangSwitcher.tsx](../src/features/locale-switch/ui/LangSwitcher.tsx) — Client Component, который целиком попадает в статический HTML. Основа повторяет рецепт next-intl: `usePathname` + `useParams` + `router.replace(..., { locale })`. К нему добавлены четыре решения.

### 1. Query читается в момент переключения, а не через `useSearchParams`

```tsx
      onChange={(event) => {
        const next = event.target.value as Locale
        // The event repeated above can be followed by the original one.
        if (next === current) return
        // Read the query at the moment of switching instead of via
        // useSearchParams(): that hook would opt the switcher out of static
        // rendering (it'd render only on the client, inside a Suspense boundary).
        // The #hash is not kept: next-intl's router ignores it. A workaround
        // is described in docs/06-navigation.md.
        const query = window.location.search
        startTransition(() => {
          router.replace(
            // @ts-expect-error -- TypeScript validates that only known params
            // are used with a given pathname. Since we're on the current route,
            // they always match at runtime.
            { pathname, params, query },
            { locale: next }
          )
        })
      }}
```

Документация Next.js про `useSearchParams`: «If a route is prerendered, calling `useSearchParams` will cause the Client Component tree up to the closest `Suspense` boundary to be client-side rendered». Так и выходит: в варианте с этим хуком в HTML `/ru/o-nas` нет ни одного `<select>`, переключатель появляется только после гидрации. Query нужен лишь в момент выбора, а `window.location.search` внутри обработчика события ничего не стоит.

### 2. Подписи и названия языков приходят пропами с сервера

```tsx
        <Suspense>
          <LangSwitcher
            label={tCommon('languageSwitcher')}
            options={routing.locales.map((locale) => ({
              locale,
              name: LOCALE_NATIVE_NAMES[locale],
            }))}
          />
        </Suspense>
```

Фрагмент взят из [src/widgets/site-header/ui/SiteHeader.tsx](../src/widgets/site-header/ui/SiteHeader.tsx). `<Suspense>` здесь ради динамических страниц ([выше](#usepathname)); на пререндеренных переключатель всё равно в HTML. Пропы с сервера дают две вещи:

- Namespace `common` не уходит на клиент. Layout отдаёт клиенту только `error`, и e2e это проверяет. Для пары строк передать готовый текст пропом дешевле, чем `<ClientMessages>` ([03-translations.md](./03-translations.md)).
- Названия языков считает `Intl.DisplayNames` один раз и на сервере ([src/shared/config/locales.ts](../src/shared/config/locales.ts)). Если считать их в браузере, ICU-данные Node и браузера могут разойтись, и получится hydration mismatch.

У каждого `<option>` стоит `lang={locale}`, чтобы скринридер читал «Русский» по-русски.

### 3. `pathname` + `params`, а не готовый URL

`usePathname` отдаёт внутренний путь (`/about`), и next-intl заново собирает URL для новой локали (`/uk/pro-nas`). `params` из `useParams` нужны маршрутам с динамическими сегментами из `pathnames`: для них `usePathname` возвращает шаблон (`/news/[slug]`), и без значений URL не собрать. Маршрутам вне `pathnames` (`/blog/[slug]` в шаблоне) `params` не мешают. `@ts-expect-error` взят из документации next-intl: статически TypeScript не может доказать, что `params` подходят к `pathname`. `useTransition` блокирует `<select>` (`disabled={pending}`), пока идёт переход.

### 4. Выбор до гидрации и после перезагрузки

`<select>` приходит в HTML готовым, и две вещи с ним случаются без React:

- **Язык выбрали, пока скрипты ещё загружаются.** React это событие не повторяет: страница осталась бы на прежнем языке, а переключатель показывал бы новый. На медленной сети это первое, что делает посетитель с чужим языком. Поэтому `useEffect` сравнивает значение `<select>` с локалью страницы и, если они разошлись, отправляет `change` ещё раз.
- **Firefox при перезагрузке возвращает полям прежний выбор.** После смены языка и F5 переключатель показывал бы старый язык. `autoComplete="off"` это отключает. Без него эффект выше принял бы старое значение за выбор посетителя и сменил бы язык сам.

### Куда ведёт переход

Если slug у языков разный, переключатель приходит на чужой slug (`/ru/blog/hello-world`), и уже страница редиректит на свой (`/ru/blog/привет-мир`). Query при этом теряется. Чем это заменить, написано в [11-dynamic-routes.md](./11-dynamic-routes.md#чужой-slug-редирект-на-свой).

Переход на дефолтную локаль идёт через `/en/...` → 307 → `/about`. Это не баг, а `forcePrefix` из раздела про `useRouter`.

**Что покрыто e2e** ([tests/e2e/i18n.spec.ts](../tests/e2e/i18n.spec.ts), `language switcher`, и [tests/e2e/blog.spec.ts](../tests/e2e/blog.spec.ts)):
- `<select>` есть в серверном HTML;
- сохраняются локализованный путь и многозначный query (`/about?tag=a&tag=b` → `/ru/o-nas?tag=a&tag=b`), выставляется cookie;
- переход на дефолтную локаль (`/ru/o-nas` → `/about`) проходит без ошибок в консоли;
- пост открывается под slug выбранного языка (`/blog/hello-world` → `/uk/blog/pryvit-svit`);
- язык, выбранный до гидрации, применяется, а после перезагрузки переключатель показывает язык страницы;
- смена языка заменяет запись в истории: «Назад» ведёт на предыдущую страницу, а не на прежний язык.

### Hash при смене языка

С `/about#team` после смены языка попадёшь на `/ru/o-nas`: поле `hash` роутер игнорирует. Если якоря важны, например в документах с оглавлением, приклей hash к строке query — next-intl дописывает её в URL как есть:

```ts
// example: not in the template
const { search, hash } = window.location
const query = hash ? `${search || '?'}${hash}` : search
```

Проверено в Chromium, Firefox и WebKit: `/about#team` → `/ru/o-nas#team`, `/about?a=1#team` → `/ru/o-nas?a=1#team`, страница прокручивается к якорю. При переходе на дефолтную локаль прокрутка тоже срабатывает, но сам `#team` из адреса пропадает: по пути есть 307 с `/en/about`. Документация next-intl такой приём не описывает, поэтому в шаблоне его нет. Возьмёшь — закрепи e2e-тестом.

### Без JavaScript переключатель не работает

`<select>` есть в HTML, но без JS выбор языка ничего не делает. Google советует ставить ссылки на другие языковые версии страницы. В шапке таких ссылок шаблон собрать не может: она живёт в layout, а layout на сервере не знает пути текущей страницы, так что вели бы они на главную каждой локали. Для поисковиков связь версий задают hreflang и sitemap ([07-metadata-seo.md](./07-metadata-seo.md)).

Если язык нужно менять и без JS, рендери ссылки `<Link href="/about" locale="uk">` в самой странице, она свой путь знает. Такая ссылка работает до гидрации, меняет cookie через proxy и сама ставит `hreflang`. Query и hash текущего адреса она не сохранит: при рендере их взять неоткуда.

## Почему не `next/link` и не `next/navigation`

Эти API не знают ни про префикс, ни про `pathnames`, ни про cookie:

- **`usePathname` из `next/navigation`** возвращает `/ru/o-nas`. Если подставить его в переключатель, получится так:
  - смена ru → en: `/en/ru/o-nas` → 307 на `/ru/o-nas`, язык молча не меняется;
  - смена ru → uk: `/uk/ru/o-nas` → 404.
- **`next/link`** с `href="/about"` на русской странице ведёт на URL дефолтной локали. По клику откроется английская страница, а после её перезагрузки proxy выберет язык по cookie `NEXT_LOCALE` и вернёт на `/ru/o-nas`.
- **`useRouter` из `next/navigation`** не пишет cookie. При soft-навигации proxy cookie тоже не обновляет, он делает это только на document-запросах. В итоге cookie остаётся со старым языком, и следующий заход на `/` уведёт на него ([13-locale-persistence.md](./13-locale-persistence.md#кто-и-когда-ставит-cookie)).
- **`redirect` из `next/navigation`** не добавляет префикс и не применяет маппинг.

Из `next/navigation` спокойно бери `notFound`, `useParams`, `useSelectedLayoutSegment`. `useSearchParams` тоже можно, но помни про Suspense и CSR-bailout.

В шаблоне запрет закреплён правилом `no-restricted-imports` в [eslint.config.mjs](../eslint.config.mjs) (`paths: i18nNavigationPaths` рядом с FSD-паттернами):

```js
// Locale-aware navigation only: Next's own Link/router know nothing about the
// locale prefix or `pathnames` (/about → /ru/o-nas).
const i18nNavigationPaths = [
  {
    name: "next/link",
    message: "Use Link from @/shared/ui/Link (locale prefix + localized pathnames).",
  },
  {
    name: "next/navigation",
    importNames: ["useRouter", "usePathname", "redirect", "permanentRedirect"],
    message: "Import it from @/shared/i18n/navigation (locale-aware).",
  },
];
```

Пробный файл с `next/link` и семью импортами из `next/navigation` (`useRouter`, `usePathname`, `redirect`, `permanentRedirect`, `useParams`, `notFound`, `useSelectedLayoutSegment`) получает пять ошибок: `next/link` и четыре запрещённых имени.

`next/form` о локали тоже не знает, а правило его не ловит. Путь собирай сам, в Server Component: `<Form action={localizePath(await getLocale(), '/search')}>`. Форма, у которой `action` — Server Action, в этом не нуждается.
