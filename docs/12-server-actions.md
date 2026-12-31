# Server Actions с переводами

В шаблоне это форма `/contact`: Server Action, валидация на zod, ошибки на языке страницы, при успехе — inline-сообщение и toast. Форма работает и без JavaScript.

Коротко:

- **Локаль передаётся в action явно.** `next/root-params` в Server Actions не работает, поэтому `getTranslations('ns')` без локали там падает. Page привязывает локаль через `submitContact.bind(null, locale)`, а action вызывает `getTranslations({ locale, namespace })`.
- **`.bind` делается в Server Component.** Если вызвать `.bind` в том же Client Component, где стоит `useActionState`, отправка без JS вешает сервер.
- **Bound-аргумент приходит от клиента**, поэтому action проверяет его через `hasLocale`.
- **Ошибка валидации возвращает введённые значения.** React сбрасывает `<form action>` после каждого action, и без `values` + `defaultValue` ввод бы стирался.
- **Числовые лимиты в сообщениях пишутся через `plural`**, иначе получится «Минимум 2 символов».
- **Письмо собирает `createTranslator`**, а не `getTranslations`: тот же код работает в cron и в воркере очереди.

Переводы в Server Components и `generateMetadata` описаны в [03-translations.md](./03-translations.md).

## Из чего состоит

| Файл | Роль |
|---|---|
| [src/app/[locale]/contact/page.tsx](../src/app/[locale]/contact/page.tsx) | Server Component, в слайс не входит. Привязывает локаль к action, оборачивает форму в `<ClientMessages>` |
| [src/features/contact/api/actions.ts](../src/features/contact/api/actions.ts) | `'use server'`: `submitContact` и тип `ContactFormState` |
| [src/features/contact/api/confirmation-email.ts](../src/features/contact/api/confirmation-email.ts) | Письмо-подтверждение на языке отправителя |
| [src/features/contact/model/schema.ts](../src/features/contact/model/schema.ts) | Фабрика zod-схемы `buildContactSchema(t)` |
| [src/features/contact/ui/ContactForm.tsx](../src/features/contact/ui/ContactForm.tsx) | `'use client'`: `useActionState`, поля, inline-сообщение об успехе, toast |
| [src/features/contact/index.ts](../src/features/contact/index.ts) | Барель слайса: `ContactForm`, `submitContact`, `ContactFormState` |

`page.tsx` лежит в `app/` и собирает их вместе. `submitContact` экспортируется из бареля, потому что привязку делает page, а не сама форма.

## Локаль передаётся в action явно

### Почему не из контекста запроса

**Root params в Server Actions недоступны.** В документации Next.js (`next-root-params.md`): «`next/root-params` can be used in Server Components. It cannot be used in Client Components, Server Actions, or Route Handlers». Без явной локали `getTranslations` попадает в ветку `if (!locale)` в [request.ts](../src/shared/i18n/request.ts) и вызывает `rootParams.locale()`. Отправка формы заканчивается HTTP 500, а в логе сервера появляется:

```
Error: `import('next/root-params').locale()` was used inside a Server Action. This is not supported. Functions from 'next/root-params' can only be called in the context of a route.
```

Ждать, что это изменится, не стоит: поддержку Next.js обещает только для Route Handlers, остальные ограничения та же страница называет постоянными: «Most of these are permanent constraints of how root parameters work». Action не привязан к маршруту, и при вызове из разных root layout значение было бы неоднозначным. В примерах next-intl action тоже принимает `locale` аргументом.

**Action — отдельный POST, и он проходит через proxy.** Пользователь открыл `/contact` на английском, в другой вкладке переключился на русский (cookie `NEXT_LOCALE=ru`) и отправил форму. POST клиентского роутера proxy не редиректит, а action знает свою локаль, поэтому ошибки приходят на языке страницы, которую видит пользователь: английские.

Остаётся один край — тот же сценарий без JS. Такой POST — загрузка страницы, он получает 307 на `/ru/contact`. Браузер идёт за редиректом, и сервер рендерит `/ru/contact`: страница русская, а ошибки английские, на bound-локали `en`. Редирект бывает только у такого POST на страницу дефолтной локали без префикса (`as-needed`). Префиксный `/ru/contact` с cookie `uk` proxy не трогает, и ошибки приходят по-русски.

### Как это сделано

