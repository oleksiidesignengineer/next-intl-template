# Переводы: Server и Client Components

Главный принцип шаблона: **переводи на сервере, на клиент отправляй минимум**. Строка, переведённая в Server Component, приходит в браузер готовым HTML. Словарь нужен клиенту только там, где Client Component сам вызывает `t()`, и только тот namespace, который этому компоненту нужен.

> Синтаксис сообщений (plural, select, rich text) — [04-icu-messages.md](./04-icu-messages.md). Откуда берётся конфигурация (`request.ts`, плагин) — [01-setup.md](./01-setup.md). Переводы в Server Actions и zod-валидации — [12-server-actions.md](./12-server-actions.md).

Замеры в этой главе сделаны на Next.js 16.5.3 и next-intl 4.17.5.

## Какой API где

| Где вызываешь | API | Пример в шаблоне |
|---|---|---|
| `async` Server Component, `generateMetadata` | `await getTranslations('ns')` из `next-intl/server` | [about/page.tsx](../src/app/[locale]/about/page.tsx) |
| Не-async Server Component | `useTranslations('ns')` из `next-intl` | [[locale]/not-found.tsx](../src/app/[locale]/not-found.tsx) |
| Client Component (`'use client'`) | `useTranslations('ns')`, но namespace должен быть в ближайшем `NextIntlClientProvider` | [PluralsPlayground.tsx](../src/app/[locale]/demo/plurals/_components/PluralsPlayground.tsx), [ContactForm.tsx](../src/features/contact/ui/ContactForm.tsx), [error.tsx](../src/app/[locale]/error.tsx) |
| Server Action, Route Handler, `opengraph-image` | `await getTranslations({ locale, namespace })` с явной локалью | [actions.ts](../src/features/contact/api/actions.ts), [rss.xml/route.ts](../src/app/[locale]/blog/rss.xml/route.ts), [opengraph-image.tsx](../src/app/[locale]/opengraph-image.tsx) |
| Письмо, cron, воркер очереди, unit-тест | `createTranslator` из `next-intl` и `loadMessages` | [confirmation-email.ts](../src/features/contact/api/confirmation-email.ts) |

Функция `t` одинакова везде: ключ, необязательные аргументы ICU и методы `t.rich`, `t.markup`, `t.raw`, `t.has` (см. [04-icu-messages.md](./04-icu-messages.md)). Внутри `'use cache'` серверные API тоже работают: локаль сама попадает в ключ кеша.

### `useTranslations` — не только клиентский хук

next-intl через conditional exports (`react-server`) отдаёт Server Components отдельную реализацию хуков. На сервере `useTranslations` читает конфигурацию из `request.ts`, на клиенте — из контекста `NextIntlClientProvider`. Ограничение одно: хуки нельзя вызывать в `async`-компонентах, поэтому для них есть `getTranslations`.

Отсюда локализованная 404, чей namespace на клиент не уходит:

```tsx
export default function NotFound() {
  const t = useTranslations('notFound')
```

