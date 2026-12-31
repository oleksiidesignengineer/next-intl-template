# Тестирование локализации

Локализацию в шаблоне проверяют четыре слоя. Каждый ловит свой класс ошибок, и ни один не заменяет остальные:

| Слой | Команда | Ловит | Не ловит |
|---|---|---|---|
| Типы | `npm run typecheck` | несуществующие ключи и namespace, неверные ICU-аргументы (`t('items', { count: 'x' })`), сами строгие типы ([i18n-types.ts](../tests/unit/i18n-types.ts)), params маршрутов (`PageProps`, `LayoutProps`) | всё, что в `ru.json` и `uk.json`: типы строятся только из `en.json` |
| Файлы сообщений | `npm run check:translations` | расхождение ключей и типов значений, пустые строки, битый ICU, неизвестные имена форматов, потерянные аргументы и их вид (дата, `plural`), ветки `select` и теги, неполные plural-категории, потерянное число, повтор ключа и точку в ключе | что из этого реально рендерится и попадает на клиент |
| Unit | `npm run test:unit` | matcher proxy, разбор `href`, fallback по ключам, схему формы, экранирование RSS, письмо и клиентский компонент в каждой локали, сам `check:translations` | всё, что делает Next.js: роутинг, гидрацию, какие namespace страница отдаёт клиенту |
| Поведение | `npm run test:e2e` | роутинг, 404, SEO, сообщения на клиенте, гидрацию, формы, LangSwitcher, посты по языкам, ширину на телефоне | смысл перевода |

`npm test` запускает сначала unit, потом e2e. Плюс `npm run lint`: ESLint с правилами `eslint-config-next`, FSD-границами импортов и запретом `next/link` и `useRouter`/`usePathname`/`redirect`/`permanentRedirect` из `next/navigation`: они не знают о префиксе локали и `pathnames`.