Page привязывает локаль ([contact/page.tsx](../src/app/[locale]/contact/page.tsx)):

```tsx
export default async function ContactPage() {
  const locale = await getLocale()
```

```tsx
<ClientMessages namespaces={['contactForm']}>
  {/* Server Actions can't read next/root-params, so the locale is bound
      here, on the server, and the action translates its errors with it. */}
  <ContactForm action={submitContact.bind(null, locale)} />
</ClientMessages>
```

Action принимает её первым аргументом и проверяет ([actions.ts](../src/features/contact/api/actions.ts)):

```ts
export async function submitContact(
  requestedLocale: string,
  _prevState: ContactFormState,
  formData: FormData
): Promise<ContactFormState> {
  const locale = hasLocale(routing.locales, requestedLocale)
    ? requestedLocale
    : routing.defaultLocale
  const t = await getTranslations({ locale, namespace: 'contact.errors' })
```

Форма получает уже привязанный action пропом и о локали не знает:

```tsx
action: (state: ContactFormState, formData: FormData) => Promise<ContactFormState>
```

Явный `locale` проходит в `getRequestConfig` аргументом и перекрывает root param. Сообщения грузятся для этой локали, `formats`, `timeZone` и `onError` берутся из того же `request.ts`. Так же работает `getFormatter({ locale })`, если action форматирует даты или числа.

В самой странице и в её `generateMetadata` локаль не нужна: там root params доступны, и `getTranslations('contact')` работает без аргументов.

### Почему `.bind` в Server Component, а не в форме

В документации Next.js написано: «`bind` works in both Server and Client Components and supports progressive enhancement». Есть ловушка. Если `submitContact.bind(null, locale)` вызывается при рендере того же Client Component, где стоит `useActionState`, с JS форма работает, а отправка **без JS** вешает сервер: ответа нет, `next-server` занимает целое ядро CPU и не отвечает на остальные запросы. Хватает одного такого POST. Замер на Next.js 16.5.3, POST без JS. Там, где ответ 200, он приходит за 70–240 мс:

| Где вызван `.bind` | Ответ |
|---|---|
| Server Component (как в шаблоне) | 200 |
| клиентский родитель, готовый action приходит в форму пропом | 200 |
| уровень модуля | 200 |
| компонент с `useActionState`, в том числе через `useMemo` или `useState(() => …)` | нет ответа, соседняя страница тоже не отвечает |

Причина в React. После отправки без JS `useActionState` на сервере сверяет action с присланным, а для этого ждёт Promise с привязанными аргументами. Компонент приостанавливается и рендерится заново, `.bind` создаёт новый Promise, и так без конца. `useMemo` и `useState` не спасают: при приостановке первого рендера React отбрасывает их значения. Если `.bind` стоит выше по дереву, Promise один и тот же.

Привязка в Server Component проще всего: форма получает готовый action и не зависит от `useLocale`. Отправку без JS проверяет e2e ([14-testing.md](./14-testing.md)).

Альтернатива из той же документации Next — скрытое поле `<input type="hidden" name="locale" value={locale} />`. Проверка в action нужна точно такая же.

### Почему обязательна проверка `hasLocale`

Bound-аргументы проходят через клиент. В пререндеренном HTML `/ru/contact` локаль лежит открытым текстом в служебном поле формы:

```html
<input type="hidden" name="$ACTION_1:1" value="[&quot;ru&quot;,{&quot;status&quot;:&quot;idle&quot;}]"/>
```

Любой может отправить POST с другим значением. Без проверки строка уйдёт в ``import(`./messages/${locale}.json`)`` в [load-messages.ts](../src/shared/i18n/load-messages.ts). Бандлер ограничивает такой импорт файлами из `messages/`, так что чужие файлы не прочитать, но неизвестная локаль даёт 500 («Cannot find module './messages/xx.json'») вместо ответа формы. Шаблон в этом случае откатывается на `defaultLocale`: форма отвечает, просто по-английски.

То же правило действует для любой локали «снаружи»: из bound-аргумента, скрытого поля, БД, query или заголовка.

## zod-схема с переведёнными сообщениями

### Фабрика схемы

[schema.ts](../src/features/contact/model/schema.ts):

