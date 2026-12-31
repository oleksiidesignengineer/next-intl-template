# Страницы ошибок и 404

Внутри локали страницы 404 и ошибок переведены и выводятся с шапкой. Запрос без локали получает английскую 404. Ошибка root layout показывается без шапки, но на языке страницы.

| Файл | Что ловит | Язык |
|---|---|---|
| [`src/app/[locale]/not-found.tsx`](../src/app/[locale]/not-found.tsx) | `notFound()` из страниц внутри `[locale]`, в том числе из catch-all `[...rest]` | язык локали, с шапкой |
| [`src/app/[locale]/[...rest]/page.tsx`](../src/app/[locale]/[...rest]/page.tsx) | любой путь внутри локали, для которого нет маршрута (`/ru/foo`), и превращает его в `notFound()` | — |
| [`src/app/not-found.tsx`](../src/app/not-found.tsx) | `notFound()` из `request.ts`: в `[locale]` попало значение, которое не локаль (`/api/foo`, `/unknown.txt`) | английский, `lang="en"` |
| [`src/app/[locale]/error.tsx`](../src/app/[locale]/error.tsx) | ошибки рендера страниц и вложенных layout | язык локали |
| [`src/app/global-error.tsx`](../src/app/global-error.tsx) | ошибки в root layout `[locale]/layout.tsx` | язык локали из URL, без шапки |

## Какой URL куда попадает

Замер на production-сборке (`next start`), Next.js 16.5.3:

| Запрос | Что происходит | Результат |
|---|---|---|
| `/ru/foo`, `/ru/xx/about` | proxy узнаёт локаль `ru` → `[locale]/[...rest]` → `notFound()` | 404, `[locale]/not-found.tsx` на русском, `lang="ru"`, с шапкой |
| `/uk/blog/does-not-exist` | slug нет в `generateStaticParams`. `blog/[slug]` рендерится по первому запросу, не находит пост и вызывает `notFound()` | 404, `[locale]/not-found.tsx` на украинском |
| `/xx`, `/xx/about` | `xx` для proxy не локаль, а обычный сегмент пути без префикса. Без предпочтений это rewrite на `/en/xx/about`. С cookie или `Accept-Language` для `ru` — 307 на `/ru/xx/about` | 404, локализованная, на языке посетителя |
| `/unknown.txt`, `/api`, `/api/foo`, `/foo.bar/baz`, `/blog/v1.2` | matcher proxy пропускает `/api` и пути с точкой. Первый сегмент становится `[locale]`, `request.ts` не находит его среди локалей и вызывает `notFound()` при рендере root layout | 404, `src/app/not-found.tsx`, английский |

До корневой 404 доходят только пути, которые пропускает matcher proxy. Любой другой путь proxy приводит к известной локали, и такой запрос получает локализованную страницу.

Битое percent-кодирование (`/ru/%zz`) отвечает 500, а не 404. next-intl тут ни при чём, в мониторинге такие запросы — обычно боты.

### Как выглядит ответ 404

На каждый запрос из таблицы Next.js отвечает статусом 404 и оболочкой `<html id="__next_error__">` без `lang`. В `<body>` только скрипты, разметки страницы нет, `<meta name="robots" content="noindex">` есть. Саму страницу React рисует в браузере. Её содержимое лежит в скриптах того же HTML (`/uk/blog/does-not-exist`, `/unknown.txt`) или приходит вторым запросом `?_rsc=…` (`/ru/foo`, `/api/foo` — всё, что ловит `[...rest]`). Так ведёт себя сам Next.js, а не next-intl. Что из этого следует:

- 404 проверяй в браузере, как делает e2e. `curl` покажет статус и `noindex`, а текста в HTML может не быть совсем;
- без JavaScript посетитель увидит пустую страницу. Для поисковиков это некритично: статус 404 и `noindex` на месте;
- 404 кешируется, как обычная страница: у неизвестного slug и у `/unknown.txt` первый ответ приходит с `x-nextjs-cache: MISS`, следующие — `HIT`, `Cache-Control: s-maxage=31536000`. Если URL запросили до публикации поста, он отдаёт 404 и после неё, пока не сбросишь кеш. Чем сбрасывать — в [11-dynamic-routes.md](./11-dynamic-routes.md#сброс-вебхук-cms).

### Когда вместо 404 приходит 200

Статус уходит вместе с началом ответа, потом его не поменять. С Cache Components Next.js сначала отдаёт готовую оболочку страницы, и если `notFound()` вызван после этого, посетитель увидит страницу 404, а статус останется 200 с `noindex` (soft 404). Замер на Next.js 16.5.3 с `cacheComponents` и `partialPrefetching`:

| Где вызван `notFound()` | Статус |
|---|---|
| в `[...rest]` и в `request.ts` | 404 |
| в странице со slug и `ensureStatic = 'navigation'` | 404, в том числе на первый запрос нового slug |
| в такой же странице без `ensureStatic` | 200 на первый запрос, 404 на следующие |
| в странице, которая сначала читает `cookies()` | 200 всегда, даже без `<Suspense>` и с `instant = false` |
| где угодно, если layout ждёт `connection()` ради CSP с nonce | 200 всегда, у `redirect()` тоже. `next dev` при этом отвечает 404 и 307 ([01-setup.md](./01-setup.md#композиция-csp-с-nonce)) |

Поэтому [`blog/[slug]/page.tsx`](../src/app/[locale]/blog/[slug]/page.tsx) экспортирует:

```tsx
export const ensureStatic = 'navigation'
```

Next.js ждёт готовый статический результат и отвечает настоящим 404. Взамен весь маршрут вместе с layout обязан быть статическим. Условия и цена — в [02-app-router.md](./02-app-router.md#404-ensurestatic-и-instant).

Если странице нужны данные запроса, статус решает proxy, до рендера:

```ts
// example: src/proxy.ts, run on a copy of the template
// byVisitor, byUrl and handleI18nRouting() stay as they are in the template.

export default function proxy(request: NextRequest) {
  const response = handleI18nRouting(request)
  if (!response.ok) return response // a redirect: checked on the next request

  const [, locale, section, id] = new URL(
    response.headers.get('x-middleware-rewrite') ?? request.url,
    request.url
  ).pathname.split('/')
  // Any path without a route: [...rest] answers with the localized 404.
  if (section === 'orders' && !isOrderId(id)) {
    // The headers of next-intl carry Set-Cookie: NEXT_LOCALE.
    return NextResponse.rewrite(new URL(`/${locale}/404`, request.url), { headers: response.headers })
  }
  return response
}
```

`isOrderId` — твоя быстрая проверка без загрузки контента. Остальные импорты и `config` — как в [src/proxy.ts](../src/proxy.ts), `NextRequest` и `NextResponse` — из `next/server`. Адрес в браузере не меняется, ответ — локализованная 404 с честным статусом. Переход по `<Link>` показывает ту же страницу. Композиция proxy с next-intl разобрана в [01-setup.md](./01-setup.md#композиция-auth-проверка-в-proxy).

### `loading.tsx` не клади прямо в `[locale]/`

Он оборачивает в `<Suspense>` все страницы локали. Статус 404 с Cache Components от этого не меняется, но страдают статические страницы: длинный текст React уносит в `<div hidden id="S:0">`, который открывает только JavaScript. Замер на статье длиной ≈20 тысяч символов: без JS посетитель видит шапку и текст из `loading.tsx`. Короткие тексты остаются на месте, так что на демо-страницах проблемы не видно. Ставь `loading.tsx` или `<Suspense>` там, где страница действительно ждёт данные запроса.

## `[locale]/not-found.tsx` — локализованная 404

```tsx
export default function NotFound() {
  const t = useTranslations('notFound')
  return (
    <section className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4">
      <div className="text-8xl font-bold text-gray-500">404</div>
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-gray-500">{t('description')}</p>
      <Link href="/" className="text-blue-600 hover:underline">
        {t('home')}
      </Link>
    </section>
  )
}
```

- **Это Server Component.** `useTranslations` работает и в не-async Server Components: next-intl сам подставляет серверную реализацию. Поэтому `'use client'` здесь не нужен, и namespace `notFound` не уходит на клиент: из сообщений в payload 404 есть только `error` из layout. Async-компоненту понадобился бы `getTranslations`. Правило целиком описано в [03-translations.md](./03-translations.md#usetranslations--не-только-клиентский-хук).
- **Рендерится внутри root layout**, поэтому у страницы есть шапка и правильные `<html lang>` и `dir`.
- `Link` из `@/shared/ui/Link` ведёт на главную текущей локали.
- **Заголовок вкладки задаёт страница, которая вызвала `notFound()`.** Браузер берёт `<title>` из её `generateMetadata`, а metadata из вложенного `not-found.tsx` до него не доходит. Поэтому `title` из namespace `notFound` возвращают и `[...rest]/page.tsx`, и `blog/[slug]/page.tsx`, когда поста нет. Вернёшь `{}` — во вкладке останется имя сайта.
- `noindex` Next.js добавляет сам.

**Чего этот файл не ловит:** `notFound()` из `[locale]/layout.tsx`, а значит и из `request.ts`, который выполняется при рендере layout. `not-found` сегмента рендерится внутри layout этого сегмента ([документация](https://nextjs.org/docs/app/api-reference/file-conventions/not-found): «`not-found.js` renders between `loading.js` and `page.js`»), поэтому ошибку самого layout он не перехватывает. Невалидная локаль уходит на уровень выше, в корневую 404.

## `[locale]/[...rest]/page.tsx` — неизвестные пути внутри локали

```tsx
// Nothing but a 404: no point in checking that navigation here is instant.
export const instant = false

// The tab title of that 404. The browser takes it from the page that called
// notFound(): metadata exported from [locale]/not-found.tsx doesn't get there.
export async function generateMetadata() {
  const t = await getTranslations('notFound')
  return { title: t('title') }
}

export default function CatchAllPage() {
  notFound()
}
```

Next.js рендерит `not-found.tsx` сегмента, только когда маршрут вызвал `notFound()`. Путь, которому не соответствует ни один маршрут, до него не доходит. Catch-all превращает любой неизвестный путь внутри локали в такой вызов. Без него `/ru/foo` получает корневую английскую 404 без шапки. Тот же приём описан в документации next-intl («Catching unknown routes»).

Конкретные маршруты приоритетнее catch-all, поэтому `[...rest]` получает только те пути, которым ничего не соответствует.

## `src/app/not-found.tsx` — запрос без локали

Значение `[locale]`, которое не является локалью, отсекает [request.ts](../src/shared/i18n/request.ts): `if (!hasLocale(routing.locales, param)) notFound()`.

`notFound()` из `request.ts` бросается при рендере root layout. Внутри `[locale]` границы для него нет, и Next.js показывает корневой `not-found.tsx`.

- **Свои `<html lang="en">` и `<body>`.** Root layout над файлом нет. Сервер отвечает пустой оболочкой, страницу целиком рисует браузер, гидрировать нечего, поэтому свой `<html>` безопасен. Проверено в Chromium, Firefox и WebKit. **Условие — catch-all `[...rest]` на месте.** Без него `/ru/foo` не находит маршрута, Next.js отдаёт этот файл готовым HTML внутри своего `<html>`, и `next dev` сообщает об ошибке гидрации.
- **`<title>` задан элементом.** Экспорт `metadata` здесь не применяется, а React поднимает `<title>` в `<head>`.
- **Стили инлайновые.** Глобальный CSS подключается в `[locale]/layout.tsx` и сюда не попадает.
- **Текст английский, ссылка ведёт на `/`.** Локали нет, переводов тоже, а на `/` proxy сам уведёт посетителя на его язык.
- **Ссылка — обычный `<a href="/">`, а не `next/link`.** Полная загрузка заменяет `<html>` этой страницы. При клиентском переходе React снял бы `lang` с `<html>` следующей страницы. То же будет, если `<Link>` со страницы без префикса ведёт на путь с точкой (`/blog/v1.2`), а посетитель нажмёт «Назад». Не ставь точки в адресах страниц.

`global-not-found.tsx`, который для такого случая предлагает документация next-intl, здесь не нужен. Он срабатывает, когда URL не соответствует ни одному маршруту, а `[locale]` вместе с `[...rest]` принимают любой путь.

В `next dev` на URL из одного сегмента (`/unknown.txt`) консоль покажет «Could not validate `instant` because an error prevented the target segment from rendering». Это проверка мгновенной навигации споткнулась о `notFound()`, сама 404 работает.

e2e проверяет статус, `lang="en"` и заголовок вкладки на `/api/does-not-exist`, `/unknown.txt` и `/nested/unknown.txt`, а ещё `lang` главной после «Go home».

## `notFound()` в Server Action

С JavaScript пользователь видит `[locale]/not-found.tsx` на языке страницы, POST отвечает 404. Без JavaScript на тот же вызов приходит английская корневая 404 без шапки. Если форма должна работать без JS, верни отказ через состояние, как `formError` в [12-server-actions.md](./12-server-actions.md#состояние-формы-и-сохранение-ввода).

## `[locale]/error.tsx` — ошибки рендера внутри локали

```tsx
export default function ErrorBoundary({ error, retry }: Pick<ErrorInfo, 'error' | 'retry'>) {
  const t = useTranslations('error')

  useEffect(() => {
    // Wire this to your error tracker (Sentry, etc.) in production.
    console.error(error)
  }, [error])
```

- **Client Component обязателен.** Это требование Next.js: React error boundary работает только на клиенте.
- **Переводы приходят из layout.** `useTranslations('error')` работает, потому что [`[locale]/layout.tsx`](../src/app/[locale]/layout.tsx) отдаёт клиенту namespace `error`, и только его:

  ```tsx
          <ClientMessages namespaces={['error']}>
  ```

  Если в `error.tsx` понадобятся строки из другого namespace, добавь его в этот список. Иначе клиент получит `MISSING_MESSAGE` в консоли и путь ключа (`notFound.home`) вместо текста. e2e это ловит: тест границы отбрасывает только саму демо-ошибку, а любая другая запись в консоли его роняет. Подробнее в [03-translations.md](./03-translations.md#почему-layout-отдаёт-только-error).
- **Охват.** Граница оборачивает страницы, вложенные layout и `not-found` своего сегмента. `[locale]/layout.tsx` в него не входит: по документации Next.js `error.js` «does **not** wrap the `layout.js` or `template.js` above it in the same segment». Ошибки самого layout ловит `global-error.tsx`.
- **`role="alert"`.** Скринридер объявит сообщение, и e2e находит границу по этой роли.

### `retry` и `reset`

| Функция | Что делает | Когда использовать |
|---|---|---|
| `retry()` | в transition вызывает `router.refresh()` и сбрасывает состояние ошибки: Server Components запрашиваются заново, сегмент перерисовывается | по умолчанию. Восстанавливает и после ошибки Server Component |
| `reset()` | только сбрасывает состояние ошибки и перерисовывает детей без нового запроса | редкие случаи. По документации Next.js после ошибки Server Component не поможет |

Устройство видно в `node_modules/next/dist/client/components/error-boundary.js`. Документация Next.js: «In most cases, you should use `retry()` instead».

**Имя пропа.** `retry` стабилен с Next.js 16.3, `unstable_retry` из 16.2 удалён без алиаса. Код со старым именем компилируется, если props типизированы вручную, но клик по кнопке падает с `TypeError: … is not a function`. Поэтому props типизированы через `ErrorInfo` из `next/error`: если имя снова поменяется, ошибку покажет `tsc`.

**`error: unknown`.** В `ErrorInfo` поле `error` имеет тип `unknown`. Ошибка из Server Component приходит как `Error`, а Client Component может бросить любое значение. Прежде чем читать `message` или `digest`, сужай тип через `instanceof Error`. В production `message` у ошибок Server Components обобщённый, а `digest` совпадает с записью в серверных логах.

## Демо: `/demo/errors`

[`ErrorTrigger`](../src/app/[locale]/demo/errors/_components/ErrorTrigger.tsx) — Client Component, который после клика бросает ошибку при рендере:

```tsx
  const [shouldThrow, setShouldThrow] = useState(false)
  if (shouldThrow) throw new Error('Demo error thrown on purpose')
```

Ближайшая граница — `[locale]/error.tsx` — показывает переведённое сообщение. Кнопка «Спробувати знову» вызывает `retry()`, сегмент перерисовывается, `ErrorTrigger` монтируется заново с `shouldThrow = false`. Подпись кнопки `ErrorTrigger` переводится на сервере и приходит пропом, так что островку клиентские сообщения не нужны. Весь сценарий проверяет e2e ([forms-errors.spec.ts](../tests/e2e/forms-errors.spec.ts)): заголовок «Щось пішло не так», клик по «Спробувати знову», кнопка снова на месте. Страница помечена `noindex` и в sitemap не входит.

## `global-error.tsx` — ошибки root layout

Ловит то, до чего не дотягивается `[locale]/error.tsx`: ошибки в самом `[locale]/layout.tsx` и в том, что он рендерит вокруг страницы (`SiteHeader`, `ClientMessages`, `Toaster`). Например, ошибку при рендере бросил Client Component, который рендерит сам layout, как шапку. Ошибка layout во время пререндера сюда не доходит: на ней падает `next build` («Error occurred prerendering page»).

- Файл **заменяет** root layout, пока активен, поэтому рендерит свои `<html>`/`<body>`.
- Глобальные стили не подключаются, поэтому стили инлайновые.
- `metadata` и `generateMetadata` не поддерживаются, потому что это Client Component. Заголовок вкладки задаёт React `<title>`, без него он был бы пустым.
- `useTranslations` здесь не работает: `NextIntlClientProvider` живёт в том самом layout, который упал. Поэтому тексты лежат прямо в файле, в `TEXT` с типом `Record<Locale, …>`: новая локаль без них — ошибка типов.
- Язык известен из URL. `useParams` отдаёт сегмент `[locale]`, `hasLocale` проверяет его, для неизвестного значения остаётся `defaultLocale`:

  ```tsx
    const { locale: param } = useParams<{ locale?: string }>()
    const locale = hasLocale(routing.locales, param) ? param : routing.defaultLocale
    const text = TEXT[locale]
  ```
- `retry` и `ErrorInfo` такие же, как в `error.tsx`.
- `role="alert"` стоит по той же причине, что в `error.tsx`: страница меняется без загрузки, и скринридер иначе промолчит.

e2e ([forms-errors.spec.ts](../tests/e2e/forms-errors.spec.ts)) вызывает `global-error` без правки кода: переключатель языка стоит в root layout, а `document.cookie` в тесте бросает ошибку на второй записи. Её next-intl делает внутри transition переключателя, и только такая ошибка доходит до границы: первая запись идёт в обработчике клика. Проверяется русский текст на `/ru/o-nas`, `lang="ru"`, заголовок вкладки и возврат страницы по «Попробовать снова».

## Логирование

Обе границы пишут `console.error(error)` в `useEffect`. В продакшне подключи трекер:

```tsx
// example: an error tracker in [locale]/error.tsx
useEffect(() => {
  Sentry.captureException(error)
}, [error])
```

- `captureException` принимает любое значение. Если `digest` нужен отдельно, сначала сузь тип: `error instanceof Error && 'digest' in error`.
- Пользователю показывай только переведённый `t('description')`, без `message`.
- В production ошибка Server Component приходит в клиентскую границу без исходного `message`, только с `digest`. Полную серверную ошибку лови на сервере, через `onRequestError` в [`instrumentation.ts`](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation#onrequesterror-optional). Ошибок из `proxy.ts` он не видит (Next.js 16.5.3), хотя документация их обещает: они есть только в логе сервера.
- Ошибки переводов (`MISSING_MESSAGE` и другие) логирует `onError` в `request.ts`, но только на сервере. На клиенте `MISSING_MESSAGE` пишет в консоль обработчик next-intl по умолчанию. См. раздел про `onError` в [01-setup.md](./01-setup.md#ошибки-onerror-и-getmessagefallback).

### Язык в аналитике и отчётах об ошибках

Без настройки `/about`, `/ru/o-nas` и `/uk/pro-nas` в отчёте — три разные страницы. А о 404, которая есть только на одном языке, никто не узнает: `notFound()` — не ошибка, и трекер её не видит. Отправляй язык отдельным полем, а страницу — каноническим путём. `track` и `report` ниже — вызовы твоей аналитики и трекера.

```tsx
// example: src/app/[locale]/_components/PageView.tsx
// in [locale]/layout.tsx: <Suspense><PageView /></Suspense>
'use client'

export function PageView() {
  const locale = useLocale()
  const page = usePathname() // from @/shared/i18n/navigation: '/about' on /ru/o-nas
  useEffect(() => {
    track('page_view', { locale, page })
  }, [locale, page])
  return null
}
```

```tsx
// example: src/app/[locale]/_components/NotFoundReport.tsx
// in [locale]/not-found.tsx: <NotFoundReport />
'use client'

export function NotFoundReport() {
  const locale = useLocale()
  useEffect(() => {
    track('not_found', { locale, url: location.href, referrer: document.referrer })
  }, [locale])
  return null
}
```

```ts
// example: src/instrumentation.ts
import type { Instrumentation } from 'next'
import { hasLocale } from 'next-intl'

import { routing } from '@/shared/i18n/routing'

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  // request.path keeps the query: '/ru?utm=1'
  const segment = request.path.split(/[/?]/)[1]
  const locale = hasLocale(routing.locales, segment) ? segment : routing.defaultLocale
  report(error, { locale, route: context.routePath }) // '/[locale]/about' for every language
}
```

- В `next dev` событие часто приходит дважды, это Strict Mode. В production оно одно, если скрипт аналитики не считает просмотры ещё и сам: автоматический подсчёт выключи.
- Страница 404 отправляет и `page_view`, с адресом, которого нет.
- У поста slug на каждом языке может быть свой, и в отчёте он останется разными страницами (кириллица придёт в виде `%D0%BF…`). Нужен один ключ — отправь со страницы поста его id из CMS.
- Одна ошибка может прийти в `onRequestError` дважды за запрос: так было на страницах, которые читают `searchParams`. Группируй по `digest`.
- В `error.tsx` язык даёт `useLocale()`.

## Опции, которых в шаблоне нет

### `forbidden()` и `unauthorized()` — локализованные 403 и 401

API экспериментальный, нужен `experimental: { authInterrupts: true }`. Страницы лежат рядом с 404: `[locale]/forbidden.tsx` и `[locale]/unauthorized.tsx`. Это такие же Server Components с `useTranslations`, с шапкой и `<html lang>`, а заголовок вкладки берётся из `generateMetadata` страницы. Замер на Next.js 16.5.3:

- страница, которая вызывает `forbidden()` при пререндере, отвечает настоящим 403 (`unauthorized()` — 401) с `noindex` и такой же пустой оболочкой, как у 404;
- проверка прав почти всегда читает `cookies()`, а тогда статус **всегда 200**: посетитель видит переведённую страницу отказа, но не 403. Нужен честный статус — реши в proxy. Заведи страницу, которая только вызывает `forbidden()`, и переписывай на неё запрос без сессии:

  ```tsx
  // example: src/app/[locale]/denied/page.tsx — its 403 is prerendered
  import { forbidden } from 'next/navigation'

  export default function DeniedPage() {
    forbidden()
  }
  ```

  ```ts
  // example: in the proxy() from the 404 recipe above, before `return response`
  if (section === 'orders' && !request.cookies.has('session')) {
    return NextResponse.rewrite(new URL(`/${locale}/denied`, request.url), { headers: response.headers })
  }
  ```

  Это оптимистичная проверка для статуса, права всё равно проверяй рядом с данными;
- в Server Action с JS пользователь видит `[locale]/forbidden.tsx` и POST отвечает 403, а без JS приходит 404 и английская корневая страница, как [у `notFound()`](#notfound-в-server-action);
- в `[locale]/layout.tsx` вызывать нельзя: это root layout.

### `catchError` — граница на уровне компонента

`catchError` из `next/error` (стабилен с Next.js 16.3) создаёт error boundary вокруг любой части дерева, а не только вокруг сегмента маршрута. По документации Next.js `notFound()` и `redirect()` он не перехватывает, состояние ошибки сбрасывает при клиентской навигации, а `retry` у него работает так же, как в `error.tsx`. Пригодится, когда упавший виджет не должен ронять всю страницу.

Пропсы обёртки (кроме `children`) передаются в fallback. Значит, переведённые строки можно отдать пропами из Server Component, как в демо, без клиентских сообщений:

```tsx
// example: not in the template, run on a copy of it
'use client'

import { catchError, type ErrorInfo } from 'next/error'

function WidgetFallback(props: { title: string; retryLabel: string }, { retry }: ErrorInfo) {
  return (
    <div role="alert">
      <p>{props.title}</p>
      <button type="button" onClick={() => retry()}>
        {props.retryLabel}
      </button>
    </div>
  )
}

export default catchError(WidgetFallback)
```

```tsx
// example: usage in a Server Component
const t = await getTranslations('error')

<WidgetBoundary title={t('title')} retryLabel={t('tryAgain')}>
  <Widget />
</WidgetBoundary>
```

### Ленивый `error.tsx`

Документация next-intl советует экспортировать из `error.tsx` ленивую ссылку, чтобы код переводов не грузился сразу. В шаблоне это экономит 0,35 КБ gzip из 209 КБ: next-intl уже лежит в общем чанке из-за навигации. Если в твоём проекте выигрыш больше, не называй файл `Error.tsx`, как в их примере: на macOS и Windows это тот же файл, что `error.tsx`, и сборка падает. Подойдёт `lazy(() => import('./_components/ErrorContent'))`.

## Если Cache Components выключены

Схема та же. `instant` и `ensureStatic` убери: без `cacheComponents` сборка на них падает, а статический маршрут и без них отвечает честным 404. Весь список правок и вариант с `dynamicParams = false`, которому нужен `global-not-found.tsx`, — в [02-app-router.md](./02-app-router.md#если-проект-не-может-включить-cache-components).

Зато `loading.tsx` прямо в `[locale]/` портит статус: `[...rest]` рендерится на каждый запрос, фолбэк запускает стрим раньше `notFound()`, и `/ru/foo` с `/xx/about` отвечают 200 с `noindex`. Неизвестный slug остаётся 404, потому что его страница статическая. С `dynamicParams = false` в layout и он попадает в `[...rest]` и получает 200. Нужен общий лоадер — собери страницы вместе с `loading.tsx` в route group (`[locale]/(site)/`), а `[...rest]` и `opengraph-image.tsx` оставь снаружи.

## Как перенести в свой проект

1. В `request.ts` вызывай `notFound()` для значения `[locale]`, которое не прошло `hasLocale`.
2. Добавь `[locale]/not-found.tsx` (Server Component с `useTranslations`) и `[locale]/[...rest]/page.tsx` с `title` для вкладки.
3. Добавь `src/app/not-found.tsx` со своими `<html lang>`/`<body>` и `<title>` элементом. Он безопасен, только пока есть catch-all из шага 2.
4. На страницы со slug поставь `ensureStatic = 'navigation'`, а их `generateMetadata` для неизвестного slug пусть возвращает `title` страницы 404.
5. Добавь `[locale]/error.tsx` с `Pick<ErrorInfo, 'error' | 'retry'>`. Его namespace должен быть в провайдере root layout.
6. Добавь `global-error.tsx` со своими `<html>`/`<body>`, `<title>` и инлайновыми стилями. Впиши в `TEXT` тексты на своих языках.
7. Если переходишь со старого Next.js, переименуй `unstable_retry` в `retry`. Там, где нужен повторный запрос, замени `reset` на `retry`.
8. Перенеси e2e-проверки: 404 из [routing.spec.ts](../tests/e2e/routing.spec.ts), граница ошибок и `retry` из [forms-errors.spec.ts](../tests/e2e/forms-errors.spec.ts). Как устроены тесты, описано в [14-testing.md](./14-testing.md).