[[locale]/not-found.tsx](../src/app/[locale]/not-found.tsx) не помечен `'use client'`, поэтому рендерится на сервере, и namespace `notFound` в браузер не уходит: из сообщений там только `error` из layout. Готовый текст 404 при этом приходит в RSC payload, а не в HTML: так Next.js отвечает на `notFound()` под `[locale]` ([09-error-pages.md](./09-error-pages.md#как-выглядит-ответ-404)).

Соглашение шаблона: страницы и layout — `async` и используют `getTranslations`; `useTranslations` в Server Component встречается там, где компонент естественно не-async. Это стиль, а не техническое требование. Документация next-intl прямо говорит, что догматично выбирать одно из двух не нужно, и по производительности они взаимозаменяемы.

**Грабли: shared-компонент.** Компонент без директивы и без `async` — «shared»: он становится Server Component, если его импортирует Server Component, и Client Component, если его импортирует Client Component. Во втором случае его `useTranslations` читает сообщения из провайдера, и namespace должен там быть. Иначе в браузере будет `MISSING_MESSAGE` и сырой ключ `ns.key` на месте текста (см. [ниже](#ошибки-и-fallback-на-клиенте)).

## Локаль без `params`

Локаль для `getTranslations`, `getLocale`, `getFormatter` берётся в [src/shared/i18n/request.ts](../src/shared/i18n/request.ts) из `next/root-params`: `[locale]` — сегмент root layout, его значение доступно любому Server Component, в том числе при статическом рендеринге ([01-setup.md](./01-setup.md#откуда-берётся-локаль)).

Поэтому `generateMetadata` и страницы не читают `params` ради локали и не передают её явно:

```tsx
export async function generateMetadata() {
  const t = await getTranslations('about')
  return buildPageMetadata({
    href: '/about',
    title: t('seo.title'),
    description: t('seo.description'),
  })
}
```

Явный `getTranslations({ locale, namespace })` в `generateMetadata` и `setRequestLocale` — паттерн времён до `next/root-params`. next-intl рекомендует убрать оба. Подробности — в [02-app-router.md](./02-app-router.md#setrequestlocale-и-requestlocale-больше-не-нужны).

**Явная локаль нужна в четырёх случаях** — три первых там, где root params недоступны:

- **Server Actions** — `next/root-params` там не работает. Локаль привязывается в Server Component через `.bind` и валидируется в action:

  ```ts
  const t = await getTranslations({ locale, namespace: 'contact.errors' })
  ```

  Полный разбор — в [12-server-actions.md](./12-server-actions.md).
- **Route Handlers** — поддержку в Next.js обещают позже. Образец — RSS: локаль приходит из `params` и проверяется `hasLocale`.
- **Metadata image routes** (`opengraph-image.tsx`, `generateImageMetadata`) ведут себя как Route Handlers. Локаль берётся из `params`, см. [07-metadata-seo.md](./07-metadata-seo.md).
- **Несколько локалей в одном рендере**, например список «этот текст на всех языках». Это редкий случай.

Явный `locale` проходит в `getRequestConfig` как аргумент и перекрывает root param.

## Namespace'ы и ключи

Пример:

```ts
const t = useTranslations('home')
t('title')        // home.title
t('links.about')  // home.links.about — nested keys use dots

const tAll = useTranslations()
tAll('home.title') // without a namespace: full path
```

Ключи типизированы от `en.json`: опечатка в namespace или ключе — ошибка компиляции.

**Ключ из переменной** должен иметь тип union литералов. Переменная типа `string` не скомпилируется ни сама по себе, ни внутри шаблонной строки (`` t(`links.${name}`) ``): TypeScript не может доказать, что такой ключ есть в `en.json`. Union литералов проходит, в том числе в шаблонной строке. Массив `as const` даёт TypeScript точный набор ключей, как в [SiteHeader.tsx](../src/widgets/site-header/ui/SiteHeader.tsx):

```tsx
const NAV_ITEMS = [
  { href: '/', key: 'home' },
  { href: '/about', key: 'about' },
  { href: '/blog', key: 'blog' },
  { href: '/contact', key: 'contact' },
  { href: '/demo/plurals', key: 'plurals' },
  { href: '/demo/formats', key: 'formats' },
] as const
```

Дальше `t(key)` проверяется без кастов.

## Сообщения на клиенте

### Что получает клиент

`NextIntlClientProvider`, отрендеренный из Server Component, **наследует** из `request.ts` `locale`, `messages`, `timeZone` и `formats` (и `now`, если он там задан; в шаблоне — нет). Без пропа `messages` клиент получает **весь словарь**. Это поведение по умолчанию.

Всё, что передано провайдеру, сериализуется в RSC payload. При первой загрузке Next.js встраивает его прямо в HTML страницы, при клиентской навигации он приходит в RSC-ответе. Это данные, а не JS-бандл. Документация next-intl связывает их объём с Total Blocking Time и INP и советует сначала измерять, потом оптимизировать. Для масштаба: весь `ru.json` шаблона — около 6 КБ (2,3 КБ gzip). Если отдать его целиком, HTML главной `/ru` вырастает с 20,8 до 26,5 КБ (с 4,9 до 6,7 КБ gzip), и так на каждой странице. На таком объёме выигрыш от выборки невелик, но он растёт вместе со словарём, а паттерн остаётся тем же.

### Четыре варианта — по убыванию выгоды для производительности

Порядок взят из документации next-intl («Internationalization of Server & Client Components»):

1. **Передать переведённый текст пропом или `children` из Server Component.** Клиенту не нужны ни сообщения, ни провайдер с `messages`. Шаблон делает так везде, где строк немного:

   ```tsx
   <LangSwitcher
     label={tCommon('languageSwitcher')}
     options={routing.locales.map((locale) => ({
       locale,
       name: LOCALE_NATIVE_NAMES[locale],
     }))}
   />
   ```

   Так же устроены `ErrorTrigger label={t('trigger')}` на [/demo/errors](../src/app/[locale]/demo/errors/page.tsx) и `Toaster containerAriaLabel={t('notifications')}` в layout. Бонус для `LangSwitcher`: нативные имена языков считает `Intl.DisplayNames` один раз на сервере, поэтому ICU-данные Node и браузера не могут разойтись при гидрации.
2. **Перенести состояние на сервер** (search params, cookie, БД). Сервер перерендерит переведённый текст сам. В шаблоне не используется, но для пагинации и фильтров это часто лучший вариант: состояние заодно живёт в URL. С Cache Components компонент, который читает `searchParams` или cookie, ставь под `<Suspense>`. В `generateMetadata` их не читай: canonical уйдёт из `<head>` ([07-metadata-seo.md](./07-metadata-seo.md#canonical-уехал-из-head-страница-читает-searchparams)).
3. **Вложенный провайдер с выборкой namespace'ов** — когда Client Component сам форматирует строки с динамическими аргументами. В шаблоне это [`ClientMessages`](../src/shared/i18n/ClientMessages.tsx), он стоит на странице рядом с островком:

   ```tsx
   <ClientMessages namespaces={['contactForm']}>
     {/* Server Actions can't read next/root-params, so the locale is bound
         here, on the server, and the action translates its errors with it. */}
     <ContactForm action={submitContact.bind(null, locale)} />
   </ClientMessages>
   ```

   Внутри это `async` Server Component: `getMessages()` → `pickNamespaces` → `<NextIntlClientProvider messages={…}>`. Проп `namespaces` типизирован как `keyof Messages`, так что опечатка в имени namespace — ошибка компиляции. Используется на [contact/page.tsx](../src/app/[locale]/contact/page.tsx), [demo/plurals/page.tsx](../src/app/[locale]/demo/plurals/page.tsx) и в самом layout (namespace `error`, см. ниже).
4. **Все сообщения** — `<NextIntlClientProvider>` без `messages`. Разумно для очень интерактивного приложения, где почти всё — Client Components. Начинать с этого можно, но в шаблоне-эталоне такого нет.

Выбирай вариант 1, если клиенту нужна пара готовых строк. Вариант 3 — если клиент сам вызывает `t()` с аргументами, которые меняются в браузере (счётчик и имя в `PluralsPlayground`), или строк так много, что прокидывать их пропсами неудобно (подписи, плейсхолдеры и toast в `ContactForm`). Ошибки валидации формы клиенту не нужны вовсе: action переводит их на сервере и возвращает готовыми строками. Поэтому namespace `contact` (заголовок, вступление, `contact.errors`) остаётся на сервере, а на клиент уходит только `contactForm`.

### Почему layout отдаёт только `error`

Layout оборачивает всё дерево тем же компонентом ([[locale]/layout.tsx](../src/app/[locale]/layout.tsx)):

```tsx
<ClientMessages namespaces={['error']}>
```

[[locale]/error.tsx](../src/app/[locale]/error.tsx) по требованию Next.js — Client Component. Пропсов с сервера он не получает, а сработать может на любой странице. Поэтому namespace `error` должен быть на клиенте всегда, и это единственный такой namespace. Остальное в layout обходится без клиентских сообщений:

- `SiteHeader` — Server Component, `LangSwitcher` и `NavLink` получают от него готовый текст;
- `not-found.tsx` — Server Component;
- подпись `Toaster` передана пропом.

e2e-тест это фиксирует ([tests/e2e/i18n.spec.ts](../tests/e2e/i18n.spec.ts)): каждая страница отдаёт клиенту только `error` и namespace своих островков. У `/contact` это `contactForm`, у `/demo/plurals` — `plurals`, а серверный `contact` не уходит никуда. Новую страницу тест проверит сам ([14-testing.md](./14-testing.md#новая-страница)).

### Вложенный провайдер заменяет `messages`, остальное наследует

Документация next-intl: пропсы провайдера атомарны, `messages` при вложении **не мержатся**. Поэтому внутри `<ClientMessages namespaces={['contactForm']}>` Client Components видят только `contactForm`; namespace `error` из layout там недоступен. Для `error.tsx` это не проблема: граница ошибок стоит выше страницы и живёт в провайдере layout. Если островку нужны два namespace'а, перечисли оба, например `namespaces={['contactForm', 'common']}`.

`locale`, `timeZone` и `formats` вложенный провайдер, как и провайдер layout, наследует из `request.ts`. Поэтому [LiveRelativeTime](../src/app/[locale]/demo/formats/_components/LiveRelativeTime.tsx) на `/demo/formats` обходится без своего `ClientMessages`: `useFormatter` и `useNow` сообщения не нужны, хватает провайдера layout.

```tsx
<Suspense fallback={format.dateTime(SAMPLE_DATE, 'long')}>
  <LiveRelativeTime date={SAMPLE_DATE} />
</Suspense>
```

`<Suspense>` здесь обязателен: островок рисует только браузер, а в HTML попадает fallback. Без границы сборка падает. Подробнее — [05-formatting.md](./05-formatting.md#живое-время-usenow-в-клиентском-островке).

### Ошибки и fallback на клиенте

`onError` и `getMessageFallback` из `request.ts` **на клиент не наследуются**: это функции, а функции не сериализуются в RSC. Отсюда разное поведение, когда сообщение не найдено. С fallback-merge это значит: ключа нет даже в `en.json`, или namespace не передан клиенту.

| Где | Что видит пользователь | Что в логе |
|---|---|---|
| Server Component | dev: `[!ns.key]`, prod: `ns.key` (наш `getMessageFallback`) | `[next-intl] Missing message: …` (наш `onError`): у статической страницы — в логе сборки |
| Client Component | `ns.key` (дефолт next-intl) | дефолтный `console.error` с `MISSING_MESSAGE`: в логе сборки и в консоли браузера |

`next build` при этом завершается успешно, поэтому на сборку как на проверку не рассчитывай.

Нужна та же обработка на клиенте — добавь `'use client'`-провайдер с этими функциями и рендери его внутри серверного `NextIntlClientProvider`. Так делает пример `IntlErrorHandlingProvider` в документации next-intl (configuration → NextIntlClientProvider), но в нём не хватает `locale`. Без него клиентский провайдер бросает исключение, и `next build` падает на всех страницах с пустым сообщением `Error:`. Остальное он наследует сам:

```tsx
// example: rendered inside <ClientMessages> in [locale]/layout.tsx
'use client'

import { NextIntlClientProvider, useLocale } from 'next-intl'
import type { ReactNode } from 'react'

export function IntlErrorHandlingProvider({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale={useLocale()} onError={(error) => reportToTracker(error)}>
      {children}
    </NextIntlClientProvider>
  )
}
```

Проверено в Chromium, Firefox и WebKit: `onError` срабатывает и под вложенным `<ClientMessages>` страницы, а сообщения, форматы и часовой пояс остаются прежними. В шаблоне такого провайдера нет.

Забытый namespace в `ClientMessages` ловит e2e: фикстура валит тест на любой `console.error`, а обход открывает страницы из сборки во всех локалях ([tests/e2e/i18n.spec.ts](../tests/e2e/i18n.spec.ts)). Статической проверки «какому клиентскому компоненту какой namespace нужен» нет. Документация next-intl признаёт, что выборку сейчас делают по знанию реализации, а автоматический tree-shaking сообщений пока в исследовании.

### Поле изменили до гидрации

Поля островка приходят в HTML готовыми, и посетитель может изменить их, пока скрипты ещё загружаются. React не вызывает для этого `onChange`: в поле уже стоит 3, а `t('items', { count })` по-прежнему показывает «1 элемент». Следующий рендер, например после ввода в соседнее поле, вернёт в поле старое значение, и введённое пропадёт. Поэтому [PluralsPlayground](../src/app/[locale]/demo/plurals/_components/PluralsPlayground.tsx) после гидрации считывает значения из самих полей:

```tsx
useEffect(() => {
  if (countRef.current) setCount(Number(countRef.current.value))
  // the same for the other fields
}, [])
```

- Это касается контролируемых полей: `value` вместе с `onChange`. Полям с `defaultValue`, как в [ContactForm](../src/features/contact/ui/ContactForm.tsx), эффект не нужен: набранный текст остаётся и уходит в action.
- Исключение — `<textarea>` с непустым начальным текстом. React при гидрации сам возвращает в него этот текст, и `ref` в эффекте уже не поможет. В форме контактов так бывает в одном случае: её отправили с ошибкой до загрузки скриптов и успели исправить сообщение, пока они грузятся. Проверено в Chromium, Firefox и WebKit на React 19.3.1, в шаблоне это не обойдено.
- Отправить `<input>` событие `change` ещё раз недостаточно: React при гидрации запоминает уже изменённое значение и считает, что поле не менялось.
- Где можно, обойдись без такого поля. Меню языков в [LangSwitcher](../src/features/locale-switch/ui/LangSwitcher.tsx) состоит из ссылок, до гидрации они работают сами.
- `autoComplete="off"` не даёт Firefox вернуть полям прежние значения после перезагрузки. Без него эффект принял бы их за ввод посетителя.

Оба случая закреплены в e2e: `applies values typed before hydration` и `keeps what was typed before hydration`.

## Fallback на `defaultLocale`

Ключ есть в `en.json`, а в `ru.json` его нет или там пустая строка — на `/ru` будет английский текст, а не путь ключа. **Это не дефолт next-intl**: библиотека берёт ровно те сообщения, что вернул `request.ts`, а в её документации это один файл активной локали. Fallback включён в `loadMessages` из [load-messages.ts](../src/shared/i18n/load-messages.ts):

```ts
export async function loadMessages(locale: Locale): Promise<Messages> {
  const messages = (await import(`./messages/${locale}.json`)).default
  if (locale === routing.defaultLocale) return messages

  const fallback = (await import(`./messages/${routing.defaultLocale}.json`)).default
  return mergeMessages(fallback, messages) as Messages
}
```

`mergeMessages` рекурсивный, поэтому fallback работает по ключам, а не по namespace'ам: частично переведённый namespace не теряет соседние ключи. Это закреплено в [tests/unit/messages.test.ts](../tests/unit/messages.test.ts). Слить словарь локали по умолчанию с текущим документация next-intl и предлагает для локалей, которые заведомо переведены не полностью. Как именно сливать, она не уточняет, рекурсивный merge — решение шаблона.

Следствия:

- непереведённый ключ тихо показывается по-английски, без ошибки. Ловить такие пропуски — задача `npm run check:translations`: он падает на любом расхождении ключей, а в CI, с флагом `--allow-missing`, только перечисляет их ([14-testing.md](./14-testing.md#перевод-отстаёт---allow-missing));
- пустую строку в самом `en.json` заменить нечем, а строку из одних пробелов fallback не трогает ни в одном словаре. Обе — ошибка той же проверки, с флагом и без;
- `onError` с `MISSING_MESSAGE` срабатывает, только когда ключа нет и в `en.json`. Это всегда баг (опечатка или динамический ключ), поэтому шаблон логирует его `console.error` во всех окружениях, а не только в dev;
- `ClientMessages` берёт namespace'ы из уже смёрженного словаря, так что fallback работает и на клиенте;
- письма и скрипты загружают словарь той же функцией и получают тот же fallback.

Не нужен fallback — верни из `loadMessages` один `messages`, и сработает поведение next-intl по умолчанию: путь ключа вместо текста (на сервере в dev — `[!ns.key]`, см. таблицу выше) и `MISSING_MESSAGE` в логе.

## Переводы вне Next.js

Письмо, cron, воркер очереди и unit-тест работают без рендера Next.js. `getTranslations` в обычном Node бросает ошибку, а `request.ts` даже не импортируется: `next/root-params` — модуль, который подставляет сборщик Next.js («This module is a placeholder for 'next/root-params' and should be replaced by the compiler»). Поэтому загрузчик словаря лежит отдельно от `request.ts`, а переводит `createTranslator` — функция next-intl, которой не нужен ни запрос, ни провайдер. Так собрано письмо-подтверждение для формы контактов, [confirmation-email.ts](../src/features/contact/api/confirmation-email.ts):

```ts
export async function buildConfirmationEmail(locale: Locale, receivedAt: Date) {
  const t = createTranslator({
    locale,
    messages: await loadMessages(locale),
    namespace: 'contactEmail',
    // Nothing comes from request.ts here. Without them the date below would be
    // in the zone of the server and in the built-in ICU style.
    formats,
    timeZone: TIME_ZONE,
    // Better a failed job than an email with a message key instead of the text.
    onError(error) {
      throw error
    },
  })
  const body = t.markup('body', {
    date: receivedAt,
    p: (chunks) => `<p>${chunks}</p>`,
    // Always with the locale prefix, also for the default locale: /en makes the
    // proxy store the language and drop the prefix, while a bare / would open
    // in the language of the recipient's browser.
    link: (chunks) => `<a href="${absoluteUrl(`/${locale}`)}">${chunks}</a>`,
    // t.markup doesn't escape values: escape user input before passing it here.
  })
```

Одна и та же функция работает в Server Action и в обычном Node: из запроса ей ничего не нужно. Локаль — это язык получателя, а не того, кто вызвал API: бери её из профиля или из данных задачи и проверяй через `hasLocale(routing.locales, user.locale)` с откатом на `routing.defaultLocale` — в базе может лежать язык, которого на сайте уже нет.

Чем это отличается от страницы:

- **`createTranslator` ничего не берёт из `request.ts`.** Без `timeZone` дата форматируется в поясе сервера, без `formats` — встроенными стилями ICU, а не твоими `long` и `short`. На сервере в UTC сообщение `{date, date, long}` для `2026-03-15T22:30Z` даёт 15 марта, а с `timeZone: 'Europe/Kyiv'` — 16 марта. Поэтому `formats` и `TIME_ZONE` лежат отдельно, в [formats.ts](../src/shared/i18n/formats.ts): страницы берут их через `request.ts`, письмо — напрямую. Для дат вне сообщений есть `createFormatter`.
- **`onError` нужно задать.** По умолчанию пропущенный ключ печатает ошибку, и человек получает письмо с текстом `contactEmail.subject`.
- **`t.markup` не экранирует значения.** `{name}` со значением `<script>` попадёт в HTML как есть. Экранируй ввод до вызова, как `escapeXml` в [feed.ts](../src/shared/seo/feed.ts).
- **Ссылки — абсолютные и всегда с префиксом локали**, даже для `en`: `/en` proxy превратит в `/` и запомнит язык, а голый `/` откроется на языке браузера получателя.
- **`lang` и `dir` у письма свои**, направление — из `TEXT_DIRECTION`. Они стоят и на `<html>`, и на `<div>` внутри `<body>`: на случай, если почтовый клиент выбросит `<html>`.
- **Запуск.** Импорты в шаблоне без расширений и с алиасом `@/`, поэтому голый `node` файл не загрузит. Нужен `tsx` (так запускаются unit-тесты) или бандлер.

## Типобезопасность

### Ключи, локаль, форматы — `src/global.d.ts`

Три типа выводятся из кода: `Messages` — ключи и namespace'ы `en.json`, `Locale` — union из `routing.locales`, `Formats` — имена глобальных форматов. Опечатка в ключе, коде локали или имени формата в `format.*` — ошибка компиляции. Файл и разбор — в [01-setup.md](./01-setup.md#6-srcglobaldts).

### Строгие ICU-аргументы — `createMessagesDeclaration`

TypeScript выводит значения импортированного JSON как `string`, а не как литералы. Из `"Hello, {name}!"` он не узнает, что нужен `name`. next-intl обходит это генерацией декларации `en.d.json.ts`. Как её включить (опция плагина, `allowArbitraryExtensions`, скрипт `typecheck`) — в [01-setup.md](./01-setup.md#5-плагин-nextconfigts). Что она ловит (проверено `tsc` на сообщениях шаблона):

```ts
const t = useTranslations('plurals')

t('items', { count: 'x' })
// TS2322: Type 'string' is not assignable to type 'number | bigint'.

t('greeting')
// TS2554: Expected 2-3 arguments, but got 1.

t('greeting', { nam: 'Alex' })
// TS2561: ... 'nam' does not exist in type '{ name: string; }'. Did you mean to write 'name'?

t.rich('terms', { link: (chunks) => chunks })
// TS2345: ... Property 'strong' is missing ...
```

Как ICU-конструкция задаёт тип аргумента:

| В сообщении | Тип аргумента |
|---|---|
| `{name}` | `string` |
| `{n, number}`, `{n, plural, …}`, `{n, selectordinal, …}` | `number \| bigint` |
| `{d, date}`, `{d, time}` | `Date` |
| `{role, select, …}` | `string` (любая строка, лишние значения уходят в `other`) |
| `<tag>…</tag>` | функция-обработчик в `t.rich` / `t.markup`, все теги обязательны |

Практическое следствие: простой `{min}` типизируется как `string`, и `t('messageTooShort', { min: 10 })` не скомпилируется. Поэтому ошибки формы написаны как `{min, plural, …}`: тип становится числовым, а форма слова — правильной для ru/uk ([04-icu-messages.md](./04-icu-messages.md#плюралы-en--ru--uk)).

**Грабли с генерацией.** `en.d.json.ts` в git не лежит. В чистом клоне и в CI его нет, и голый `tsc --noEmit` молча проверит аргументы по «рыхлым» типам. Поэтому проверяй типы через `npm run typecheck`: он начинает с `next typegen`. Опция находится под `experimental` — следи за changelog next-intl при обновлениях.

**Чего типы не дают:** проверки, что `ru.json` и `uk.json` содержат те же ключи, аргументы и plural-категории, что `en.json`. Типы смотрят только на `en.json`. Паритет проверяет `npm run check:translations` ([14-testing.md](./14-testing.md)).

### `t` как аргумент функции

Функции, которая получает `t`, нужен его тип вместе с namespace:

```ts
// Example
import type { useTranslations } from 'next-intl'

type BlogT = ReturnType<typeof useTranslations<'blog'>>

function heading(t: BlogT) {
  return t('title')
}
```

Ей подойдёт и `useTranslations('blog')`, и `await getTranslations('blog')`. Ключи и аргументы внутри функции проверяются, а чужой namespace TypeScript не заметит: `heading` примет и `t` от `contact`. Так же устроен тип `t` у [фабрики zod-схемы](./12-server-actions.md#фабрика-схемы), только взят он из `getTranslations`.

## Опционально: прекомпиляция сообщений

`experimental.messages.precompile` компилирует ICU-сообщения на этапе сборки в компактное JSON-представление. ICU-парсер из бандла уходит, его место занимает рантайм `@eloqnt/icu-minify` примерно на 650 байт. На этом шаблоне клиентский JS стал меньше на 8,7 КБ gzip на каждой странице (209,3 → 200,5 КБ). В шаблоне опция **не включена**:

- она экспериментальная, и официальный example next-intl её тоже не включает;
- `t.raw` с ней не работает, и заметить это легко только в dev: там вызов бросает «`t.raw` is not supported when messages are precompiled». В production он молча возвращает скомпилированный массив: `["Привет, ",["name"],"!"]`. Это ещё одна причина не хранить массивы в сообщениях ([04-icu-messages.md](./04-icu-messages.md#массивы-необязательные-ключи-traw-и-thas));
- компилируются только сообщения, которые приходят через `import()`. Словарь из CMS, TMS или с CDN остаётся строками, и пользователь увидит сырой ICU: `Hello {name}!`. Такие сообщения компилируй сам функцией `compile` из `@eloqnt/icu-minify/compile` ([пример в документации](https://next-intl.dev/docs/usage/plugin#precompile-runtime-messages)). Пакет добавь в зависимости той версии, от которой зависит next-intl (`npm ls @eloqnt/icu-minify`, для 4.17.5 — `^4.16.1`).

Если решишь включить, добавь в `experimental` плагина (пример):

```ts
messages: {
  path: './src/shared/i18n/messages',
  format: 'json',
  locales: 'infer', // required by the types, though the docs snippet omits it
  precompile: true,
},
```

Per-key fallback и письмо через `createTranslator` внутри Next.js продолжают работать. Воркер, который запускается вне сборки Next.js, получает обычные строки и форматирует их обычным парсером.

### `useExtracted` стирает словари

Ещё одна экспериментальная модель — `useExtracted`: ключи генерируются из текста в исходниках, а каталоги всех локалей пишет сам плагин. В шаблоне не используется. **Не включай `extract: true` поверх существующей папки с переводами.** Плагин синхронизирует каталоги с кодом и удаляет всё, чего нет в вызовах `useExtracted`/`getExtracted`. Один `next build` оставил в `en.json`, `ru.json` и `uk.json` по единственному извлечённому ключу (в `ru` и `uk` — с пустой строкой), остальные переводы стёрты, а сборка завершилась успешно. Пробуй на отдельной папке (`extract.path`) и с закоммиченными словарями.

## Чек-лист при добавлении перевода

1. Ключ — в `en.json`, затем в `ru.json` и `uk.json` с теми же аргументами и тегами. Перевода ещё нет — пропусти ключ: на сайте будет английский текст, а `check:translations` о нём напомнит.
2. Компонент async → `getTranslations`; не-async серверный → `useTranslations`.
3. Client Component? Сначала попробуй передать готовый текст пропом. Если нужен `t()` на клиенте — добавь namespace в `<ClientMessages>` на странице.
4. `npm run check:translations && npm run lint && npm run typecheck && npm run test:unit` (`lint` найдёт текст, вписанный прямо в JSX; если перевода ещё нет, добавь к первой команде `-- --allow-missing`), затем `npm run build` и `npm run test:e2e` (e2e идут по production-сборке).