```ts
export function buildContactSchema(t: ContactErrorsT) {
  return z.object({
    email: z
      .string()
      .trim()
      .min(1, t('emailRequired'))
      .pipe(z.email({ pattern: EMAIL, error: t('emailInvalid') })),
    message: z
      .string()
      .trim()
      .min(MESSAGE_MIN, t('messageTooShort', { min: MESSAGE_MIN }))
      .max(MESSAGE_MAX, t('messageTooLong', { max: MESSAGE_MAX })),
  })
}
```

- **Почему фабрика.** Сообщениям нужен `t`, а он появляется только внутри запроса, после `await getTranslations(...)`. На уровне модуля его нет, поэтому схема собирается заново при каждом вызове action.
- **`ContactErrorsT`** выводится из `getTranslations`: `Awaited<ReturnType<typeof getTranslations<'contact.errors'>>>`. Ключи и ICU-аргументы `t` внутри фабрики проверяются по `en.json` ([03-translations.md](./03-translations.md)).
- **`z.email()` вместо `z.string().email()`.** В zod 4 метод `.email()` у строки помечен ``@deprecated Use `z.email()` instead.``
- **Почему `.pipe`, а не цепочка.** Проверки внутри одной схемы zod выполняет все. Для пустой строки цепочка `.min(1).email()` даёт сразу две ошибки: `too_small` и `invalid_format`. `.pipe` запускает `z.email()`, только если `.min(1)` прошла. Пустое поле получает «Введи email», а `bad` получает «Введи корректный email».
- **`EMAIL` — выражение zod с буквами любого языка.** Стандартное знает только латиницу и отказывает `user@пример.рф` и `info@пошта.укр`, даже в виде `user@xn--e1afmkfd.xn--p1ai`, который отправляет Chromium. Если почтовый провайдер требует домен в ASCII, переведи его через `domainToASCII` из `node:url`.
- **`.trim()` стоит до лимитов**, иначе сообщение из десяти пробелов проходит. Перенос строки из `<textarea>` браузер присылает двумя символами, CRLF. `readText` в [actions.ts](../src/features/contact/api/actions.ts) возвращает LF, и лимит видит столько же символов, сколько посетитель.
- **Лимиты считаются в code points** (с zod 4.5). Шесть эмодзи `😀` — это 6 символов для `.min()` и `.max()`, хотя `'😀'.repeat(6).length === 12`. Если хранилище ограничивает длину в байтах или UTF-16 units, проверяй этот лимит отдельно.

Action берёт первую ошибку каждого поля. `z.flattenError` группирует сообщения по полям, и они уже переведены:

```ts
const parsed = buildContactSchema(t).safeParse(values)

if (!parsed.success) {
  // First message per field; the messages are already translated.
  const { fieldErrors } = z.flattenError(parsed.error)
  return {
    status: 'error',
    fieldErrors: { email: fieldErrors.email?.[0], message: fieldErrors.message?.[0] },
    values,
  }
}
```

### Альтернатива из документации next-intl: схема без локали