Текст мимо словаря тоже ловит ESLint ([eslint.config.mjs](../eslint.config.mjs)): буквы прямо в JSX и в `aria-label`, `alt`, `placeholder`, `title` — ошибка во всех `src/**/*.tsx`, кроме английской `src/app/not-found.tsx`. Строк внутри `{…}` правило не видит, например `{ok ? 'Да' : 'Нет'}`: их найдёт [псевдолокализация](./10-faq.md#как-тестировать-псевдолокализацией). Текст, который переводить не нужно, так и помечай: `{'plural'}`.

Типизация сообщений (`createMessagesDeclaration`, `en.d.json.ts`, зачем `next typegen` перед `tsc`) описана в [03-translations.md](./03-translations.md). Здесь — остальные слои и CI.

**Почему в `typecheck` стоит `--incremental false`.** В [tsconfig.json](../tsconfig.json) включён `incremental: true`, и `tsc` хранит результат в `tsconfig.tsbuildinfo`. Проверено на копии шаблона: в `en.json` заменил `{min, plural, …}` на простой `{min}`, `next typegen` перегенерировал `en.d.json.ts`, но `npx tsc --noEmit` с прогретым кешем ошибку `Type 'number' is not assignable to type 'string'` не показал. В обратную сторону то же: исправленная ошибка продолжала висеть. `npm run typecheck` запускает `tsc --noEmit --incremental false`, кеш не читает и в обоих случаях отвечает верно. Проверяй типы через него. Если запускаешь голый `npx tsc --noEmit`, после правки ICU-аргументов в `en.json` удали `tsconfig.tsbuildinfo` (файл в `.gitignore`).

## `check:translations`

[scripts/check-translations.ts](../scripts/check-translations.ts) сверяет каждую локаль с исходной (`routing.defaultLocale`, то есть `en`).

**Для каждой локали, кроме исходной:**

1. **Паритет ключей.** Ключи те же, без пропущенных и лишних, и вложены так же. Исключение — региональный вариант исходного языка: `en-GB.json` рядом с `en` хранит только отличия, остальное подставит fallback ([08-pathnames.md](./08-pathnames.md#региональные-варианты-en-и-en-gb)).
2. **Паритет типов значений.** Строка остаётся строкой, массив — массивом.
3. **Паритет ICU.** У сообщения те же аргументы, что в `en`, и того же вида: текст, число или дата. Аргумент, который `en` склоняет (`{min, plural, …}`), склоняется и в переводе, если у языка больше одной plural-формы. В переводе есть все ветки `select`, которые есть в `en`: их ключи — значения из кода, их не переводят. Rich-text теги (`<link>…</link>`) те же.

**Для всех локалей, включая исходную:**

4. **Нет пустых строк.** Вместо `''` в переводе [load-messages.ts](../src/shared/i18n/load-messages.ts) подставит текст `defaultLocale`. `''` в самой исходной локали заменить нечем, а строку из одних пробелов он не трогает: UI покажет пустое место.
5. **Синтаксис ICU.** Каждое сообщение разбирается `@formatjs/icu-messageformat-parser` с `requiresOtherClause: true`. Ловятся незакрытые и лишние скобки, незакрытые теги, `plural` или `select` без `other`. И имена форматов, которых нет ни в [formats.ts](../src/shared/i18n/formats.ts), ни среди встроенных стилей ICU: опечатку `{price, number, curency}` next-intl молча пропускает.
6. **Plural-категории CLDR.** В `plural` и `selectordinal` нет категорий, которых у локали не бывает. Если сообщение расписывает хоть одну категорию кроме `other`, оно расписывает все. Для ru и uk это `one`, `few`, `many`, `other`.
7. **Число в ветках plural.** Если его печатает `other`, его печатает и каждая категория, в которую входит несколько чисел: ru `one` — это 1, 21, 31…, и `one {один элемент}` показался бы для 21.
8. **JSON.** Файл разбирается, ни один ключ не записан дважды: `JSON.parse` молча оставляет последний. В ключах нет точек: плоскую выгрузку (`"home.title": "…"`) next-intl не прочитает, ему нужны вложенные объекты.

Список локалей берётся из `routing.locales`, поэтому новая локаль попадает в проверку сама. О словаре, для которого нет локали, скрипт пишет замечание. При любой ошибке он выходит с кодом 1, и CI на этом останавливается.

### Перевод отстаёт: `--allow-missing`

```bash
npm run check:translations -- --allow-missing
```

С этим флагом пропущенный, лишний и пустой перевод — замечание, а не ошибка: на сайте в это время стоит текст `defaultLocale`. Всё остальное по-прежнему ошибка. Так скрипт запускает CI, чтобы готовая фича не ждала переводчиков. **Перед релизом запусти его без флага.**

```
⚠ 3 note(s):
  - uk: contactForm.submit — missing (present in en)
  - uk: home.old — extra (absent from en)
  - uk: home.title — empty string
✓ en, ru, uk: keys, ICU syntax, arguments, tags and plural categories in sync with en
```

Другие словари, например выгрузку из TMS, проверь через аргументы — папка, исходная локаль, остальные: `npm run check:translations -- ./export en ru uk`.

### Как выглядят ошибки

Вывод на копии сообщений с шестью намеренными поломками. В ru: plural только с `one`/`other`, `{name}` переименован в `{nam}`. В uk: удалён ключ, незакрытая скобка, лишняя категория `two`, потерян тег `<link>`:

```
✗ 7 translation problem(s):
  - ru: contact.errors.messageTooShort — {min, plural} is missing few, many (CLDR for ru: one, few, many, other)
  - ru: plurals.greeting — missing argument {name}
  - ru: plurals.greeting — unknown argument {nam}
  - uk: contactForm.submit — missing (present in en)
  - uk: contact.errors.emailInvalid — invalid ICU: EXPECT_ARGUMENT_CLOSING_BRACE at "{email"
  - uk: contact.errors.messageTooLong — {max, plural} has categories two that uk doesn't use (CLDR: one, few, many, other)
  - uk: plurals.terms — missing tag <link>
```

Остальные проверки, отдельным прогоном: в ru добавили ключ с точкой, опечатались в имени формата, из `select` убрали ветку, `{date, date, long}` заменили на `{date}`, а `{min, plural, …}` — на простой `{min}`; в `en` оставили пустую строку:

```
  - en: contactForm.submit — empty string
  - ru: header.home — a dot in the key, next-intl reads only nested objects
  - ru: contactEmail.body — unknown format "lnog", it has to be in formats.ts
  - ru: plurals.role — {role, select} is missing the "editor" branch
  - ru: blog.publishedOn — {date} takes a text, en passes a date
  - ru: contact.errors.messageTooShort — {min} is not declined: en uses {min, plural, …} and ru has 4 plural forms
```

На файле с битым JSON скрипт останавливается сразу:

```
✗ ru.json: Expected double-quoted property name in JSON at position 33 (line 4 column 3)
```

Без ошибок:

```
✓ en, ru, uk: keys, ICU syntax, arguments, tags and plural categories in sync with en
```

### Детали, которые стоит знать

- **Категории берутся из `Intl.PluralRules` того Node, на котором идёт проверка.** Это CLDR из ICU, встроенного в Node. Держи локально ту же мажорную версию Node, что в CI и в проде. В CI стоит `node-version: 26` ([ci.yml](../.github/workflows/ci.yml)): это Active LTS и версия, которую Vercel берёт по `engines: >=24`. Node 24 тоже подходит, но строки `Intl` местами отличаются ([05-formatting.md](./05-formatting.md#реальный-вывод-demoformats)).
- **Сообщение только с `other`** (`{count, plural, other {# items}}`) проходит: оно корректно для любой локали. Ошибкой считается только неполный набор.
- **Точные совпадения `=0`, `=1`** — не категории CLDR, их скрипт не проверяет и не требует.
- **Простой `{x}` вместо `plural` — ошибка, если у языка больше одной plural-формы.** `Минимум {min} символов` в ru скрипт поймает (вывод выше). Без этой проверки склонение пропало бы молча: типы строятся по `en.json`, а e2e-тест формы при `min = 10` видит совпадающий текст «Минимум 10 символов». Для языка с одной формой (`ja`, `zh`: только `other`) такой перевод проходит. Простой `{x}` там, где `en` передаёт число без склонения (`{n, number}`), тоже разрешён: сообщение просто печатает значение. Дату скрипт проверяет строго: `{date}` вместо `{date, date, long}` он поймает.
- **Лишняя ветка `select`** в переводе ошибкой не считается: сверяются только ветки из `en`.

### Чего скрипт не проверяет

- **Какие namespace уходят на клиент.** Namespace передаются по страницам через `<ClientMessages>`, и забытый ловит e2e ([ниже](#фикстура-любая-ошибка-в-консоли-валит-тест)).
- **Опечатки и смысловые ошибки в самом `en.json`**, если сообщение остаётся валидным ICU. Сверять не с чем: такое видно только в e2e-тестах, которые проверяют текст, и на ревью. Аргумент, потерянный в `en.json` (например, съеденный апострофом в `'{name}'`), всё же всплывёт: у остальных локалей скрипт сообщит `unknown argument {name}`. Проверено мутацией.
- **Опечатки в number-скелетонах** (`::compct-short`) и смысл перевода. Английский текст, скопированный в `ru.json`, для скрипта — обычный перевод.
- **Содержимое массивов и `<br/>`** ([04-icu-messages.md](./04-icu-messages.md)).
- **Неиспользуемые ключи.**

### `eloqnt lint` — официальная опция

Документация next-intl советует линтер сообщений [@eloqnt/cli](https://cli.eloqnt.dev/docs): «This tool is purpose-built for `next-intl`, and uses AST-level analysis to catch common issues». В официальном `example-app-router` это весь скрипт `lint`. В шаблон он не добавлен, но проверен на нём (версия 0.9.1). Нужен конфиг:

```ts
// Example — .eloqnt/config.ts (npm i -D @eloqnt/cli)
import { defineConfig } from '@eloqnt/cli'

export default defineConfig({
  srcPath: './src',
  messages: {
    path: './src/shared/i18n/messages',
    locales: 'infer',
    sourceLocale: 'en',
    format: 'json',
  },
  lint: {
    // Used, but the linter can't see it: `t` is a parameter of buildContactSchema(t),
    // and the email is built with createTranslator.
    overrides: [{ keys: ['contact.errors.*', 'contactEmail.*'], rules: { 'orphan-message': 'off' } }],
  },
})
```

Без `overrides` он сообщает `orphan-message` о шести ключах: четыре `contact.errors.*` читает `t`, переданный параметром в `buildContactSchema(t)` ([12-server-actions.md](./12-server-actions.md)), два `contactEmail.*` — `createTranslator`. С `overrides` ошибок нет.

Инструменты дополняют друг друга. `eloqnt lint` смотрит в код и находит неиспользуемые (`orphan-message`) и несуществующие (`undefined-key`) ключи, чего `check:translations` не умеет. Ещё он требует, чтобы `=0` из `en` был и в переводе (`inconsistent-exact-plurals`). На намеренно испорченных словарях он пропустил неполный набор plural-форм в ru (`one`/`other` без `few`/`many`), потерянную ветку `select` и пустую строку в самом `en.json`, а `check:translations` нашёл все три. Пропавший или пустой перевод в ru/uk для `eloqnt lint` только предупреждение (`missing-translation`), код выхода остаётся 0, как у `check:translations` с `--allow-missing`. Строгий вариант — `eloqnt lint --strict`.

## Unit-тесты

[tests/unit](../tests/unit) — тесты на `node:test` (запуск через `tsx --test`), без браузера и без сборки. `npm run test:unit` можно гонять сразу после `npm ci`, на шаблоне он занимает пару секунд.

- **[proxy-matcher.test.ts](../tests/unit/proxy-matcher.test.ts)** проверяет matcher из [src/proxy.ts](../src/proxy.ts). Matcher решает, какие запросы вообще получают обработку локали, и слишком широкое исключение молча ломает страницы дефолтной локали. Тест требует, чтобы proxy срабатывал на страницах, включая `/apiary` и `/api-docs`. И чтобы пропускал `/api`, `/_next`, `/_vercel`, файлы с точкой и `opengraph-image` на любой глубине. Отдельный тест закрепляет компромисс стандартного matcher next-intl: любой путь с точкой, в том числе slug вроде `/blog/v1.2`, идёт мимо proxy, поэтому точки в URL страниц не используй. Next читает `config.matcher` статически, поэтому тест берёт строку или массив строк из файла как текст и не импортирует proxy. Проверка идёт через `unstable_doesMiddlewareMatch` из `next/experimental/testing/server` (API экспериментальный, имя осталось от middleware).
- **[href.test.ts](../tests/unit/href.test.ts)** проверяет `splitHref` и `toLinkHref` из [src/shared/lib/href.ts](../src/shared/lib/href.ts). Внутренний путь с query или hash разбирается в объект, чтобы обёртка `Link` применила `pathnames`. Якоря (`#faq`), голый query (`?page=2`), внешние и относительные ссылки, `mailto:` и `tel:` остаются строкой. Protocol-relative `//cdn…` обёртка превращает в `https://cdn…`, иначе next-intl добавил бы к нему префикс локали.
- **[localize-path.test.ts](../tests/unit/localize-path.test.ts)** проверяет `localizePath`: префикс, локализованный путь, query и hash. На нём построены canonical, hreflang, sitemap и RSS.
- **[messages.test.ts](../tests/unit/messages.test.ts)** проверяет fallback: частично переведённый namespace сохраняет остальные ключи из `en`, пустая строка заменяется текстом `en`, `loadMessages` подставляет пропущенный ключ в каждой локали, а общие словари при слиянии не портятся. И письмо из [confirmation-email.ts](../src/features/contact/api/confirmation-email.ts) в каждой локали: тема на языке получателя, `lang` и `dir` на `<html>` и внутри `<body>`, ссылка с префиксом локали, дата в `TIME_ZONE`, а не в поясе машины, ни одного необработанного тега. Это же доказывает, что `loadMessages` работает вне Next.js — в cron или воркере очереди.
- **[contact-schema.test.ts](../tests/unit/contact-schema.test.ts)** проверяет правила формы: адреса в национальных доменах, один адрес, лимиты 10 и 1000 символов без пробелов по краям.
- **[feed.test.ts](../tests/unit/feed.test.ts)** проверяет `escapeXml`: заголовок из CMS не ломает RSS.
- **[check-translations.test.ts](../tests/unit/check-translations.test.ts)** проверяет сам скрипт: кроме него, словари `ru` и `uk` не проверяет никто. Каждая поломка маленького русского словаря из временной папки должна попасть в отчёт. От языков проекта эти проверки не зависят. Сами словари проекта тест прогоняет с `--allow-missing`, как CI.
- **[i18n-types.ts](../tests/unit/i18n-types.ts)** не запускается, его проверяют `tsc` и `next build`. Если строгие типы сообщений, форматов или локали пропадут, `@ts-expect-error` окажется лишним, и проверка упадёт.
- **[contact-form.test.tsx](../tests/unit/contact-form.test.tsx)** рендерит клиентский компонент, см. ниже.

### Тест компонента

Клиентскому компоненту вне Next.js нужен `NextIntlClientProvider`, и всё, что в приложении даёт `request.ts`, передаёшь сам: `locale`, `messages`, `timeZone`. Так проверяется `ContactForm`, без новых зависимостей:

```tsx
      const { contactForm } = await loadMessages(locale)
      const html = renderToStaticMarkup(
        <NextIntlClientProvider
          locale={locale}
          messages={{ contactForm }}
          timeZone="UTC"
          // Without it a missing message only prints an error.
          onError={(error) => {
            throw error
          }}
        >
          <ContactForm action={async (state) => state} />
        </NextIntlClientProvider>
      )
```

Провайдер получает только `contactForm`. Если компонент начнёт читать другой namespace, тест упадёт с `MISSING_MESSAGE` за миллисекунды, без сборки и браузера. Зато забытый `<ClientMessages>` на самой странице он не увидит: это работа e2e.

Рендер в строку проверяет тексты и namespace, но не клики и эффекты. Если интерактивных компонентов много, возьми Vitest и Testing Library. Пример проверен на копии шаблона (Vitest 5.1, jsdom 31, которому нужен Node ≥ 24.15):

```bash
npm i -D vitest jsdom @vitejs/plugin-react @testing-library/react @testing-library/dom
```

```ts
// Example — vitest.config.mts
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'jsdom',
    include: ['tests/component/**/*.test.tsx'],
    // next-intl's ESM build imports `next/navigation` without an extension.
    server: { deps: { inline: ['next-intl'] } },
  },
})
```

```tsx
// Example — tests/component/plurals.test.tsx, run with `npx vitest run`
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, test } from 'vitest'

import { PluralsPlayground } from '@/app/[locale]/demo/plurals/_components/PluralsPlayground'
import { loadMessages } from '@/shared/i18n/load-messages'

test('plural forms and the localized link in ru', async () => {
  const { plurals } = await loadMessages('ru')
  render(
    <NextIntlClientProvider
      locale="ru"
      messages={{ plurals }}
      timeZone="UTC"
      onError={(error) => {
        throw error
      }}
    >
      <PluralsPlayground />
    </NextIntlClientProvider>
  )
  expect(screen.getByRole('link', { name: 'условия' }).getAttribute('href')).toBe('/ru/o-nas?ref=terms')

  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '21' } })
  expect(screen.getByText('21 элемент')).toBeDefined()
})
```

Без `server.deps.inline` компонент с `Link` или `useRouter` из `@/shared/i18n/navigation` падает с `Cannot find module '…/next/navigation'`. Для Jest то же решает `transformIgnorePatterns` ([документация next-intl](https://next-intl.dev/docs/environments/testing)). Async Server Components Vitest не поддерживает, их проверяй через e2e.

## e2e на Playwright

Тесты лежат в [tests/e2e](../tests/e2e), конфиг — [playwright.config.ts](../playwright.config.ts).

### Почему против production-сборки

Тесты гоняются против `next start`, а не `next dev`. Только так проверяется то, что увидит пользователь: пререндеренные страницы, proxy с реальными редиректами и cookie, префетч ссылок (в dev он выключен), статусы 404, настоящая гидрация. В dev страницы рендерятся по запросу, а `getMessageFallback` из [request.ts](../src/shared/i18n/request.ts) отдаёт `[!namespace.key]` вместо `namespace.key`.

Обратное тоже верно: часть ошибок видна только в `next dev`. Это проверки Cache Components на мгновенную навигацию. Например, страница с `generateStaticParams`, которая читает `params` вне `<Suspense>`, собирается и проходит тесты, а dev показывает «encountered URL data during prerendering or a navigation» ([02-app-router.md](./02-app-router.md#cache-components)). Поэтому изменённую страницу открой и в `next dev`.

### Запуск локально

```bash
npm run build
npx playwright install   # once: Chromium, Firefox, WebKit
npm run test:e2e
```

- **Три движка.** В [playwright.config.ts](../playwright.config.ts) три проекта: `chromium`, `firefox` и `webkit`. Комментарий в конфиге объясняет зачем: у WebKit и Firefox свои ICU-данные, вывод консоли и поведение fetch, а пользователи Safari — реальные пользователи. Для быстрого локального прогона ограничься одним: `npx playwright test --project=chromium`.
- **Сервер.** Playwright сам запускает `npx next start -p 3100` и ждёт ответа `/`. Порт меняется переменной `PORT`.
- **Переиспользование.** Уже запущенный сервер Playwright возьмёт, только если задан `PW_REUSE_SERVER=1`. Тогда после каждой пересборки перезапускай свой `next start -p 3100`, иначе тесты пойдут против старой сборки.
- **`SITE_URL` должен совпадать у сборки и тестов.** Статические страницы получают канонический origin при сборке ([src/shared/config/site.ts](../src/shared/config/site.ts)). Тесты берут `SITE_URL` из окружения ([fixtures.ts](../tests/e2e/fixtures.ts)) и сравнивают с ним canonical, hreflang, `og:url`, sitemap и robots. `playwright.config.ts` загружает `.env*` через `loadEnvConfig` из `@next/env` в том же режиме, что `next build`: `.env.production.local`, `.env.local`, `.env.production`, `.env`. Поэтому `SITE_URL` из `.env.local` видят обе стороны. По умолчанию обе берут `http://localhost:3000`. Это канонический origin, а не адрес тестового сервера, поэтому порт и не совпадает с 3100.
- **`VERCEL_PROJECT_PRODUCTION_URL` фикстура не читает.** Если сборка взяла origin из него, передай тестам `SITE_URL=https://<этот домен>` явно.
- **Браузер на языке по умолчанию.** `locale: routing.defaultLocale` в конфиге: URL без префикса отдаёт `defaultLocale`, пока тест сам не задаст `Accept-Language`. Сменишь `defaultLocale` — браузер подстроится, но тексты и адреса примерно в двадцати тестах придётся поправить.

Один файл или группа тестов:

```bash
npx playwright test forms-errors
npx playwright test -g "language switcher"
```

### Что покрыто

Пять файлов, каждый тест прогоняется в трёх движках. Всё вместе — около минуты на ноутбуке:

| Файл | Что проверяет |
|---|---|
| [routing.spec.ts](../tests/e2e/routing.spec.ts) | `/` редиректит по `Accept-Language`, а браузеру на языке по умолчанию отдаёт страницу без префикса; любой URL без префикса (`/about`) уводит на язык из `Accept-Language` или cookie; cookie `NEXT_LOCALE` важнее `Accept-Language`; запросы клиентского роутера остаются на языке URL; редирект сохраняет query, а `/en/…` записывает cookie `en`; proxy ставит сессионную cookie (без `Max-Age`/`Expires`, `Path=/`, `SameSite=lax`) только на document-запросах, а на `Sec-Fetch-Dest: empty` — нет; `/en/blog` → `/blog` (`as-needed`); `<html lang dir>` в каждой локали; локализованные пути `/about`, `/ru/o-nas`, `/uk/pro-nas` и редирект `/ru/about` → `/ru/o-nas`; `Link` сохраняет маппинг пути вместе с query; 404 — неизвестный путь в локали и неизвестный slug с переведённым заголовком вкладки, slug со знаком процента (`/blog/100%25`), неизвестный первый сегмент (`/xx/about` — 404 дефолтной локали с шапкой), пути мимо proxy (`/api/does-not-exist`, `/unknown.txt`, `/nested/unknown.txt`) — английская корневая `not-found.tsx`, после её «Go home» у главной есть `lang` |
| [seo.spec.ts](../tests/e2e/seo.spec.ts) | canonical + hreflang для всех локалей и `x-default`; свои OG-теги страницы и `og:image` на `/<locale>/opengraph-image` (200, `image/png`); картинка `en` без редиректа, для неизвестной локали — 404; картинка и RSS отдаются из пререндера; шаблон `title`; JSON-LD с `inLanguage`; `noindex` у демо и его отсутствие у контентных страниц; sitemap (по `<url>` на страницу × локаль, `x-default`, без `/demo/`), каждый его URL отвечает 200 без редиректа, а canonical и hreflang в `<head>` совпадают с sitemap; в sitemap есть каждая страница без `noindex`; robots.txt; защитные заголовки и отсутствие hreflang в `Link`-заголовке proxy |
| [i18n.spec.ts](../tests/e2e/i18n.spec.ts) | обход страниц из сборки во всех локалях: статус 200, `lang`, ни одной ошибки в консоли, ни пикселя горизонтальной прокрутки на ширине 360 px в `ltr` и `rtl`; слово шире экрана переносится; шапка отражается в RTL; текст на другом языке берёт свой шрифт; меню отмечает открытую страницу; какие namespace уходят на клиент с каждой страницы (layout — только `error`; `/contact` добавляет `contactForm`, а серверный `contact` не отдаёт); LangSwitcher (серверный рендер с нативными названиями, сохранение локализованного пути, многозначного query и cookie, переход на дефолтную локаль и перезагрузка после него, slug поста на новом языке, клавиатура и фокус, выбор до гидрации, работа без JS, замена записи в истории); ICU-демо (plural по CLDR, значения, введённые до гидрации, `selectordinal`, форматы на сервере, относительное время в браузере) |
| [blog.spec.ts](../tests/e2e/blog.spec.ts) | свой slug у каждого языка: английская ссылка в русском браузере приводит на русский пост, переключатель открывает slug выбранного языка, hreflang и canonical указывают на свои адреса; в сборке у локали только её slug, чужой отвечает 307; статья есть в HTML без JS, а клик по каждому посту из списка работает с отключённой сетью; пост без перевода: 200, пометка, `lang` на тексте, canonical на оригинал, нет в списке, hreflang и sitemap; RSS каждой локали (ссылки, даты, порядок) и 404 для неизвестной |
| [forms-errors.spec.ts](../tests/e2e/forms-errors.spec.ts) | форма: переведённые ошибки, фокус и сохранение ввода, в том числе набранного до гидрации и когда запрос не дошёл до сервера; toast не повторяется при возвращении на страницу; подменённая локаль даёт английский ответ, а не 500; направление полей на RTL-странице; `global-error` на языке страницы; после успеха — строка `role="status"` в форме, toast, очистка формы и локализованная подпись региона уведомлений; отправка без JS: текст ошибки на языке страницы, сохранённый ввод и подтверждение успеха в той же строке `role="status"`; error boundary на языке страницы и восстановление через `retry` |
| [links.spec.ts](../tests/e2e/links.spec.ts) | каждая внутренняя ссылка каждой страницы ведёт на 200. `href` — обычная строка, поэтому ссылку на удалённую страницу TypeScript и сборка пропускают |

Шесть приёмов, которые пригодятся в своём проекте:

- **`getByRole` вместо `locator` после перехода.** Next.js прячет прошлые страницы, но оставляет их в DOM. После смены языка `locator('h1')` и `locator('header button')` находят по два элемента, `getByRole` — один: скрытые он пропускает (проверено в трёх движках, причина — в [02-app-router.md](./02-app-router.md#prefetch-optimisticrouting-и-скрытые-страницы)).
- **Переполнение вёрстки.** Перевод длиннее оригинала, и страница начинает прокручиваться вбок. Обход сужает окно до 360 px и сравнивает `scrollWidth` с `clientWidth`.
- **RTL без RTL-локали.** Тест ставит `document.documentElement.dir = 'rtl'` прямо на странице. Физические отступы и координаты проявятся до того, как появится арабский перевод.
- **Уникальный slug для 404.** Ответ на неизвестный slug кешируется. Если первый запрос отдаёт `200`, а следующие `404` (soft 404), тест с постоянным slug упадёт один раз и потом будет зелёным. Поэтому slug собирается из имени движка и `Date.now()`.
- **Клик без сети.** `context.setOffline(true)` перед кликом доказывает, что страница загружена заранее, а не успела прийти с быстрого localhost.
- **Ввод до гидрации.** `gotoBeforeHydration` из [fixtures.ts](../tests/e2e/fixtures.ts) придерживает скрипты, пока тест не вызовет возвращённую функцию. До этого на странице только статический HTML, как на медленной сети. Без неё такая ошибка выглядит как случайное падение: тест изредка успевает заполнить поле раньше, чем React оживит страницу.

Как проверяется, что namespace ушёл на клиент. Сообщения провайдера попадают в HTML внутри RSC payload, где кавычки экранированы. Поэтому тест ищет подстроку вида `\"contactForm\":{\"<первый ключ>\"`. Первый ключ отличает namespace от одноимённого конфига: `formats` — это и namespace демо, и `formats` из `request.ts`, которые провайдер тоже сериализует:

```ts
  const shipped = (html: string, ns: keyof typeof messages) =>
    html.includes(`\\"${ns}\\":{\\"${Object.keys(messages[ns])[0]}\\"`)
```

### Фикстура: любая ошибка в консоли валит тест

Все спеки импортируют `test` из [fixtures.ts](../tests/e2e/fixtures.ts), а не из `@playwright/test`:

```ts
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        // 404s are judged by the network listener below: the console text and
        // its location differ between Chromium, Firefox and WebKit.
        if (message.text().includes('status of 404')) return
        errors.push(message.text())
      })
      // The 404 of the document itself is expected on 404 pages; a 404 of any
      // other request (prefetch, script, image) is a real error.
      page.on('response', (response) => {
        if (response.status() === 404 && response.request().resourceType() !== 'document') {
          errors.push(`404 ${response.url()}`)
        }
      })
      page.on('pageerror', (error) => errors.push(error.message))
      await use(errors)
      expect(errors, 'console errors').toEqual([])
    },
    { auto: true },
  ],
})
```

`auto: true` включает фикстуру в каждом тесте, даже если тест её не запрашивает. Исключение одно: 404 самого документа на страницах 404. Консольные сообщения о 404 фикстура пропускает, потому что их текст различается между движками, а 404 судит по сетевым ответам: 404 любого запроса, кроме документа (чанка, картинки, prefetch), остаётся ошибкой. Фикстура ловит:

- **сообщения, которые не дошли до клиента.** На клиенте у next-intl `onError` по умолчанию — `console.error`, так что `MISSING_MESSAGE` попадает в консоль. `onError` из `request.ts` сюда не доходит: функции не сериализуются на клиент;
- **расхождения гидрации**, например форматирование дат и чисел, которое на сервере и в браузере дало разный результат;
- **необработанные исключения** на странице.

**Почему не статическая проверка.** Искать regex'ом `useTranslations('ns')` в файлах с `'use client'` недостаточно. Каждая страница передаёт свой набор через `<ClientMessages>`, и какой островок под какой обёрткой рендерится, определяет дерево компонентов. Компонент без `'use client'` тоже становится клиентским, если его импортирует клиентский модуль. e2e смотрит на результат: страница отрендерилась, и в консоли нет `MISSING_MESSAGE`.

**Ограничение:** фикстура видит только то, что отрендерилось. Ключ, который показывается лишь после действия (ошибка валидации, toast, состояние после клика), проверен, только если тест до него дошёл. Поэтому у формы и error boundary есть отдельные тесты с взаимодействием.

Тест, который вызывает ошибку намеренно ([forms-errors.spec.ts](../tests/e2e/forms-errors.spec.ts)), убирает из массива только эту ошибку. Всё остальное, например `TypeError: retry is not a function` или `MISSING_MESSAGE` из `error.tsx`, остаётся, и фикстура валит тест:

```ts
  // Drop only the intentional demo error (Firefox prints it as just "Error");
  // anything else — e.g. "TypeError: retry is not a function" or a
  // MISSING_MESSAGE from error.tsx — stays and fails the test via the fixture.
  const unexpected = consoleErrors.filter(
    (message) => !message.includes('Demo error thrown on purpose') && message.trim() !== 'Error'
  )
  consoleErrors.splice(0, consoleErrors.length, ...unexpected)
```

## CI

[.github/workflows/ci.yml](../.github/workflows/ci.yml) запускается на push в `main` и на pull request. Job только читает репозиторий: `permissions: contents: read`, checkout с `persist-credentials: false`. `npm ci`, сборка и тесты исполняют сторонний код, и токен с правом записи им не нужен. Node 26, шаги идут от дешёвых к дорогим:

1. `npm ci`
2. `npm run check:translations -- --allow-missing`: пропущенный перевод здесь [не ошибка](#перевод-отстаёт---allow-missing)
3. `npm run lint`
4. `npm run typecheck` — сначала `next typegen`: типы маршрутов, `next/root-params` и `en.d.json.ts` генерируются и в git не лежат
5. `npm run build`
6. `npx playwright install --with-deps` — Chromium, Firefox и WebKit с системными зависимостями
7. `npm test` — unit, затем e2e
8. артефакт `playwright-report` на 7 дней — при любом исходе, кроме отмены (`if: ${{ !cancelled() }}`), то есть и после прогона, где упавший тест прошёл на повторе

`SITE_URL: https://example.com` задан на уровне job, поэтому сборка и тесты видят одно значение. В CI Playwright запрещает `test.only` (`forbidOnly`), делает один повтор упавшего теста и снимает trace на повторе (`trace: 'on-first-retry'`). Репортер `github` выводит ошибки аннотациями в PR, `html` собирает отчёт для артефакта. Сервер не переиспользуется: `PW_REUSE_SERVER` в CI не задан.

[.github/dependabot.yml](../.github/dependabot.yml) раз в неделю открывает pull request с новыми версиями npm-пакетов и GitHub Actions, и CI проверяет каждый из них. Пакеты Next.js, React, Tailwind и локализации идут отдельными группами: если тесты упали, видно, из-за чего. TypeScript 7 и новые мажорные версии `@types/node` пропускаются, причины записаны в самом файле. Оповещения об уязвимостях от этого файла не зависят, их включают в настройках репозитория.

Кеш `.next/cache` не сохраняется, поэтому сборка пишет «No build cache found»: на шаблоне он экономит около 2 секунд. Когда сборка станет долгой, добавь `actions/cache` по [руководству Next.js](https://nextjs.org/docs/app/guides/ci-build-caching).

## Как добавить тест

### Новая страница

Как добавить саму страницу — в [AGENTS.md](../AGENTS.md#добавление-страницы). В обход она попадёт сама: `PAGES` в [fixtures.ts](../tests/e2e/fixtures.ts) — это страницы из `.next/prerender-manifest.json` последней сборки, у маршрута с параметром — до трёх на локаль. Обход упадёт на любой ошибке в консоли и на прокрутке при ширине 360 px, а [seo.spec.ts](../tests/e2e/seo.spec.ts) — если страницы без `noindex` нет в sitemap. Остаётся:

1. Маршрута без `generateStaticParams` в манифесте нет: напиши для него отдельный тест.
2. Если на странице есть клиентские островки, допиши их namespace в `islands` теста «every page ships `error` and the namespaces of its own islands» ([i18n.spec.ts](../tests/e2e/i18n.spec.ts)). Без записи тест ждёт, что страница отдаёт клиенту только `error`.
3. Если у страницы локализованный путь, добавь его в кейсы `localized pathnames` ([routing.spec.ts](../tests/e2e/routing.spec.ts)).
4. Служебная страница с `noindex` — проверь мету `robots` и отсутствие в sitemap, как у `/demo/*`.
5. Для состояний после действия (ошибки, toast, модалки) напиши тест, который до них доходит, и проверь текст на нелатинской локали.

Пример:

```ts
// Example: tests/e2e/pricing.spec.ts
import { expect, test } from './fixtures'

test('pricing renders localized prices', async ({ page }) => {
  await page.goto('/uk/pricing')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ціни')
  await expect(page.locator('html')).toHaveAttribute('lang', 'uk')
})
```

Тексты в тестах — литералы на конкретном языке. Так тест падает, если на странице показался ключ вместо перевода или текст не той локали.

### Новая локаль

Все шаги — в [AGENTS.md](../AGENTS.md#добавление-новой-локали). Тесты править не нужно: `check:translations`, unit и e2e берут список из `routing.locales`, и обход страниц с шириной 360 px пройдёт по новой локали сам. Проверено на копии шаблона с арабской локалью. Тест `<html lang dir>` берёт ожидаемое направление из `Intl.Locale`, поэтому неверная запись в `TEXT_DIRECTION` его уронит.

Проверки текстов новой локали (локализованный путь, 404, plural-демо) добавь по желанию.
