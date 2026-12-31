# FAQ и грабли

Короткие ответы на вопросы, которые возникают при внедрении, и грабли, которые легко собрать. Поведение проверено на Next.js 16.5.3 и next-intl 4.17.5. Подробности — по ссылкам в каждом ответе. Сниппеты с комментарием `// Example` — образцы для твоего проекта, в шаблоне их нет; остальные — выдержки из кода шаблона.

- [Структура и рендеринг](#структура-и-рендеринг)
- [Переводы на клиенте](#переводы-на-клиенте)
- [Навигация и переключение языка](#навигация-и-переключение-языка)
- [Даты и время](#даты-и-время)
- [Формы, Server Actions, ошибки и 404](#формы-server-actions-ошибки-и-404)
- [Сообщения: организация, источники, новые локали](#сообщения-организация-источники-новые-локали)

## Структура и рендеринг

### Почему нет `src/app/layout.tsx`? Можно вернуть pass-through layout?

Нет. Root layout — тот, над которым нет другого layout. Пока существует `src/app/layout.tsx`, даже пустой `return children`, root layout — он, а `[locale]` становится обычным динамическим сегментом. `next/root-params` видит только сегменты до root layout: `next typegen` записывает в `.next/types/root-params.d.ts` пустую декларацию с комментарием «No root params detected», и `next build` падает на импорте в [`request.ts`](../src/shared/i18n/request.ts) с ошибкой «Export locale doesn't exist in target module». `tsc` этого не ловит: без root params Next.js оставляет `next/root-params` без типов, и `rootParams.locale` получает тип `any`.

Поэтому `<html>`/`<body>` есть ровно в трёх файлах:

- [`src/app/[locale]/layout.tsx`](../src/app/[locale]/layout.tsx) — root layout, `lang` и `dir` берутся из локали;
- [`src/app/not-found.tsx`](../src/app/not-found.tsx) — английская 404 для путей, которые matcher proxy пропускает и у которых нет локали (`/api/foo`, `/unknown.txt`). Layout над ней нет, поэтому `<html lang="en">` она рендерит сама;
- [`src/app/global-error.tsx`](../src/app/global-error.tsx) — заменяет root layout, когда падает он сам. `NextIntlClientProvider` находится ниже, поэтому `useTranslations` там не работает: язык файл берёт из URL (`useParams`), а тексты на всех языках хранит в себе.

`/xx/about` ни в один корневой файл не попадает: proxy считает его путём без префикса, и запрос получает локализованную 404.

Подробно — [02-app-router.md](./02-app-router.md) и [09-error-pages.md](./09-error-pages.md#какой-url-куда-попадает).

### Что Cache Components меняют для локализации?

`cacheComponents: true` и `partialPrefetching: true` — настройки, с которыми `create-next-app` 16.5 создаёт проект, и шаблон живёт с ними же. На локализованном сайте это задевает несколько мест:

- **Локали и slug.** `dynamicParams = false` не поддерживается. Неизвестную локаль отсекает `notFound()` в [`request.ts`](../src/shared/i18n/request.ts), а честный 404 на неизвестный slug даёт `ensureStatic` ([ниже](#неизвестный-slug-отдаёт-200-вместо-404)).
- **Текущее время.** `new Date()` при пререндере роняет сборку, поэтому в `request.ts` нет `now` ([ниже](#сборка-падает-на-new-date-или-относительное-время-расходится-при-гидрации)).
- **Cookie и заголовки.** В `request.ts` их читать нельзя, на странице — только под `<Suspense>` ([ниже](#сборка-падает-encountered-uncached-or-runtime-data-during-prerendering)).
- **Навигация.** У `en` нет префикса, и роутеру нужен `optimisticRouting: false` ([ниже](#после-переключения-на-язык-по-умолчанию--404-префетчей-в-консоли)).
- **OG-картинка.** Загрузчик шрифта помечен `'use cache'`, иначе картинка рендерится на каждый запрос.

Полный разбор — [02-app-router.md](./02-app-router.md#cache-components).

### `useTranslations` падает: «not callable within an async component» или «No intl context found»

`useTranslations` — не «только клиентский» хук. next-intl подставляет реализацию по месту выполнения:

| Где вызываешь | Что использовать |
|---|---|
| `async` Server Component | `await getTranslations('ns')`. Хуки в async-компонентах запрещены, отсюда «`useTranslations` is not callable within an async component» |
| Не-async Server Component | `useTranslations('ns')` работает на сервере, сообщения на клиент не уходят. Так сделан [`[locale]/not-found.tsx`](../src/app/[locale]/not-found.tsx) |
| Client Component (`'use client'`) | `useTranslations('ns')`, но namespace должен прийти от провайдера (см. следующий раздел). Если провайдера над компонентом нет вовсе, получишь «No intl context found» |

```tsx
export default function NotFound() {
  const t = useTranslations('notFound')
```

Учти: не-async компонент без директивы становится клиентским, если его импортирует Client Component. Тогда ему тоже нужны сообщения на клиенте. Таблица целиком — в [03-translations.md](./03-translations.md).

### Сборка падает: «encountered uncached or runtime data during prerendering»

Текст ошибки: «`fetch(...)`, `cookies()`, `headers()`, `params`, `searchParams`, or `connection()` accessed outside of `<Suspense>` prevents the route from being prerendered». Если она называет одну страницу, та читает данные запроса вне `<Suspense>`: `cookies()`, `searchParams`, некешированный `fetch` или `params` маршрута без `generateStaticParams`. Если сразу много страниц, причина почти наверняка в `request.ts`: он выполняется при рендере каждой. Проверь три места:

1. **`cookies()` или `headers()` в `getRequestConfig`.** Часовой пояс, тема, пользователь — всё это читай не в конфиге, а в маленьком компоненте под `<Suspense>` ([05-formatting.md](./05-formatting.md#часовой-пояс)). В конфиге cookie можно читать только для [раздела без языка в URL](./02-app-router.md#раздел-на-языке-пользователя).
2. **`await requestLocale`.** Этот устаревший параметр читает `headers()`. Локаль бери из аргумента `locale` (явный override) и из `rootParams.locale()`, как в [`request.ts`](../src/shared/i18n/request.ts) шаблона.
3. **`fetch` сообщений без `'use cache'`.** Как загружать словари из CMS — [ниже](#как-подключить-переводы-из-cms-или-tms).

Похожая ошибка «A required root parameter (locale) was not provided in generateStaticParams» значит, что в `[locale]/layout.tsx` нет `generateStaticParams`. А «encountered URL data `usePathname()` in a Client Component outside of `<Suspense>`» — про клиентский хук, который читает URL (`usePathname`, `useParams`, `useSelectedLayoutSegment`) на маршруте без `generateStaticParams`. Поставь такой компонент под `<Suspense>`, как `NavLink` и `LangSwitcher` в [`SiteHeader.tsx`](../src/widgets/site-header/ui/SiteHeader.tsx).

Без Cache Components сборка с `cookies()`, `headers()` или `requestLocale` в конфиге проходит, но все страницы молча становятся динамическими: `ƒ` вместо `●` в выводе `next build`. Там хватает даже деструктуризации `requestLocale` без чтения. Если переносишь код со старым паттерном (`setRequestLocale` в каждой странице и `requestLocale` в `request.ts`), убери оба: с root params они не нужны.

### `next dev` ругается на `<Suspense>`, а сборка проходит

«Next.js encountered URL data during prerendering or a navigation» появляется, когда страница читает `params` вне `<Suspense>`, а `generateStaticParams` у маршрута есть. Это не ошибка рендера, а проверка мгновенной навигации, и делает её только `next dev`. С `searchParams` вне `<Suspense>` падает уже сборка (раздел выше). Выхода два:

- `<Suspense>` вокруг куска, который зависит от данных запроса. Подходит виджетам, а не основному тексту: длинный текст под `<Suspense>` без JavaScript не виден ([02-app-router.md](./02-app-router.md#404-ensurestatic-и-instant));
- `export const instant = false`. Так сделана страница поста [`blog/[slug]/page.tsx`](../src/app/[locale]/blog/[slug]/page.tsx): она целиком статическая, а мгновенный переход дают ссылки с `prefetch` в списке ([11-dynamic-routes.md](./11-dynamic-routes.md)).

### Где `next/root-params` недоступен и что будет, если забыть

Root params читаются только в Server Components и в функциях с `'use cache'`, которые они вызывают. Next.js не поддерживает их в Server Actions и в Route Handlers (для последних поддержку обещают позже). Metadata-маршруты картинок (`opengraph-image`) документация Next.js называет особыми Route Handlers, поэтому в [`[locale]/opengraph-image.tsx`](../src/app/[locale]/opengraph-image.tsx) локаль берётся из `params`. Server Action, который вызывает `getTranslations('ns')` без локали, отвечает `500`, а Route Handler с `generateStaticParams` роняет сборку: «used `import('next/root-params').locale()` inside a Route Handler».

Решение — передать локаль явно. Тогда `request.ts` возьмёт её как override:

```ts
  const locale = hasLocale(routing.locales, requestedLocale)
    ? requestedLocale
    : routing.defaultLocale
  const t = await getTranslations({ locale, namespace: 'contact.errors' })
```

**`unstable_cache` ведёт себя хуже: ошибки не будет.** Прямой вызов `rootParams.locale()` в нём падает, а `getTranslations('ns')` молча отдаёт всем языкам перевод, который посчитан первым. Бери `'use cache'` или передавай локаль аргументом ([02-app-router.md](./02-app-router.md#unstable_cache-путает-языки)).

Откуда action берёт `requestedLocale` — в разделе про `.bind` ниже и в [12-server-actions.md](./12-server-actions.md). Образец Route Handler — RSS-лента [`blog/rss.xml/route.ts`](../src/app/[locale]/blog/rss.xml/route.ts).

## Переводы на клиенте

### В Client Component вместо текста виден `contactForm.submit`, в консоли — `MISSING_MESSAGE`

На клиент не передан нужный namespace. Layout отдаёт клиенту только `error` (для `error.tsx`):

```tsx
        {/* Client Components of the whole tree get ONLY `error` (for
            [locale]/error.tsx). Page islands get their namespaces from a
            <ClientMessages> on their page (see contact/page.tsx). */}
        <ClientMessages namespaces={['error']}>
```

Всё остальное страница передаёт сама, оборачивая островок в свой [`<ClientMessages>`](../src/shared/i18n/ClientMessages.tsx):

```tsx
      {/* Only this page ships `contactForm` — the form's own namespace — to
          the client. `contact` (title, intro, errors) stays on the server:
          the action returns already translated error strings. */}
      <ClientMessages namespaces={['contactForm']}>
        {/* Server Actions can't read next/root-params, so the locale is bound
            here, on the server, and the action translates its errors with it. */}
        <ContactForm action={submitContact.bind(null, locale)} />
      </ClientMessages>
```

Удобно держать строки клиентского островка в отдельном namespace (`contactForm`), а серверные — в своём (`contact`). Тогда на клиент уходит ровно то, что нужно форме.

Две грабли:

- **Вложенный `NextIntlClientProvider` заменяет `messages` родителя, а не сливается с ними.** Под `<ClientMessages namespaces={['contactForm']}>` namespace `error` из layout уже недоступен. Перечисляй все namespace, которые нужны поддереву. `locale`, `timeZone` и `formats` при этом наследуются из `request.ts`.
- **`onError` и `getMessageFallback` из `request.ts` работают только на сервере.** Функции не сериализуются, поэтому на клиенте действует поведение next-intl по умолчанию: `console.error` и текст `namespace.key`. e2e-фикстура валит тест на любой ошибке в консоли, и такие пропуски ловятся сами ([14-testing.md](./14-testing.md)).

Если островку нужны одна-две строки, проще передать уже переведённый текст пропом. Так сделаны `LangSwitcher` (`label`, `options`) и `ErrorTrigger` (`label`).

### Как переводить тосты и обработчики вне React

`toast()` вызывается из обработчика, а `t` берётся из хука в замыкании компонента. Так работает `ContactForm`, `send` — клиентская обёртка над Server Action:

```tsx
      const next = await action(previous, formData)
      if (next.status === 'success') toast.success(t('successToast'))
```

В `useEffect` такой toast не ставь: с Cache Components эффекты страницы запускаются снова, когда посетитель на неё возвращается ([12-server-actions.md](./12-server-actions.md#клиент-useactionstate-и-toast)).

Для ошибок от сервера удобнее, чтобы Server Action сразу вернул переведённую строку: `submitContact` переводит ошибки валидации через `getTranslations({ locale, namespace: 'contact.errors' })`, поэтому namespace `contact` на клиент не уходит. Глобальный обработчик (axios interceptor, WebSocket) оформи как клиентский компонент под провайдером: он вызывает `useTranslations` и подписывается на события в `useEffect` с `[t]` в зависимостях. Его namespace тоже нужно передать на клиент. При строгой типизации ключей `t(code)` с произвольной строкой не скомпилируется: сначала сузь `code` до известного union.

### Календарь из библиотеки на русской странице — по-английски

Провайдер next-intl действует только на next-intl. У библиотеки компонентов локаль своя, и без настройки это английский (DayPicker) или язык браузера (React Aria). Посетитель с английским браузером видит на `/ru` календарь с `December 2026` и `Su Mo Tu`, поле даты с `mm/dd/yyyy`, а скринридер читает ему «Go to the Previous Month». Передай локаль каждой библиотеке, у которой есть свои тексты, даты или числа.

**DayPicker.** Сделай обёртку и ставь на страницы её:

```tsx
'use client'
// Example — src/shared/ui/Calendar.tsx, npm install @daypicker/react
import { DayPicker, type DayPickerProps } from '@daypicker/react'
import { type DayPickerLocale, enUS, ru, uk } from '@daypicker/react/locale'
import { type Locale, useLocale } from 'next-intl'
import { use } from 'react'
import { browser } from 'react-dom'

import { TEXT_DIRECTION } from '@/shared/config/locales'

import '@daypicker/react/style.css'

// A Record: a locale added to routing.ts is a type error until it is here too.
const LOCALES: Record<Locale, DayPickerLocale> = { en: enUS, ru, uk }

export function Calendar(props: DayPickerProps) {
  use(browser()) // the calendar marks today, so only the browser can render it
  const locale = useLocale()
  // `dir` turns the arrows around in Arabic: DayPicker doesn't read <html dir>.
  return <DayPicker {...props} locale={LOCALES[locale]} dir={TEXT_DIRECTION[locale]} />
}
```

```tsx
// Example — on a page
<Suspense fallback={<div className="h-86" />}>
  <Calendar mode="single" fixedWeeks />
</Suspense>
```

- **Без `<Suspense>` и `use(browser())` сборка останавливается** на «unstable value `new Date()`»: календарь читает текущее время, чтобы отметить сегодняшний день. Зачем нужны оба — в [05-formatting.md](./05-formatting.md#живое-время-usenow-в-клиентском-островке). `fallback` держит место: с `fixedWeeks` высота календаря всегда 344 px, это `h-86`.
- **Импортируй языки поимённо.** Весь набор (`import * as locales`) добавляет странице больше 100 КБ gzip.
- `react-day-picker` — прежнее имя того же пакета, импорты у него такие же.

**React Aria.** Хватит одного провайдера в layout, внутри `<ClientMessages>`:

```tsx
'use client'
// Example — src/shared/ui/AriaLocale.tsx, npm install react-aria-components
import { useLocale } from 'next-intl'
import type { ReactNode } from 'react'
import { I18nProvider } from 'react-aria-components/I18nProvider'

export function AriaLocale({ children }: { children: ReactNode }) {
  return <I18nProvider locale={useLocale()}>{children}</I18nProvider>
}
```

```tsx
// Example — src/app/[locale]/layout.tsx
<main className="flex-1 container mx-auto px-4 py-8">
  <AriaLocale>{children}</AriaLocale>
</main>
```

`DateField` тоже читает текущее время, и ему нужны `<Suspense>` и `use(browser())`. `NumberField` обходится без них.

**Грабли: `NumberField` портит число и с правильной локалью.** На `/ru` он не принимает точку, и из `12.50` получается 1250. На `/en` то же происходит с `12,50`. Ошибки в обоих случаях нет, поэтому для цен бери [поле с `parseDecimal`](./12-server-actions.md#числа-которые-вводит-человек).

Проверено с `@daypicker/react` 10.0.3 и `react-aria-components` 1.23.0 в Chromium, Firefox и WebKit. В других библиотеках ищи проп `locale` или свой провайдер локали.

### Посетитель включил перевод в браузере, и текст застыл или страница упала

Переводчик заменяет текст на странице своими элементами `<font>`, а React об этом не знает. Если меняется текст, который стоит рядом с другим элементом, на экране остаётся старый: посетитель вводит имя Zoe, а там по-прежнему «Привет, Alex!». Если такой текст исчезает, React бросает `NotFoundError`, и вместо страницы открывается `error.tsx`.

Дай собственный элемент каждому тексту, который меняется, появляется или исчезает рядом с другими узлами. Так обёрнуты строки в [`PluralsPlayground`](../src/app/[locale]/demo/plurals/_components/PluralsPlayground.tsx).

```tsx
// Example: {saving && t('saving')} without the <span> replaces the page with error.tsx
<button onClick={toggle}>
  {saving && <span>{t('saving')}</span>}
  <b>{t('save')}</b>
</button>
```

- Если текст в элементе один (`<button>{pending ? t('submitting') : t('submit')}</button>`), обёртка не нужна.
- На названиях языков, брендах и коде ставь `translate="no"`, как на [`LangSwitcher`](../src/features/locale-switch/ui/LangSwitcher.tsx).
- Не запрещай перевод всему сайту: он нужен тем, чьего языка у тебя нет.

Проверено в Chromium, Firefox и WebKit с имитацией переводчика, которая заменяет текстовые узлы на `<font>`. С настоящим Google Translate не проверялось.

## Навигация и переключение языка

### При смене языка в Network виден `/en/…`, хотя `localePrefix: 'as-needed'`

Так и задумано. `useRouter().replace(…, { locale })` и `<Link locale>` из next-intl при смене локали всегда строят адрес с префиксом (`forcePrefix`), даже для default-локали: `/en/about`. Proxy отвечает на него редиректом `307` на `/about`. Пока страница не гидрирована, cookie по такому переходу обновит именно proxy. Итоговый URL — без префикса. Если `/en/…` остался в адресной строке, значит, запрос не прошёл через proxy: проверь `matcher` в [`src/proxy.ts`](../src/proxy.ts).

### После переключения языка — 404 или язык молча не меняется

`pathname` взят из `next/navigation`. Он содержит префикс и локализованный сегмент (`/ru/o-nas`), и next-intl добавляет к нему новый префикс:

- ru → uk: `/uk/ru/o-nas` — `404`;
- ru → en: `/en/ru/o-nas` → `307` на `/ru/o-nas` — язык не сменился, ошибки нет.

`usePathname` из `@/shared/i18n/navigation` возвращает канонический путь (`/about`). Для динамических маршрутов к нему нужны `params`, для сохранения query — `query`:

```tsx
                  // @ts-expect-error -- see href
                  router.replace({ pathname, params, query }, { locale })
```

`@ts-expect-error` нужен, потому что TypeScript не может доказать, что `params` подходят к `pathname`. Полный разбор — [06-navigation.md](./06-navigation.md).

### После переключения на язык по умолчанию — 404 префетчей в консоли

Клиентский роутер Next.js предсказывает маршрут URL, который ещё не запрашивал. О rewrite в proxy он не знает: после `/ru` он принимает `/about` без префикса за `[locale] = about`, и префетчи получают `404`. В проекте без Cache Components с открытым списком параметров хуже: быстрый клик по ссылке после смены языка оставлял пустую страницу.

Лечит `experimental: { optimisticRouting: false }`, в [`next.config.ts`](../next.config.ts) шаблона он стоит. С ним в замере не было ни одного `404` и ни одной пустой страницы. При обновлении Next.js проверь, нужен ли он ещё.

Проблема бывает только с `localePrefix: 'as-needed'`, с `'always'` её нет. Issue Next.js: [#96893](https://github.com/vercel/next.js/issues/96893), [#102906](https://github.com/vercel/next.js/issues/102906).

### `/about?tab=1` ведёт на `/ru/about?tab=1` вместо `/ru/o-nas?tab=1`

next-intl сопоставляет с `pathnames` только pathname. Строка с query или hash не совпадает с ключом `/about`, и маппинг пропускается. [`@/shared/ui/Link`](../src/shared/ui/Link.tsx) и `localizePath` раскладывают такую строку в объект `{ pathname, query, hash }` через `splitHref` из [`shared/lib/href.ts`](../src/shared/lib/href.ts). Для `router.push` и `redirect` из `@/shared/i18n/navigation` то же делает `internalHref('/about?tab=1')` оттуда же. `#hash` при этом отбрасывается. Адрес от посетителя (`?returnTo=…`) `internalHref` не проверяет, проверь его сам до вызова.

### Почему `LangSwitcher` не использует `useSearchParams`

На пререндеренной странице `useSearchParams` переводит клиентское дерево до ближайшего `<Suspense>` в клиентский рендер. Переключатель в шапке обёрнут в `<Suspense>`, поэтому сборка прошла бы, но меню языков пропало бы из статического HTML, а с ним и смена языка без JS. Query нужен только в момент смены, поэтому [`LangSwitcher`](../src/features/locale-switch/ui/LangSwitcher.tsx) читает `window.location.search` в `onClick`.

### Язык не запоминается после перезапуска браузера, а `/` уводит на прошлый язык

Это два свойства cookie `NEXT_LOCALE`:

- **Она сессионная.** `localeCookie` в [`routing.ts`](../src/shared/i18n/routing.ts) не задан, и это дефолт next-intl 4. Proxy ставит cookie на document-запрос, когда локаль URL расходится с cookie или, если cookie нет, с `Accept-Language`. Например, англоязычный браузер пришёл из поиска на `/ru/…`. Значит, cookie получают и те, кто язык не выбирал, поэтому долгоживущая cookie — вопрос согласия по GDPR/ePrivacy. Включается явно: `localeCookie: { maxAge: … }`.
- **`/` и любой другой URL без префикса редиректят по ней.** При `localeDetection: true` и `localePrefix: 'as-needed'` сначала смотрится cookie, потом `Accept-Language`. После переключения на uk запрос `/` до конца сессии ведёт на `/uk`, а `/about` — на `/uk/pro-nas`.

Подробнее, включая «выставить язык пользователя после логина», — [13-locale-persistence.md](./13-locale-persistence.md).

### Почему в переключателе нет флагов

Флаг обозначает страну, а не язык: 🇬🇧 не подходит англоязычным из США, Канады или Австралии. Поэтому [`LOCALE_NATIVE_NAMES`](../src/shared/config/locales.ts) показывает каждый язык на нём самом («English», «Русский», «Українська»), как портал wikipedia.org. Имена вычисляет `Intl.DisplayNames`, и для любой новой локали они получаются автоматически. С `languageDisplay: 'standard'` регион стоит в скобках: «Português (Portugal)», «Deutsch (Österreich)». У `zh-Hans` получается «中文（简体）» вместо привычного «简体中文»: такое имя допиши в `LOCALE_NATIVE_NAMES` вручную. Считаются они на сервере и приходят в `LangSwitcher` пропами. Так ICU-данные Node и браузера не могут разойтись при гидрации.

## Даты и время

### Сборка падает на `new Date()`, или относительное время расходится при гидрации

«Next.js encountered the unstable value `new Date()` while prerendering» — код читает текущее время при пререндере. В next-intl это `format.relativeTime(date)` без второго аргумента, `getNow()` и `now: new Date()` в `request.ts`.

- **На сервере** передай опорную дату, как в [`demo/formats`](../src/app/[locale]/demo/formats/page.tsx): `format.relativeTime(SAMPLE_DATE, SAMPLE_RANGE_END)`. Нужно «2 дня назад» от сегодняшнего дня — считай внутри функции с `'use cache'` и `cacheLife('hours')`.
- **На клиенте** — островок с `useNow` под `<Suspense>`, который рисует только браузер:

```tsx
export function LiveRelativeTime({ date }: { date: Date }) {
  use(browser())
  const format = useFormatter()
  const now = useNow({ updateInterval: 1000 })

  return <time dateTime={date.toISOString()}>{format.relativeTime(date, now)}</time>
}
```

Без `use(browser())` островок безопасен только на полностью статической странице. Если на ней есть хоть один кусок с `cookies()` или `io()`, даже соседний, островок отрендерит и сервер, и к гидрации секунды успеют измениться: React error #418. Рецепты и замеры — [05-formatting.md](./05-formatting.md#относительное-время-и-now).

### Hydration mismatch на дате или цене, причём только в Safari или только в Chrome

Клиентский компонент форматирует значение дважды: на сервере по ICU Node, при гидрации по ICU браузера. Данные расходятся. `dateTime(date, 'short')` в ru — «15 мар. 2026 г.» в Node и «15 марта 2026 г.» в WebKit, гривна — «99,95 ₴» в Node и «99,95 грн.» в Chromium. Форматируй в Server Component и передавай островку готовую строку. Таблица расхождений — [05-formatting.md](./05-formatting.md#getformatter-и-useformatter).

### `{date, date, short}` в сообщении выглядит не так, как в документации ICU

Глобальный формат, названный как встроенный стиль ICU (`short`, `long`, `currency`, `percent`), перекрывает этот стиль и внутри сообщений. В шаблоне `dateTime.short` — это `{ day: 'numeric', month: 'short', year: 'numeric' }`, поэтому `{d, date, short}` для en даёт `Mar 15, 2026`, а не ICU-шное `3/15/26`. Если нужен встроенный стиль, назови свой формат иначе.

## Формы, Server Actions, ошибки и 404

### Форма без JS зависает, сервер грузит CPU на 100% — `.bind` рядом с `useActionState`

Root params в Server Action недоступны, поэтому локаль приходит первым, привязанным аргументом. Привязывай её **в Server Component** (на странице) и передавай форме готовый action пропом, как в `contact/page.tsx` выше. Документация Next.js разрешает `.bind` и в Client Component. Но если `submitContact.bind(null, locale)` вызывается при рендере в том же компоненте, что и `useActionState`, отправка формы без JS вешает сервер: ответа нет, `next-server` занимает целое ядро CPU и перестаёт отвечать на любые запросы. Хватает одного такого POST. Причина — в [12-server-actions.md](./12-server-actions.md).

Привязанные аргументы проходят через клиент, поэтому action проверяет локаль через `hasLocale`. Отправку без JS проверяет e2e ([`forms-errors.spec.ts`](../tests/e2e/forms-errors.spec.ts)).

### После ошибки валидации поля формы очищаются

React сбрасывает неконтролируемые поля `<form action={…}>` после завершения action. Это происходит и тогда, когда action вернул ошибку валидации: для React это обычный `return`. Поэтому `submitContact` в состоянии с ошибкой возвращает введённые `values`, а форма подставляет их в `defaultValue`:

```tsx
  // React resets the form after every action; defaultValue restores the
  // submitted values on error, and an empty form after success.
  const values = state.status === 'error' ? state.values : undefined
```

После успеха `values` нет, и форма очищается, как и должна.

### Кнопка «Try again» в `error.tsx` падает с `TypeError`

Компонент ждёт проп `unstable_retry` из Next.js 16.2. С 16.3 он называется `retry`, алиаса нет: старое имя приходит как `undefined`, и клик падает. Типизируй пропы из `next/error`, тогда tsc поймает такое переименование:

```tsx
export default function ErrorBoundary({ error, retry }: Pick<ErrorInfo, 'error' | 'retry'>) {
```

`retry()` заново запрашивает и рендерит сегмент, а `reset()` сбрасывает ошибку и перерисовывает сегмент без повторного запроса. `error` имеет тип `unknown`, потому что бросить можно что угодно. Живой пример — `/demo/errors`, подробности — [09-error-pages.md](./09-error-pages.md).

### Неизвестный slug отдаёт `200` вместо `404`

Это soft 404. Статус фиксируется, когда начинается стрим ответа. С Cache Components и `partialPrefetching` Next.js сначала отдаёт оболочку страницы, и к моменту `notFound()` статус `200` уже ушёл. Первый запрос неизвестного slug получает `200` с `<meta name="robots" content="noindex">`, повторные — `404` из кеша.

Шаблон отвечает `404` сразу благодаря экспорту в [`blog/[slug]/page.tsx`](../src/app/[locale]/blog/[slug]/page.tsx):

```tsx
export const ensureStatic = 'navigation'
```

Next.js тогда ждёт готовую статическую страницу. Список slug может оставаться открытым, но маршрут не должен читать данные запроса, а `generateStaticParams` обязан вернуть хотя бы один элемент ([условия](./02-app-router.md#404-ensurestatic-и-instant)). Если данные запроса нужны, проверяй slug в proxy ([рецепт](./09-error-pages.md#когда-вместо-404-приходит-200)).

В проекте без Cache Components `ensureStatic` роняет сборку, но статическая страница отвечает `404` и без него. Там берегись `loading.tsx` прямо в `[locale]/`: с ним `200` получают `/ru/foo` и `/xx/about` ([09-error-pages.md](./09-error-pages.md#если-cache-components-выключены)).

### Пост опубликован, а его адрес всё ещё отдаёт `404`

Адрес открыли до публикации, и 404 закешировалась, как обычная страница. Сбрось её вместе с постами: `revalidateTag('posts', { expire: 0 })` в вебхуке CMS. С профилем `'max'` старая 404 придёт ещё раз. Варианты и цена — в [11-dynamic-routes.md](./11-dynamic-routes.md#сброс-вебхук-cms).

### `curl` на 404 показывает пустой `<body>` — что-то сломано?

Нет. Любая 404 шаблона, от `/ru/foo` до `/unknown.txt`, приходит оболочкой `<html id="__next_error__">` с пустым `<body>`, а разметку браузер рисует из RSC payload. Статус `404` и `noindex` в ответе есть. Содержимое, `lang` и заголовок вкладки проверяй в браузере, как e2e. Замеры — в [09-error-pages.md](./09-error-pages.md#как-выглядит-ответ-404).

## Сообщения: организация, источники, новые локали

### Как разбить messages по фичам?

Документация next-intl советует сначала попробовать редакторные инструменты для одного большого файла. Разбивать стоит, когда переводами независимо владеют разные команды. Если разбиваешь, делай файл на группу namespace'ов, а не дерево с пересекающимися ключами. Пример структуры (в шаблоне один файл на локаль):

```
src/shared/i18n/messages/
  en/  common.json  contact.json  …
  ru/  common.json  contact.json  …
```

Каждый файл содержит целые namespace'ы (`contact.json` → `{ "contact": { … } }`). Тогда хватит обычного spread, как в документации next-intl. Fallback между локалями по ключам делает `mergeMessages` в [`load-messages.ts`](../src/shared/i18n/load-messages.ts), и он продолжит работать поверх собранного объекта.

```ts
// Example — src/shared/i18n/load-messages.ts
// Spread is shallow: namespaces must not repeat across files, or the later file wins.
async function importLocale(locale: Locale): Promise<Messages> {
  return {
    ...(await import(`./messages/${locale}/common.json`)).default,
    ...(await import(`./messages/${locale}/contact.json`)).default,
  }
}

export async function loadMessages(locale: Locale): Promise<Messages> {
  const messages = await importLocale(locale)
  if (locale === routing.defaultLocale) return messages
  return mergeMessages(await importLocale(routing.defaultLocale), messages) as Messages
}
```

Что ещё поменять (проверено на копии шаблона: typecheck со строгими ICU-аргументами, unit, сборка и e2e-обход страниц проходят):

- [`src/global.d.ts`](../src/global.d.ts): `Messages: typeof common & typeof contact` из `import type common from './shared/i18n/messages/en/common.json'` и остальных файлов;
- [`next.config.ts`](../next.config.ts): `createMessagesDeclaration` принимает массив путей ко всем `en/*.json`;
- [`.gitignore`](../.gitignore): маска `messages/*.d.json.ts` не видит подпапок, замени на `messages/**/*.d.json.ts`, а старый `en.d.json.ts` удали: пока он лежит на диске, tsc не заметит импортов удалённого `en.json`;
- [`scripts/check-translations.ts`](../scripts/check-translations.ts): `loadLocale` читает `${locale}.json` — научи его собирать каталог. Если каталога нет, пусть читает файл, как сейчас: так лежат словари в его unit-тесте;
- [`tests/unit/messages.test.ts`](../tests/unit/messages.test.ts): импортирует `messages/${locale}.json` — укажи файл, в котором лежит `notFound`;
- [`tests/e2e/i18n.spec.ts`](../tests/e2e/i18n.spec.ts): импортирует `en.json` ради первых ключей namespace'ов — собери объект из новых файлов.

### Как подключить переводы из CMS или TMS?

Сначала реши, что именно приходит из CMS.

**UI-строки (вместо JSON в репозитории)** загружай в `loadMessages`. Определение локали в `getRequestConfig` при этом не меняется:

```ts
// Example — src/shared/i18n/load-messages.ts reading a remote source
async function fetchMessages(locale: Locale): Promise<Messages> {
  const response = await fetch(`${process.env.CMS_URL}/messages/${locale}`)
  if (!response.ok) throw new Error(`Messages for "${locale}": HTTP ${response.status}`)
  return response.json()
}

export async function loadMessages(locale: Locale): Promise<Messages> {
  const messages = await fetchMessages(locale)
  if (locale === routing.defaultLocale) return messages
  return mergeMessages(await fetchMessages(routing.defaultLocale), messages) as Messages
}
```

Кеш добавь в `request.ts`. `cacheLife` и `cacheTag` работают только внутри Next.js, а `loadMessages` нужен ещё письмам, cron и тестам:

```ts
// Example — src/shared/i18n/request.ts; `messages: await getCachedMessages(locale)` in the config
import { cacheLife, cacheTag } from 'next/cache'
import type { Locale } from 'next-intl'

async function getCachedMessages(locale: Locale) {
  'use cache'
  cacheLife('hours')
  // The second tag: every dictionary contains the fallback texts of the default locale.
  cacheTag(`messages:${locale}`, `messages:${routing.defaultLocale}`)
  return loadMessages(locale)
}
```

- Без `'use cache'` сборка падает: «encountered uncached or runtime data». С ним все страницы остаются статическими.
- Срок кеша словаря становится сроком каждой страницы: с `cacheLife('hours')` сервер отвечает `Cache-Control: s-maxage=3600, stale-while-revalidate=82800`.
- Чтобы новый перевод не ждал час, CMS дёргает webhook — Route Handler, который проверяет секрет и вызывает `revalidateTag` для языка правки, например `revalidateTag('messages:ru', 'max')`. Проверено: первый запрос после него ещё получает старый текст, следующий — новый. Если CMS в этот момент лежит, посетители продолжают видеть старые страницы с `200`.
- **Тегов два, чтобы правка одного слова не сбрасывала весь сайт.** После `revalidateTag('messages:ru', 'max')` обновляются только страницы `/ru/…`, остальные языки остаются `HIT`. Тег дефолтной локали стоит на каждом словаре, потому что в каждом лежит её запасной текст: исправил английскую строку — обновятся все языки, в том числе украинские страницы, где она показана вместо перевода. Локаль приходит в [вебхук](./11-dynamic-routes.md#сброс-вебхук-cms) снаружи, поэтому сначала проверь её:

  ```ts
  // Example — in the webhook, after the check of the secret
  const { locale } = await request.json()
  if (!hasLocale(routing.locales, locale)) return new Response(null, { status: 400 })

  revalidateTag(`messages:${locale}`, 'max')
  ```
- Тип `Messages` выводится из локального `en.json`. Держи выгрузку из CMS в репозитории как контракт и гоняй по ней `check:translations`, иначе ключи и ICU-аргументы никто не проверит. Другую папку и её локали передай аргументами, исходная — первой: `npm run check:translations -- ./export en ru uk`.
- Выгружай из TMS вложенный JSON. Плоский ключ `"home.title"` next-intl не найдёт, проверка сообщит `a dot in the key`.
- Непереведённые строки Lokalise по умолчанию выгружает пустыми, и вместо них покажется английский текст. Crowdin по умолчанию подставляет исходный текст: такой пропуск проверка не заметит.
- Не глотай ошибку CMS: лучше упавшая сборка, чем сайт с ключами вместо текста.

**Контент страниц** (статьи, товары) не смешивай с UI-строками. Страница читает локаль через `getLocale()` и передаёт её источнику данных. В шаблоне источник — заглушка [`entities/post`](../src/entities/post/api/posts.ts):

```tsx
  const slug = await getSlug(params)
  const locale = await getLocale()
  const post = findPost(locale, slug)
  if (!post) notFound()
```

В реальном проекте `findPost` становится запросом к CMS в функции с `'use cache'`: некешированные данные `ensureStatic` на странице не пропустит. Свой slug у каждого языка, посты без перевода и сброс кеша — [11-dynamic-routes.md](./11-dynamic-routes.md), hreflang для них — [07-metadata-seo.md](./07-metadata-seo.md).

### Где держать длинный текст: политика, условия, «О нас»

Политику конфиденциальности на три экрана в `ru.json` не положишь: абзацы, списки и ссылки превратятся в десятки ключей. Держи такой текст в MDX, по файлу на язык рядом со страницей.

```bash
npm install @next/mdx@16.5.3 @mdx-js/loader @mdx-js/react @types/mdx   # @next/mdx in the version of next
```

```ts
// example: next.config.ts
import createMDX from '@next/mdx'

const withMDX = createMDX()

export default withNextIntl(withMDX(nextConfig))
```

```tsx
// example: src/mdx-components.tsx
import type { MDXComponents } from 'mdx/types'

import Link from '@/shared/ui/Link'

const components: MDXComponents = {
  // [about us](/about) gets the locale and the localized path: /ru/o-nas.
  a: ({ href = '', children }) => (
    <Link href={href} className="text-blue-600 underline">
      {children}
    </Link>
  ),
  // Tailwind resets headings and lists to plain text.
  h1: ({ children }) => <h1 className="text-3xl font-bold">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-6 text-xl font-semibold">{children}</h2>,
  ul: ({ children }) => <ul className="list-disc ps-6">{children}</ul>,
}

export function useMDXComponents(): MDXComponents {
  return components
}
```

Без этого файла сборка падает. А строка с `a` нужна для ссылок: без неё `[о нас](/about)` в русском тексте ведёт на `/about`, а не на `/ru/o-nas`. То же касается текста из CMS: внутренние ссылки в нём рендерь через `Link`.

```mdx
{/* example: src/app/[locale]/privacy/_content/ru.mdx, next to en.mdx and uk.mdx */}
export const metadata = {
  title: 'Политика конфиденциальности',
  description: 'Какие данные мы собираем и зачем.',
}

# Политика конфиденциальности

Кто мы — [на странице «О нас»](/about).

## Что мы храним

- имя и адрес почты из формы;
- текст сообщения.
```

```tsx
// example: src/app/[locale]/privacy/page.tsx
import { getLocale } from 'next-intl/server'
import type { ComponentType } from 'react'

import { buildPageMetadata } from '@/shared/seo/metadata'

type Content = {
  default: ComponentType
  metadata: { title: string; description: string }
}

async function loadContent(): Promise<Content> {
  return import(`./_content/${await getLocale()}.mdx`)
}

export async function generateMetadata() {
  const { metadata } = await loadContent()
  return buildPageMetadata({ href: '/privacy', ...metadata })
}

export default async function PrivacyPage() {
  const { default: Text } = await loadContent()
  return (
    <article className="max-w-2xl space-y-4">
      <Text />
    </article>
  )
}
```

Осталось добавить `'/privacy'` в `STATIC_PAGES` ([sitemap.ts](../src/app/sitemap.ts)).

`check:translations` эти файлы не видит. Забытый язык поймает сборка: без `uk.mdx` она остановится на `/uk/privacy` с «Cannot find module './_content/uk.mdx'». Устаревший перевод не поймает никто. Если страница нужна не на всех языках, смотри [11-dynamic-routes.md](./11-dynamic-routes.md#страница-есть-не-на-всех-языках).

### Как добавить новую локаль?

Все шаги по порядку — в [AGENTS.md](../AGENTS.md#добавление-новой-локали), проверка перед релизом — в [15-production-checklist.md](./15-production-checklist.md#7-новая-локаль). Здесь — подробности о шрифтах и переносах, на них споткнуться легче всего.

- **Шрифт страниц.** `Geist({ subsets: ['latin', 'cyrillic'] })` в `[locale]/layout.tsx`: добавь нужный subset (например, `latin-ext` для польского или чешского). Арабицы, иврита, греческого, тайского и деванагари в Geist нет, для них нужен второй шрифт. Подключи его с `preload: false` (`subsets` тогда не нужны) и поставь первым для своего языка в `globals.css`:

  ```css
  /* example */
  :lang(ar) {
    --font-text: var(--font-noto-arabic);
  }
  ```

  `:root` здесь не нужен: `globals.css` задаёт `font-family` каждому элементу с `lang`, и правило действует ещё и на арабский текст внутри английской страницы.

  Дописать шрифт в `font-family` после Geist недостаточно. next/font ставит за Geist запасной `Geist Fallback`, это `local("Arial")`, а в Arial есть арабица, иврит и греческий: до второго шрифта очередь не дойдёт. Проверь в DevTools: Computed → Rendered Fonts.
- **Японский и китайский — без `next/font`.** Их знаков в Geist нет, и браузер сам берёт системный шрифт по `lang` (проверено на macOS). С Noto Sans JP и Noto Sans Arabic через `next/font` CSS каждой страницы вырос с 4,7 до 39,8 КБ gzip: 137 правил `@font-face` вместо 6, и почти все — японские.
- **Шрифт OG-картинки.** Нехватку букв сборка ловит не всегда. Google Fonts отвечает `400`, только если в шрифте нет ни одного символа текста. Есть хотя бы пробел или латинское название — файл придёт, а недостающие буквы `next/og` молча возьмёт из другого шрифта обычным начертанием (арабский текст вместо этого роняет сборку, см. ниже). Поэтому в `opengraph-image.tsx` передай шрифт нужной письменности и посмотри на картинку глазами.
- **Переносы строк.** Длинное немецкое слово в заголовке на телефоне рвётся без дефиса: «Datenschutzgrun / dverordnung». Японская строка в Chromium и WebKit может начаться со знака `ー`, а он должен стоять в конце предыдущей. Добавь в `globals.css` правило для своего языка:

  ```css
  /* example */
  :is(h1, h2, h3):lang(de) {
    hyphens: auto;
  }
  :lang(ja) {
    line-break: strict;
  }
  ```

  Всем языкам сразу `hyphens: auto` не включай. Русские и украинские заголовки с ним рвутся посреди слова, хотя оно целиком поместилось бы на следующей строке: «продак-шена». Проверено на macOS.

Ничего не нужно делать с `Locale` в `global.d.ts`, `generateStaticParams`, hreflang, sitemap и `LOCALES` в [`tests/e2e/fixtures.ts`](../tests/e2e/fixtures.ts): всё это выводится из `routing.locales`. `LOCALE_NATIVE_NAMES` тоже, но название языка проверь глазами.

### Как поддержать RTL (арабский, иврит)?

Направление уже прокинуто: [`TEXT_DIRECTION`](../src/shared/config/locales.ts) хранит его для каждой локали, а layout ставит `<html dir={TEXT_DIRECTION[locale]}>`. e2e включает `dir="rtl"` на каждой странице и проверяет, что шапка отражается, а горизонтальной прокрутки нет. С настоящей арабской локалью это проверено на копии шаблона. Тебе остаётся:

1. Указать `'rtl'` для новой локали в `TEXT_DIRECTION`.
2. Вёрстка. В Tailwind v4 всё нужное встроено, плагин `tailwindcss-rtl` не нужен. Логические утилиты (`ms-4`, `me-2`, `ps-*`, `pe-*`, `start-*`, `end-*`, `border-s`, `rounded-s`, `text-start`) сами отражаются по `dir`, а варианты `rtl:`/`ltr:` — для исключений. Замени физические `ml-*`/`pr-*`/`left-*` на логические.
3. Иконки направления (стрелки «назад/вперёд») отрази по горизонтали через `rtl:-scale-x-100`, как стрелку «←» в [`blog/[slug]/page.tsx`](../src/app/[locale]/blog/[slug]/page.tsx). `rtl:rotate-180` переворачивает и по вертикали, поэтому несимметричную иконку он исказит.
4. Шрифт с нужной письменностью. У `next/font/google` есть, например, `Noto_Sans_Arabic` и `Noto_Sans_Hebrew`. Как его подключить, показано [выше](#как-добавить-новую-локаль).
5. Сторонние виджеты с физической позицией. Sonner берёт направление текста из `<html dir>` сам, но `position="top-right"` — это буквально справа, и в RTL toast закрыл бы начало навигации. Поэтому layout ставит `top-left` для RTL-локалей.
6. Блоки на другом языке — письма, посты без перевода — получают собственные `lang` и `dir`, как в [`blog/[slug]/page.tsx`](../src/app/[locale]/blog/[slug]/page.tsx). По `lang` блок получит и свой шрифт: арабский на английской странице, английский на арабской.
7. Поля форм, образец — [`ContactForm`](../src/features/contact/ui/ContactForm.tsx). Email, телефон и URL набирают слева направо на любом языке: ставь им `dir="ltr"`, а `rtl:text-right` оставит текст у правого края. Свободный текст пусть берёт направление от самого себя: `not-placeholder-shown:[unicode-bidi:plaintext]` на `<textarea>`. `dir="auto"` не подходит: арабский плейсхолдер уехал бы влево.

**OG-картинка — отдельная история.** `next/og` не поддерживает bidi: слова идут слева направо, а с Geist и Noto Sans Arabic сборка на арабской фразе падает. IBM Plex Sans Arabic и Cairo её не роняют, но порядок слов не чинят. Для RTL-локали возьми готовый PNG: рецепт и подробности — в [07-metadata-seo.md](./07-metadata-seo.md#opengraph-картинка-для-каждой-локали).

### Как отправлять письма на языке получателя?

Локаль письма — это язык получателя, а не язык того, кто вызвал API. Инструмент зависит от места:

| Где собирается письмо | API |
|---|---|
| Внутри Next.js: Server Action, Route Handler | `getTranslations({ locale, namespace })` |
| Где угодно, включая cron, воркер очереди и тест | `createTranslator` из `next-intl` + `loadMessages` |

Шаблон идёт вторым путём, чтобы один и тот же код работал везде: письмо о принятой заявке собирает [`confirmation-email.ts`](../src/features/contact/api/confirmation-email.ts), отправляет его `submitContact`. `saveMessage` и `sendEmail` в [`actions.ts`](../src/features/contact/api/actions.ts) — заглушки: подставь своё хранилище и своего провайдера.

Код и четыре места, где легко ошибиться (часовой пояс и форматы, пропущенный ключ, экранирование, ссылки без префикса), — в [03-translations.md](./03-translations.md#переводы-вне-nextjs). Письма проверяет unit-тест ([14-testing.md](./14-testing.md#unit-тесты)).

### Как тестировать псевдолокализацией?

Псевдолокализация меняет видимый текст каждого сообщения: `Hello` → `⟦Héllö⟧`. Так находятся:

- хардкод, который не прошёл через `t()` (текст без `⟦⟧`). ESLint ловит его только прямо в JSX, строк внутри `{…}` он не видит ([14-testing.md](./14-testing.md));
- обрезанный текст (пропала `⟧`);
- склейка переводов конкатенацией (`⟦…⟧⟦…⟧` подряд вместо одного сообщения с аргументом).

Регулярками по строке это делать нельзя: они задевают имена аргументов, ключи `plural`/`select` и теги. Получаются `INVALID_MESSAGE` и `FORMATTING_ERROR`. Правильно разобрать сообщение парсером ICU, поменять только текстовые узлы и собрать обратно. Парсер уже стоит в devDependencies (его использует `check:translations`). Если сборка ставит только `dependencies`, перенеси его туда.

```ts
// Example — src/shared/i18n/pseudo.ts
import { type MessageFormatElement, TYPE, parse } from '@formatjs/icu-messageformat-parser'
import { printAST } from '@formatjs/icu-messageformat-parser/printer.js'

const ACCENTS: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', A: 'Á', E: 'É', I: 'Í', O: 'Ö', U: 'Ü' }

// Rewrites literal text only: argument names, plural/select keys, `#` and
// tag names stay intact, so the message still formats with the same values.
function transform(elements: MessageFormatElement[]): MessageFormatElement[] {
  return elements.map((element) => {
    switch (element.type) {
      case TYPE.literal:
        return { ...element, value: element.value.replace(/[aeiou]/gi, (ch) => ACCENTS[ch]) }
      case TYPE.tag:
        return { ...element, children: transform(element.children) }
      case TYPE.plural:
      case TYPE.select:
        return {
          ...element,
          options: Object.fromEntries(
            Object.entries(element.options).map(([key, option]) => [
              key,
              { ...option, value: transform(option.value) },
            ])
          ),
        }
      default:
        return element
    }
  })
}

// ⟦…⟧ marks the boundaries: a cut-off bracket means truncated text.
const pseudoMessage = (message: string) => `⟦${printAST(transform(parse(message)))}⟧`

export function pseudoizeMessages<T>(value: T): T {
  if (typeof value === 'string') return pseudoMessage(value) as T
  if (Array.isArray(value)) return value.map(pseudoizeMessages) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [key, pseudoizeMessages(nested)])
    ) as T
  }
  return value
}
```

```ts
// Example — in getRequestConfig of src/shared/i18n/request.ts
// (plus `import { pseudoizeMessages } from './pseudo'`)
  const messages = await loadMessages(locale)

  return {
    locale,
    messages: process.env.PSEUDO_L10N === '1' ? pseudoizeMessages(messages) : messages,
```

Рецепт проверен на всех 234 сообщениях шаблона (78 ключей × en/ru/uk), из них 33 — с аргументами или тегами: после снятия `⟦⟧` и акцентов вывод совпадает с оригиналом, ошибок форматирования нет. В production-сборке с ним проходят клиентские островки, `plural` с `=0`, rich text и ошибки Server Action, а в консоли пусто.

- **Где переменная читается.** Статические страницы читают `PSEUDO_L10N` при сборке, Server Actions — в рантайме. Для production задай её и на `build`, и на `start`. В dev хватит `PSEUDO_L10N=1 npm run dev`.
- **Какую локаль смотреть.** Кириллица почти не меняется, остаются только скобки. Смотри default-локаль (`/`).
- **Совместимость.** Рецепт несовместим с `experimental.messages.precompile` (см. ниже). При нём сообщения с аргументами и тегами приходят уже скомпилированными массивами, а не строками, и такой рецепт испортил бы в них имена аргументов.
- **Удлинение текста.** Чтобы ловить переполнение вёрстки, можно ещё и удлинять литералы (переводы часто длиннее английского) — добавь это в ветку `TYPE.literal`.

### Можно ли уменьшить JS next-intl на клиенте?

Можно прекомпилировать сообщения на этапе сборки (`experimental.messages.precompile`): клиенту тогда не нужен ICU-парсер. На этом шаблоне это −8,7 КБ gzip клиентского JS на каждой странице, e2e проходят без изменений. В шаблоне опция не включена: она экспериментальная, не поддерживает `t.raw`, не компилирует словари из CMS и несовместима с трансформациями в рантайме вроде псевдолокализации выше. Конфиг и ограничения — в [03-translations.md](./03-translations.md#опционально-прекомпиляция-сообщений).