next-intl предлагает другой путь ([Server Actions, Metadata & Route Handlers](https://next-intl.dev/docs/environments/actions-metadata-route-handlers)). Схема не знает про переводы, а сообщения подставляются при разборе через contextual error map:

```ts
// Example: locale-agnostic schema + per-parse error map (zod 4)
const contactSchema = z.object({
  email: z.string().min(1).pipe(z.email()),
  message: z.string().min(10).max(1000),
})

const parsed = contactSchema.safeParse(values, {
  error(issue) {
    switch (issue.code) {
      case 'too_small':
        return issue.path?.[0] === 'email'
          ? t('emailRequired')
          : t('messageTooShort', { min: Number(issue.minimum) })
      case 'too_big':
        return t('messageTooLong', { max: Number(issue.maximum) })
      case 'invalid_format':
        return t('emailInvalid')
      default:
        return z.locales[locale]().localeError(issue)
    }
  },
})
```

Пример проверен на zod 4.6.7: типы сходятся под `strict`, `issue.path` в error map доступен, коды маппятся в нужные ключи. Сравнение с фабрикой:

| | Фабрика `buildContactSchema(t)` | Схема без локали + error map |
|---|---|---|
| Где сообщения | рядом с каждым правилом | в одной функции по `issue.code` |
| Схема на клиенте | нет: ей нужен серверный `t` | да, ту же схему можно взять для клиентской валидации |
| Пересоздание | на каждый вызов action | один раз на модуль |
| Параметры правил | константы передаются в `t` явно | берутся из `issue.minimum` / `issue.maximum` |
| Что не замаплено | — | встроенный текст zod из `default` на языке страницы. Без этой ветки — английский: `Invalid input: expected string, received number` |

Для общей карты ошибок на много схем next-intl показывает хелпер `getValidationErrorMap()` с namespace `Validation`. В документации он вызывает `getTranslations('Validation')` без локали. С `next/root-params` внутри Server Action такой вызов упадёт, поэтому передай хелперу `locale` и вызывай `getTranslations({ locale, namespace: 'Validation' })`. Шаблон оставил фабрику: для одной формы она нагляднее, и каждое сообщение видно рядом со своим правилом. Если схема нужна и на клиенте или форм много, бери error map.

### Встроенные локали zod

В zod 4 есть готовые переводы ошибок. Годятся они только как подстраховка для правил без своего сообщения, как `default` выше или для всего разбора сразу:

```ts
// Example: the message set in the schema still wins
schema.safeParse(values, { error: z.locales[locale]().localeError })
```

- **Не вызывай `z.config(z.locales.ru())`.** Это глобальное состояние процесса: в замере два параллельных запроса, `ru` и `uk`, оба получили украинский текст.
- **Не показывай эти тексты вместо своих.** Они технические, и не все грамотные: ru «Слишком маленькое значение: ожидалось, что string будет иметь >=10 символов», uk «Неправильний адреса електронної пошти».
- Ключи `z.locales` пишутся без дефиса: для `pt-BR` это `ptBR`.

## Числа в сообщениях об ошибках: только через `plural`

Лимит подставляется в текст, поэтому сообщение должно склоняться. [ru.json](../src/shared/i18n/messages/ru.json):

```json
"messageTooShort": "{min, plural, one {Минимум # символ} few {Минимум # символа} many {Минимум # символов} other {Минимум # символа}}",
```

С простым аргументом `{min}` грамматика верна только при удачном значении константы. При `MESSAGE_MIN = 2` получилось бы «Минимум 2 символов», а в английском — «at least 1 characters». Что даёт `plural`:

| `min` | en | ru | uk |
|---|---|---|---|
| 1 | at least 1 character | Минимум 1 символ | Мінімум 1 символ |
| 2 | at least 2 characters | Минимум 2 символа | Мінімум 2 символи |
| 5 | at least 5 characters | Минимум 5 символов | Мінімум 5 символів |
| 21 | at least 21 characters | Минимум 21 символ | Мінімум 21 символ |
| 1000 | at least 1,000 characters | Минимум 1 000 символов | Мінімум 1 000 символів |

Ещё два плюса:

- `#` форматирует число по локали (`1,000` / `1 000`), а простой `{max}` вывел бы `1000`.
- Строгая типизация сообщений выводит `min` как `number`. Простой `{min}` типизировался бы как строка, и `t('messageTooShort', { min: MESSAGE_MIN })` не прошёл бы `tsc`.

Полноту категорий для каждой локали (ru и uk: `one`, `few`, `many`, `other`) проверяет `npm run check:translations`. Простой `{min}` вместо `plural` в переводе он тоже ловит: `{min} is not declined: en uses {min, plural, …} and ru has 4 plural forms` ([scripts/check-translations.ts](../scripts/check-translations.ts)). Синтаксис plural описан в [04-icu-messages.md](./04-icu-messages.md).

## Числа, которые вводит человек

Посетитель с английским браузером вводит на `/ru` цену `12,50`, а форма отправляет `1250`, и никакой ошибки нет. Так работает `<input type="number">` в Chromium и WebKit: он следует языку браузера, а не страницы. Firefox в том же случае отдаёт `12.5`.

Поэтому цену принимай текстом, а разбирай на сервере. `inputMode="decimal"` просит у телефона цифровую клавиатуру:

```tsx
<input id="price" name="price" inputMode="decimal" defaultValue={values?.price} />
```

```ts
// Example — src/shared/lib/parse-decimal.ts
/**
 * A price typed by a person, NaN if it isn't one. "12.5" and "12,5" are the same
 * in every language: the last group of a long number always has three digits.
 */
export function parseDecimal(locale: string, text: string): number {
  // One sign for all spaces and one for both apostrophes: ru groups thousands
  // by a no-break space, de-CH by ' or ’, and people type what the keyboard has.
  const unify = (value: string) => value.replace(/\s/g, ' ').replaceAll('’', "'")

  const parts = new Intl.NumberFormat(locale).formatToParts(1234567)
  const group = unify(parts.find((part) => part.type === 'group')?.value ?? '')

  const whole = `\\d+|[1-9]\\d{0,2}(?:[${group}]\\d{2,3})*[${group}]\\d{3}`
  const match = new RegExp(`^(${whole})(?:[.,](\\d{1,2}))?$`).exec(unify(text.trim()))
  if (!match) return NaN
  return Number(`${match[1].replaceAll(group, '')}.${match[2] ?? 0}`)
}
```

[Фабрика схемы](#фабрика-схемы) получает локаль вторым аргументом, в action она уже есть. `z.number()` не пропускает `NaN`, и посетитель видит ошибку с примером на своём языке:

```ts
// Example — src/features/contact/model/schema.ts with a `price` field
import type { Locale } from 'next-intl'

import { parseDecimal } from '@/shared/lib/parse-decimal'

export function buildContactSchema(t: ContactErrorsT, locale: Locale) {
  // "12.5" in en, "12,5" in ru: the visitor sees how to write it.
  const example = new Intl.NumberFormat(locale).format(12.5)

  return z.object({
    price: z
      .string()
      .transform((text) => parseDecimal(locale, text))
      .pipe(z.number({ error: t('priceInvalid', { example }) })),
    // email and message as before
  })
}
```

Текст ошибки добавь в `contact.errors` каждого словаря:

```json
"priceInvalid": "Введи число, например {example}"
```

В `values`, `fieldErrors` и форму поле добавляется так же, как `email`. Только `saveMessage` теперь получает число, и тип его аргумента — `z.output<ReturnType<typeof buildContactSchema>>` вместо `ContactValues`. Тесту `contact-schema.test.ts` тоже нужны локаль и цена, иначе сборка остановится на проверке типов.

| Ввели | ru, uk, fr | en | de |
|---|---|---|---|
| `12,50` или `12.50` | 12.5 | 12.5 | 12.5 |
| `1 200,5` | 1200.5 | ошибка | ошибка |
| `1,200` | ошибка | 1200 | ошибка |
| `1.200` | ошибка | ошибка | 1200 |

- **Подходят и запятая, и точка.** На цифровой клавиатуре iPhone знак только один, и зависит он от региона телефона, а не от страницы. С украинским регионом это запятая и на `/en`: ответь там на `12,50` ошибкой, и копейки ввести будет нечем.
- **Три цифры после знака — тысячи или ошибка.** `1.200` для немца 1200, для русского 1,2, поэтому на `/ru` функция такое число не принимает. Для веса или курса с тремя знаками она не подходит.
- **Минус и цифры кроме `0–9` — ошибка.** Для арабского и фарси до разбора замени `٠–٩` и `۰–۹` на `0–9`, а знак `٫` на точку.

Проверено в Chromium, Firefox и WebKit, с JavaScript и без него, клавиатура — только в симуляторе iOS 26.

## Письмо на языке получателя

После валидации action сохраняет обращение и отправляет подтверждение ([actions.ts](../src/features/contact/api/actions.ts)):

```ts
  try {
    // The action runs on the server, so secrets stay on the server. In a real
    // project add a rate limit or captcha: the address is not verified.
    await saveMessage(parsed.data)
  } catch (error) {
    console.error('[contact] message not saved', error)
    return { status: 'error', formError: t('unknown'), values }
  }

  try {
    const email = await buildConfirmationEmail(locale, new Date())
    await sendEmail({ to: parsed.data.email, ...email })
  } catch (error) {
    // The message is stored. An error here would make the visitor send it twice.
    console.error('[contact] confirmation not sent', error)
  }
  return { status: 'success' }
```

Обе ошибки попадают в лог сервера: посетителю причину не показывают, и без лога сбой формы никто не заметит. `saveMessage` и `sendEmail` — заглушки: в dev они печатают обращение и письмо в консоль, в production ничего не сохраняют и не отправляют. Замени обе: пока `saveMessage` пустая, посетитель видит «получено», а обращение пропадает. Письмо собирает [confirmation-email.ts](../src/features/contact/api/confirmation-email.ts):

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
```

- **Почему `createTranslator`.** `getTranslations({ locale })` работает только внутри Next.js. `createTranslator` и `loadMessages` запрос не нужен, поэтому тот же сборщик годится для cron, воркера очереди и unit-теста ([messages.test.ts](../tests/unit/messages.test.ts)).
- **Текст сообщения в подтверждение не вставляй.** Адрес не проверен, и форма стала бы рассылать чужой текст. К тому же `t.markup` значения не экранирует.
- **Форматы и часовой пояс, ссылки с префиксом, `lang` и `dir` письма** — в [03-translations.md](./03-translations.md#переводы-вне-nextjs).

## Состояние формы и сохранение ввода

```ts
type ContactValues = z.input<ReturnType<typeof buildContactSchema>>

export type ContactFormState =
  | { status: 'idle' }
  | { status: 'success' }
  | {
      status: 'error'
      fieldErrors?: Partial<Record<keyof ContactValues, string>>
      formError?: string
      // Echoed back so the form can keep what the user typed: React resets a
      // <form action> after EVERY submission, including failed ones.
      values: ContactValues
    }
```

- `fieldErrors` — ошибки zod по полям, `formError` — общая ошибка (упал side effect).
- `values` — введённые данные, возвращаются в любой ветке `error`. Тип `ContactValues` выводится из схемы через `z.input`, отдельно его описывать не нужно.

**Зачем `values`.** React 19 сбрасывает форму, переданную в `<form action>`, после **каждого** action. Сброс ставится в очередь безусловно и не зависит от результата. Запрос на opt-out ([react/react#29034](https://github.com/react/react/issues/29034)) пока открыт. Без `values` ошибка валидации стирала бы всё, что ввёл пользователь. e2e-тест «shows translated errors and keeps what the user typed» это ловит: если убрать `defaultValue`, поле `Email` после отправки оказывается пустым.

Форма восстанавливает значения через `defaultValue` ([ContactForm.tsx](../src/features/contact/ui/ContactForm.tsx)):

```tsx
// React resets the form after every action; defaultValue restores the
// submitted values on error, and an empty form after success.
const values = state.status === 'error' ? state.values : undefined
```

```tsx
<input
  id="email"
  name="email"
  type="email"
  dir="ltr"
  // …
  defaultValue={values?.email}
```

После успеха `values` равно `undefined`, и автоматический сброс сам очищает форму. Ручной `formRef.current?.reset()` не нужен. Тот же механизм работает без JS: сервер рендерит страницу с состоянием action, и `defaultValue` попадает прямо в HTML.

Пароли, токены и прочие секреты в `values` не возвращай. Ответ action уходит клиенту в RSC payload.

## Клиент: `useActionState` и toast

```tsx
export function ContactForm({ action }: Props) {
  const t = useTranslations('contactForm')
  const formRef = useRef<HTMLFormElement>(null)
  // The HTML from the server needs the bare Server Action, or the form would not
  // work without JavaScript. The browser calls it through send().
  const [state, formAction, pending] = useActionState(
    typeof window === 'undefined' ? action : send,
    INITIAL_STATE
  )

  async function send(previous: ContactFormState, formData: FormData): Promise<ContactFormState> {
    try {
      const next = await action(previous, formData)
      if (next.status === 'success') toast.success(t('successToast'))
      return next
    } catch (error) {
      unstable_rethrow(error) // redirect() and notFound() of an action
      console.error(error)
      return {
        status: 'error',
        formError: t('failed'),
        values: {
          email: String(formData.get('email') ?? ''),
          message: String(formData.get('message') ?? ''),
        },
      }
    }
  }
```

- `pending` блокирует кнопку и меняет её текст на «Отправляем…».
- Ошибки полей связаны с инпутами через `aria-invalid` и `aria-describedby` и объявляются как `role="alert"`.
- **`send` ловит ошибку самого запроса.** Он может не дойти до action: нет сети, вышел новый деплой, тело больше 1 МБ. Без `try/catch` ошибка заменила бы страницу на `error.tsx`, и текст посетителя пропал бы. `unstable_rethrow` пропускает дальше `redirect()` и `notFound()` из action. На сервере `useActionState` получает сам action: с обёрткой отправка без JS не работает.
- **Toast — в `send`, а не в action и не в `useEffect`.** Action выполняется на сервере и не может вызвать клиентский UI. А эффекты Next.js запускает снова каждый раз, когда посетитель возвращается на страницу: она не размонтируется, а прячется ([02-app-router.md](./02-app-router.md#prefetch-optimisticrouting-и-скрытые-страницы)). Рядом форма рендерит `<p role="status">` с тем же текстом: он есть и в серверном HTML, поэтому успех виден и без JS.
- **После ошибки фокус встаёт в первое неверное поле** (`useEffect` по `state`): заблокированная кнопка его теряет, а скринридер в поле прочитает текст ошибки.
- **На RTL-странице у полей своё направление.** У email стоит `dir="ltr"` и `rtl:text-right`, иначе `alex+news@` при вводе выглядит как `@alex+news`. Полям `tel` и `url` тоже нужен `dir="ltr"`. Сообщение берёт направление от своего текста (`unicode-bidi: plaintext`), а пока поле пустое — от страницы. `dir="auto"` не подходит: арабский плейсхолдер уходил бы к левому краю.
- **Пока action выполняется, переход по ссылке ждёт его ответа.** React объединяет незавершённые transitions. Долгую работу, например отправку письма, вынеси в очередь.
- **`useTranslations('contactForm')` работает, потому что page оборачивает форму в `<ClientMessages namespaces={['contactForm']}>`.** Корневой layout отдаёт клиенту только namespace `error` ([03-translations.md](./03-translations.md)). Если забыть обёртку, next-intl на клиенте пишет `MISSING_MESSAGE` в консоль, и e2e-фикстура валит тест.
- **Строки формы вынесены в отдельный namespace `contactForm`**: подписи, плейсхолдеры, кнопка, toast. Namespace `contact` (заголовок, вступление, `errors`) нужен только на сервере. Ошибки action возвращает уже переведёнными, поэтому `contact.errors` на клиент не уходит. e2e проверяет, что `/ru/contact` отдаёт клиенту `contactForm`, но не `contact`.

`<Toaster />` стоит в корневом layout [src/app/[locale]/layout.tsx](../src/app/[locale]/layout.tsx), один на всё приложение:

```tsx
<Toaster
  position={TEXT_DIRECTION[locale] === 'rtl' ? 'top-left' : 'top-right'}
  richColors
  containerAriaLabel={t('notifications')}
/>
```

Подпись landmark-региона уведомлений переводится на сервере (`getTranslations('common')`) и уходит пропом. Без неё на `/ru` и `/uk` регион назывался бы английским «Notifications». Переведённую строку передаём пропом, поэтому namespace `common` на клиент не попадает. Направление текста sonner берёт из `<html dir>` сам, а позиция у него физическая, поэтому для RTL её зеркалит layout.

**Смена языка при показанной ошибке.** next-intl предупреждает: сообщение из action может остаться на старом языке, если пользователь переключил локаль. По документации next-intl, с сегментом `[locale]` это решается автоматически: смена языка — это навигация на URL другой локали. Если локаль не в маршруте, сбрасывай состояние формы через `key={locale}`.

## Без JavaScript

Форма работает до гидрации и с выключенным JS. React рендерит её как обычную HTML-форму:

```html
<form ... action="" encType="multipart/form-data" method="POST">
```

Служебные скрытые поля `$ACTION_*` содержат id action и bound-аргументы. POST уходит на текущий URL (`/uk/contact`), сервер выполняет action и рендерит страницу заново с его состоянием. Ошибки приходят на языке страницы, введённые значения сохраняются через `defaultValue`. e2e-тесты с `javaScriptEnabled: false` проверяют текст ошибки на языке страницы, сохранение введённых значений и inline-сообщение об успехе.

`noValidate` на форме отключает встроенную проверку браузера: её подсказки показываются на языке браузера, а не страницы. С `noValidate` все ошибки приходят с сервера, на языке страницы, одинаково с JS и без.

Чего без JS нет:

- **toast** — он рендерится только на клиенте. Успех без JS подтверждает inline-сообщение `<p role="status">` из `state.status === 'success'`: оно попадает в серверный HTML. Это проверяет e2e-тест «success is confirmed inline (no toast without JS)»;
- **`pending`** — кнопка не блокируется, и повторную отправку ничто не останавливает;
- **локализованной 404 из action** — `notFound()` (и `forbidden()`) без JS показывает английскую корневую 404 ([09-error-pages.md](./09-error-pages.md#notfound-в-server-action)). Отказ возвращай через `formError`.

## Route Handlers

Root params там тоже недоступны, но поддержка запланирована. Поэтому локаль берётся из запроса, проверяется и передаётся явно. Рабочий пример — RSS-лента для каждой локали, [blog/rss.xml/route.ts](../src/app/[locale]/blog/rss.xml/route.ts):

```ts
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export async function GET(_request: Request, { params }: RouteContext<'/[locale]/blog/rss.xml'>) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) notFound()

  const t = await getTranslations({ locale, namespace: 'blog' })
  const tSite = await getTranslations({ locale, namespace: 'site' })
```

- **Без явной локали** `getTranslations('blog')` останавливает сборку, а в обработчике, который выполняется по запросу, даёт 500: «used `import('next/root-params').locale()` inside a Route Handler. Support for this API in Route Handlers is planned for a future version of Next.js».
- **`generateStaticParams` нужен свой.** Route Handler лежит вне `[locale]/layout.tsx`, и список локалей оттуда на него не действует. С ним ленты помечены `●` и отдаются из кеша, без него маршрут `ƒ` и собирается на каждый запрос.
- **Неизвестную локаль отсекает `hasLocale`**: `/xx/blog/rss.xml` отвечает 404.

Почему адрес ленты всегда с префиксом и как её находят читалки — в [07-metadata-seo.md](./07-metadata-seo.md#rss-лента-для-каждой-локали).

У обработчика в `app/api/` локали в пути нет, и proxy такие запросы не трогает. Её передаёт клиент: в query, теле запроса, через cookie `NEXT_LOCALE` или `Accept-Language`. Правило то же:

```ts
// Example: app/api/hello/route.ts
export async function GET(request: Request) {
  const locale = new URL(request.url).searchParams.get('locale')
  if (!hasLocale(routing.locales, locale)) {
    return Response.json({ error: 'Invalid locale' }, { status: 400 })
  }
  const t = await getTranslations({ locale, namespace: 'contact' })
  return Response.json({ title: t('title') })
}
```

Когда что выбирать:

| Сценарий | Что использовать |
|---|---|
| Форма или мутация из своего UI | Server Action |
| Внешний клиент: мобильное приложение, RSS-читалка, webhook, другой сервис | Route Handler |
| Смена языка пользователя после логина | Server Action + `cookies().set()` + `redirect({ href, locale })`, см. [13-locale-persistence.md](./13-locale-persistence.md) |

## Что добавить в реальном проекте

- **Side effects.** Замени в `actions.ts` обе заглушки: `saveMessage` — на запись в БД, CRM или письмо команде, `sendEmail` — на своего провайдера или постановку в очередь. Action выполняется на сервере, поэтому ключи и строки подключения в бандл не попадут.
- **Авторизацию — внутри каждого action.** Документация Next.js: «you should still treat Server Actions as reachable via direct POST requests and verify authentication and authorization inside each one».
- **Защиту от спама** (rate limit, капча вроде Turnstile или hCaptcha) — тоже в action, до валидации. Сообщения об отказе переводятся тем же `t`.
- **Сохранение языка пользователя** при логине или в профиле — [13-locale-persistence.md](./13-locale-persistence.md).

## Как перенести в свой проект

1. Сигнатура action: `(locale: string, prevState, formData)`. Первая строка — `hasLocale(routing.locales, locale) ? locale : routing.defaultLocale` (или ошибка, если для тебя так правильнее).
2. Внутри action — только `getTranslations({ locale, namespace })` и `getFormatter({ locale })`. Без явной локали action упадёт на `next/root-params`.
3. Привязка — в Server Component: `<Form action={action.bind(null, await getLocale())} />`. Клиентская форма принимает action пропом и сама `.bind` не вызывает.
4. Сообщения валидации — фабрикой схемы или error map. Числа в них — через `plural` с полным набором категорий каждой локали.
5. В ветке ошибки возвращай введённые значения и рендери их через `defaultValue`.
6. Оберни форму в `<ClientMessages namespaces={[...]}>` с namespace, который она читает на клиенте.
7. Добавь e2e: ошибки на языке страницы, сохранение ввода, успешная отправка, отправка без JS ([14-testing.md](./14-testing.md)).
