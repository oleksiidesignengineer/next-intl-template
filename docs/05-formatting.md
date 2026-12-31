# Форматирование: даты, числа, списки, относительное время

Всё форматирование в шаблоне идёт через `Intl` с конфигом из [src/shared/i18n/request.ts](../src/shared/i18n/request.ts). На вывод влияют `formats` (именованные шаблоны) и `timeZone`. Глобального `now` нет: с Cache Components текущее время нельзя прочитать при пререндере ([ниже](#относительное-время-и-now)). Живой пример — `/demo/formats`: страница [src/app/[locale]/demo/formats/page.tsx](../src/app/[locale]/demo/formats/page.tsx) форматирует на сервере, а клиентский островок [LiveRelativeTime.tsx](../src/app/[locale]/demo/formats/_components/LiveRelativeTime.tsx) пересчитывает относительное время в браузере.

Главное правило: **форматируй на сервере**. На клиент уходит только то, что должно меняться без перезагрузки страницы.

Выводы и замеры в главе сняты на Next.js 16.5.3, next-intl 4.17.5 и Node 26.

## `getFormatter` и `useFormatter`

| API | Импорт | Где работает |
|---|---|---|
| `getFormatter()` | `next-intl/server` | async Server Components, `generateMetadata`, функции с `'use cache'` под `[locale]` |
| `getFormatter({ locale })` | `next-intl/server` | там, где нет root params: Server Actions, Route Handlers, OG-картинки ([12-server-actions.md](./12-server-actions.md)) |
| `useFormatter()` | `next-intl` | Client Components и не-async Server Components |
| `createFormatter({ locale, timeZone, formats })` | `next-intl` | вне Next.js: cron, воркер очереди, тест. Из `request.ts` ничего не берёт, всё передаёшь сам |

`getFormatter` и `useFormatter` читают один и тот же конфиг: `locale`, `timeZone`, `formats`. Client Components получают его от `NextIntlClientProvider`, который [layout](../src/app/[locale]/layout.tsx) рендерит через `<ClientMessages namespaces={['error']}>`. Провайдер рендерится из Server Component и сериализует клиенту `formats` и `timeZone` независимо от `messages`. Поэтому островку, который только форматирует (как `LiveRelativeTime`), обёртка `<ClientMessages>` не нужна: она отвечает лишь за переводы ([03-translations.md](./03-translations.md)).

Почему по умолчанию на сервере:

- **Нет JS.** Готовая строка приходит в HTML, клиенту ничего не нужно считать.
- **Одна ICU.** На сервере строку один раз считает ICU из Node. Клиентский компонент при гидрации форматирует ту же дату заново, уже движком браузера. Если данные CLDR или их обработка в движках различаются, текст разойдётся, и React выдаст hydration error.

Второе — не теория. Островок с `useFormatter` на production-сборке в Chromium 161, Firefox 162 и WebKit 27.2 (движок Safari); в каждой строке таблицы — React error #418 (hydration mismatch):

| Вызов | HTML с сервера | Где расходится |
|---|---|---|
| `dateTime(date, 'short')`, ru | 15 мар. 2026 г. | WebKit: «15 марта 2026 г.» |
| `dateTime(date, { day, month: 'short', hour, minute })`, en и ru | Mar 15, 8:30 PM; 15 мар., 20:30 | WebKit: «Mar 15 at 8:30 PM»; «15 марта, 20:30» |
| `dateTime(date, { hour: 'numeric', minute: '2-digit' })` до 10:00, ru и uk | 8:05 | Firefox: «08:05» |
| `dateTimeRange(…, 'short')`, en и ru | Mar 15 – 22, 2026 (U+2009 вокруг тире); 15—22 мар. 2026 г. | Chromium, Firefox и WebKit |
| `number(99.95, { style: 'currency', currency: 'UAH' })`, ru и uk | 99,95 ₴ | Chromium: «99,95 грн.» в ru, «99,95 грн» в uk |
| `displayName('uk', { type: 'language' })`, ru и uk | украинский; українська | WebKit: с заглавной буквы |
| `displayName('US', { type: 'region' })`, ru | Соединенные Штаты | WebKit: «Соединенные Штаты Америки» |
| `dateTime(date, { weekday: 'short' })`, ru | вс | WebKit: «Вс» |

Форматы `long` и `withTime`, `timeStyle: 'short'`, EUR, USD, проценты, компактные числа, списки и `relativeTime` совпали в трёх движках и трёх локалях. Но список держится на версиях ICU, а не на стандарте. Поэтому даты, цены и названия форматируй в Server Component и передавай островку готовой строкой. Так `LangSwitcher` получает названия языков ([06-navigation.md](./06-navigation.md)).

Из демо-страницы:

```tsx
  const format = await getFormatter()

  const rows = [
    [t('date'), format.dateTime(SAMPLE_DATE, 'short')],
    [t('dateLong'), format.dateTime(SAMPLE_DATE, 'long')],
    [t('dateWithTime'), format.dateTime(SAMPLE_DATE, 'withTime')],
    [t('dateRange'), format.dateTimeRange(SAMPLE_DATE, SAMPLE_RANGE_END, 'short')],
```

Методы форматтера соответствуют стандартным API:

| Метод | Под капотом |
|---|---|
| `format.dateTime(value, format?, overrides?)` | `Intl.DateTimeFormat#format` |
| `format.dateTimeRange(start, end, format?, overrides?)` | `Intl.DateTimeFormat#formatRange` |
| `format.number(value, format?, overrides?)` | `Intl.NumberFormat` |
| `format.relativeTime(date, nowOrOptions?)` | `Intl.RelativeTimeFormat` |
| `format.list(items, format?, overrides?)` | `Intl.ListFormat` |
| `format.displayName(code, format, overrides?)` | `Intl.DisplayNames` (второй аргумент обязателен) |

`format.list` принимает и React-элементы, например ссылки. Разделители и союз берутся из локали, у каждого элемента нужен `key`:

```tsx
// Example: "Аня, Борис и Вера" in ru, "Аня, Борис, and Вера" in en; every name is a link
<p>
  {format.list(
    authors.map((author) => (
      <Link key={author.slug} href={`/authors/${author.slug}`}>
        {author.name}
      </Link>
    ))
  )}
</p>
```

Аргумент `format` — либо имя глобального формата, либо объект опций. `overrides` дописывает опции поверх именованного формата:

```ts
// Example: a named format plus one overridden option
format.dateTime(date, 'short', { timeZone: 'America/New_York' })
```

## Глобальные `formats`

```ts
export const formats = {
  dateTime: {
    short: { day: 'numeric', month: 'short', year: 'numeric' },
    long: { day: 'numeric', month: 'long', year: 'numeric' },
    // The styles of the locale: "8:05 PM" in en, "08:05" in ru/uk. With hour:
    // 'numeric' Node writes "8:05" there and Firefox "08:05": a hydration error.
    withTime: { dateStyle: 'long', timeStyle: 'short' },
  },
  number: {
    currency: { style: 'currency', currency: 'EUR' },
    percent: { style: 'percent', maximumFractionDigits: 1 },
  },
} satisfies Formats
```

Объект лежит в [formats.ts](../src/shared/i18n/formats.ts), а [request.ts](../src/shared/i18n/request.ts) передаёт его в конфиг (`formats,` в `return` у `getRequestConfig`). Его тип подключён в [src/global.d.ts](../src/global.d.ts) строкой `Formats: typeof formats` ([01-setup.md](./01-setup.md#6-srcglobaldts)).

Что это даёт:

- **Одно место.** Формат валюты или даты меняется в одном файле и применяется в `format.*` и в сообщениях.
- **Проверка имён.** `format.number(x, 'currancy')` не компилируется (TS2769), в ошибке перечислены допустимые `"currency" | "percent"`. Без augment `Formats` имена типизированы как `string`, и опечатка всплывёт только в рантайме: `MISSING_FORMAT` в `onError`, а вместо результата получишь `String(value)`. Имена внутри сообщений (`{price, number, currency}`) типы не видят, их сверяет `npm run check:translations`.
- **Проверка опций.** `satisfies Formats` ловит опечатки внутри шаблонов: `stlye: 'currency'` даёт TS2561. При этом литеральные имена форматов сохраняются, так что `as const` не нужен. Если написать просто `as const`, опечатки в опциях проходят молча.

Файл отдельный, потому что `request.ts` работает только внутри Next.js: он импортирует `next/root-params`. В письмо, cron и воркер те же `formats` и `TIME_ZONE` передаются явно ([03-translations.md](./03-translations.md#переводы-вне-nextjs)).

Кроме `dateTime` и `number`, тип `Formats` допускает `list` и `displayName`. Их можно вызывать через `format.list(items, 'name')` и `format.displayName(code, 'name')`, но в ICU-сообщениях они недоступны.

### Имена `short`, `long`, `currency`, `percent` перекрывают стили ICU

В `format.*` имя просто ссылается на глобальный формат. В аргументах сообщений глобальный формат с именем встроенного ICU-стиля накладывается на этот стиль. Поэтому с форматами шаблона `{d, date, short}` в en даёт «Mar 15, 2026», а не «3/15/26». `dateTime`-форматы действуют и на `date`, и на `time`: `{d, time, short}` выводит дату вместе со временем. Таблица и правила наложения — в [04-icu-messages.md](./04-icu-messages.md#глобальные-форматы-перекрывают-встроенные-стили).

Отсюда раскладка шаблона: `short` и `long` содержат только дату, время вынесено в отдельный `withTime`. Сообщение `blog.publishedOn` (`"Published on {date, date, long}"`) поэтому выводит «Published on May 10, 2026» без времени. Будь в `long` часы, они попали бы в каждую дату публикации.

### Валюта

`currency: 'EUR'` задан один на все локали. Знак берётся из CLDR для пары «локаль + валюта», поэтому вывод разный:

| Локаль | `format.number(99.95, 'currency')` | с `currencyDisplay: 'narrowSymbol'` |
|---|---|---|
| en | €99.95 | €99.95 |
| ru | 99,95 € | 99,95 € |
| uk | 99,95 EUR | 99,95 € |

В украинских данных CLDR у евро нет символа для стиля `symbol`, поэтому «99,95 EUR» — правильный вывод, а не баг. Нужен везде знак — добавь `currencyDisplay: 'narrowSymbol'`. С гривной обратная картина: на сервере `{ currency: 'UAH' }` даёт «99,95 ₴» в uk и ru, но «UAH 99.95» в en. Chromium вместо «₴» пишет «грн», так что цену в гривнах форматируй только на сервере.

Валюта — бизнес-данные, а не свойство локали. Форматтер ничего не конвертирует, он только рисует сумму. Если цены хранятся в разных валютах, передавай валюту вместе с суммой при вызове:

```ts
// Example: the currency comes with the price, not from the locale
format.number(price.amount, 'currency', { currency: price.currency })
```

Проценты тоже различаются по CLDR: «87,2 %» в ru (с пробелом) и «87,2%» в uk.

## Реальный вывод `/demo/formats`

Значения сняты с production-сборки шаблона. `SAMPLE_DATE = 2026-03-15T18:30:00Z`, `SAMPLE_RANGE_END = 2026-03-22T18:30:00Z`, пояс `Europe/Kyiv`, поэтому в выводе 20:30. На Node 24 отличается только строка `dateTimeRange`.

| Вызов | en | ru | uk |
|---|---|---|---|
| `dateTime(SAMPLE_DATE, 'short')` | Mar 15, 2026 | 15 мар. 2026 г. | 15 бер. 2026 р. |
| `dateTime(SAMPLE_DATE, 'long')` | March 15, 2026 | 15 марта 2026 г. | 15 березня 2026 р. |
| `dateTime(SAMPLE_DATE, 'withTime')` | March 15, 2026 at 8:30 PM | 15 марта 2026 г. в 20:30 | 15 березня 2026 р. о 20:30 |
| `dateTimeRange(SAMPLE_DATE, SAMPLE_RANGE_END, 'short')` | Mar 15 – 22, 2026 | 15—22 мар. 2026 г. | 15–22 бер. 2026 р. |
| `relativeTime(SAMPLE_DATE, SAMPLE_RANGE_END)` | 1 week ago | 1 неделю назад | 1 тиждень тому |
| `number(1234567.89)` | 1,234,567.89 | 1 234 567,89 | 1 234 567,89 |
| `number(1234567.89, { notation: 'compact' })` | 1.2M | 1,2 млн | 1,2 млн |
| `number(99.95, 'currency')` | €99.95 | 99,95 € | 99,95 EUR |
| `number(0.872, 'percent')` | 87.2% | 87,2 % | 87,2% |
| `list(['Apple', 'Pear', 'Orange'], { type: 'conjunction' })` | Apple, Pear, and Orange | Apple, Pear и Orange | Apple, Pear і Orange |

На что обратить внимание:

- **`timeStyle: 'short'`** в `withTime` берёт запись времени из CLDR: «8:30 PM» в en, «20:30» и «08:05» в ru и uk. С `hour: 'numeric'` утреннее время в ru и uk теряет ноль («8:05»), а Firefox его оставляет, и островок с таким форматом ломает гидрацию. `dateStyle` и `timeStyle` нельзя смешивать с полями вроде `hour` или `month`, в том числе через `overrides`: `Intl` бросит `TypeError`. `timeZone` дописывать можно.
- **Пробелы.** Часть пробелов в выводе — не U+0020. Разделитель тысяч в ru и uk, пробел перед «€»/«EUR» и перед «%» в ru — U+00A0 (неразрывный). В `dateTimeRange` Node ставит U+2009 вокруг тире в en. Node 24 вдобавок ставит U+202F перед «г.»/«р.» и перед AM/PM, а Node 26 — обычный пробел. Playwright в `getByText`/`toHaveText` нормализует пробелы, поэтому e2e ищет `'99,95 EUR'` с обычным пробелом и проходит. А вот `===` в unit-тесте или сравнение снапшотов на этом упадёт.
- **Версия ICU.** Вывод зависит от ICU рантайма. Node 26 (ICU 79) разделяет ru-диапазон длинным тире, «15—22 мар.», Node 24 (ICU 78) — коротким, «15–22 мар.». Держи одну мажорную версию Node локально, в CI и в проде. После обновления тесты с точными строками могут покраснеть.

## `dateTimeRange`

`formatRange` склеивает общие части интервала: «Mar 15 – 22, 2026» вместо «Mar 15, 2026 – Mar 22, 2026». Для бронирований и событий в пределах дня это особенно заметно:

```ts
// Example: same-day event, start 2026-03-20T07:00:00Z, end 2026-03-20T15:00:00Z, Europe/Kyiv
format.dateTimeRange(start, end, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
// en: "Mar 20, 9:00 AM – 5:00 PM"
// ru: "20 мар., 09:00—17:00" on Node 26, "20 мар., 09:00–17:00" on Node 24
```

В en диапазон выводит «9:00», а не «09:00», несмотря на `hour: '2-digit'`, хотя `format.dateTime` с теми же опциями даёт «Mar 20, 09:00 AM». Между движками диапазоны расходятся. В en Node ставит вокруг тире тонкие пробелы, браузеры — обычные. В ru Chromium и Firefox пишут «20 мар., 09:00–17:00», а WebKit — «20 марта, 09:00—17:00». Точные строки диапазонов в тестах не фиксируй и не форматируй диапазон в клиентском островке.

`dateTimeRange` принимает те же именованные `dateTime`-форматы и `overrides`, что и `dateTime`.

## Сортировка и поиск

`Array.prototype.sort()` без компаратора сравнивает коды символов, а не буквы алфавита. Для ru и uk это видно сразу:

| | `.sort()` | `Intl.Collator` |
|---|---|---|
| ru | Ель, ель, жук, яблоко, ёлка | ёлка, ель, Ель, жук, яблоко |
| uk | гора, дім, яма, ящик, єнот, івент, їжак, ґанок | гора, ґанок, дім, єнот, івент, їжак, яма, ящик |

В next-intl API для этого нет, бери `Intl.Collator` с локалью страницы:

```ts
// Example: sort by the alphabet of the language, "файл 2" before "файл 10"
const collator = new Intl.Collator(await getLocale(), { numeric: true })
const sorted = items.toSorted((a, b) => collator.compare(a.name, b.name))
```

Для поля поиска или фильтра нужен Collator, который не различает регистр и диакритику: `ёлка` находится по `елка`. Подстроку он не ищет, поэтому окно двигаешь сам:

```ts
// Example: substring search for a filter box: ignores case and accents of the language
export function createSearch(locale: string) {
  const collator = new Intl.Collator(locale, { usage: 'search', sensitivity: 'base' })
  return (text: string, query: string) => {
    const [haystack, needle] = [text.normalize('NFC'), query.normalize('NFC')]
    for (let i = 0; i + needle.length <= haystack.length; i++) {
      if (collator.compare(haystack.slice(i, i + needle.length), needle) === 0) return true
    }
    return false
  }
}
```

- **`sensitivity: 'base'` — только для поиска.** В uk он считает равными `ї` и `і`, `г` и `ґ`, а это разные буквы. Для проверки уникальности и дедупликации не годится. При этом `й` и `и` в ru, `Ä` и `A` в de он различает.
- **Регистр тоже зависит от языка.** `'IĞDIR'.toLowerCase()` даёт `iğdir`, а `toLocaleLowerCase('tr')` — `ığdır`.
- **База данных сортирует по своей collation.** Если список приходит постранично, порядок задавай в запросе.
- **Языки без пробелов.** `split(' ')` видит в «東京都に住んでいます» один кусок, `new Intl.Segmenter('ja', { granularity: 'word' })` — семь.

## Относительное время и `now`

`format.relativeTime(date, now)` всегда считает разницу от опорной точки `now`. Единица выбирается автоматически: до минуты — секунды, до часа — минуты, дальше часы, дни, недели, месяцы, годы. Значение округляется. Зафиксировать единицу можно так:

```ts
// Example: always "N days ago"; publishedAt is an ISO string
format.relativeTime(new Date(post.publishedAt), { now, unit: 'day' })
```

`relativeTime` принимает `Date | number`. Строку ISO сначала оберни в `new Date(...)`, иначе получишь ошибку типов.

### На сервере: опорная дата обязательна

Страницы шаблона пререндерятся, а с Cache Components прочитать при пререндере текущее время нельзя. Сборка останавливается с ошибкой «Next.js encountered the unstable value `new Date()` while prerendering». Так падают `format.relativeTime(date)` без второго аргумента, `await getNow()` и `now: new Date()` в `request.ts` — последнее роняет сразу все страницы. Рабочих вариантов четыре:

| Что нужно | Как | Результат |
|---|---|---|
| Дата публикации, события | абсолютная дата: `format.dateTime`, `{date, date, long}` | не устаревает, полностью статично |
| Разница между двумя известными датами | второй аргумент | статично |
| «2 дня назад» без JS | функция с `'use cache'` и `cacheLife` | статично, пересчитывается по расписанию |
| Точное время на момент запроса | `await io()` под `<Suspense>` | страница `◐`, кусок стримится на каждый запрос |

Демо передаёт опорную дату явно:

```tsx
    [t('relative'), format.relativeTime(SAMPLE_DATE, SAMPLE_RANGE_END)],
```

Внутри `'use cache'` текущее время читать можно: оно кешируется вместе с результатом.

```tsx
// Example: "2 days ago" on a static page, recalculated every hour
import { cacheLife } from 'next/cache'
import { getFormatter } from 'next-intl/server'

async function PublishedAgo({ date }: { date: Date }) {
  'use cache'
  cacheLife('hours')
  const format = await getFormatter()
  return <time dateTime={date.toISOString()}>{format.relativeTime(date)}</time>
}
```

Страница остаётся статической (`○`), а в ответе стоит `Cache-Control: s-maxage=3600, stale-while-revalidate=82800`. Локаль внутри `'use cache'` верная, она входит в ключ кеша. Для дней, недель и месяцев это лучший вариант: текст есть в HTML и не требует JS.

Если время нужно на каждый запрос, поставь перед чтением `await io()` из `next/cache`:

```tsx
// Example: rendered per request; the parent wraps it in <Suspense fallback={…}>
import { io } from 'next/cache'
import { getFormatter } from 'next-intl/server'

async function Ago({ date }: { date: Date }) {
  await io()
  const format = await getFormatter()
  return <p>{format.relativeTime(date)}</p>
}
```

### Живое время: `useNow` в клиентском островке

| Вызов | Что возвращает |
|---|---|
| `useNow()` | время первого рендера, между рендерами не меняется |
| `useNow({ updateInterval: 1000 })` | сначала то же, затем каждые `updateInterval` мс — текущее время. Только в Client Components: в Server Component опция игнорируется, а next-intl пишет об этом в `console.error` |

Если провайдеру или `request.ts` задан `now`, отсчёт начинается с него. Это удобно в тестах компонентов: `<NextIntlClientProvider now={new Date('2026-03-22T18:30:00Z')}>`.

Островок из демо:

```tsx
export function LiveRelativeTime({ date }: { date: Date }) {
  use(browser())
  const format = useFormatter()
  const now = useNow({ updateInterval: 1000 })

  return <time dateTime={date.toISOString()}>{format.relativeTime(date, now)}</time>
}
```

`use(browser())` (`use` из `react`, `browser` из `react-dom`) приостанавливает рендер на сервере. В HTML остаётся `fallback` ближайшего `<Suspense>`, а текст рисует уже браузер по своим часам. Расхождения гидрации нет, и первое значение сразу актуальное, даже если страницу собрали месяц назад. `<Suspense>` обязателен, без него сборка падает: «client rendering was requested outside a Suspense boundary».

В `fallback` — абсолютная дата: она не устаревает, и её увидят поисковик и посетитель без JS.

```tsx
// The static HTML has "March 15, 2026", the browser turns it into "10 months ago"
<Suspense fallback={format.dateTime(SAMPLE_DATE, 'long')}>
  <LiveRelativeTime date={SAMPLE_DATE} />
</Suspense>
```

> **Грабли: одного `<Suspense>` мало.** На полностью статической странице островок без `use(browser())` тоже работает: при пререндере Next.js его пропускает. Но достаточно одного куска с `cookies()` или `io()` где угодно на странице, даже в соседнем `<Suspense>`, и островок рендерит ещё и сервер. В HTML придёт «5 секунд назад», а браузер при гидрации насчитает уже больше — React error #418 во всех трёх движках. С `use(browser())` островок одинаково работает на любой странице.

**Если в твоём проекте Cache Components выключены,** `new Date()` при пререндере ошибки не даёт, но на статической странице это время **сборки**. `relativeTime(date)` в Server Component застынет на нём до следующего деплоя. Островка из демо это не касается: его рисует только браузер.

## Часовой пояс

```ts
export const TIME_ZONE = 'Europe/Kyiv'
```

Константа лежит в [formats.ts](../src/shared/i18n/formats.ts): страницы получают её через `request.ts`, письма — напрямую.

Пояс применяется к `format.dateTime`/`dateTimeRange` и ко всем аргументам `{x, date, …}`/`{x, time, …}` в сообщениях, включая скелетоны. Например, `2026-03-15T23:30:00Z` в `{d, date, long}` (ru) при `Europe/Kyiv` даёт «16 марта 2026 г.», а при UTC — «15 марта 2026 г.».

**Почему задан явно.** Без него next-intl на сервере берёт `Intl.DateTimeFormat().resolvedOptions().timeZone` процесса: на статической странице это пояс машины сборки (в CI это часто UTC), при рендере на запрос — пояс сервера. Клиент получает тот же пояс от провайдера, так что hydration mismatch не будет. Проблема в другом: вывод зависит от окружения. `SAMPLE_DATE` в формате `withTime` при `Europe/Kyiv` даёт «March 15, 2026 at 8:30 PM», а при UTC — «6:30 PM». Локальная сборка и сборка в CI выдадут разный HTML.

Провайдеру, который рендерится **не** из Server Component (тест компонента, Storybook), передай `timeZone` сам. Иначе next-intl предупредит через `onError` с кодом `ENVIRONMENT_FALLBACK`.

Фиксированный пояс — продуктовое решение: все посетители, включая en, видят время по Киеву. Варианты:

- **Пояс места события.** Для расписаний и мероприятий обычно правильно показывать время там, где событие проходит, и подписывать пояс: `{ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }` даёт «Mar 15, 8:30 PM GMT+2».
- **Пояс по локали** (`timeZone: locale === 'uk' ? 'Europe/Kyiv' : 'UTC'` в `request.ts`). Страницы остаются статическими, потому что локаль известна при пререндере. Но язык ≠ пояс: русскоязычные пользователи живут в десятке поясов.
- **Пояс пользователя на сервере.** Клиент пишет пояс в cookie (`` document.cookie = `tz=${Intl.DateTimeFormat().resolvedOptions().timeZone}; path=/; SameSite=Lax` ``), а сервер читает её в маленьком компоненте под `<Suspense>`:

  ```tsx
  // Example — NOT in the template: per-user time zone from a cookie.
  import { cookies } from 'next/headers'
  import { getFormatter } from 'next-intl/server'

  function isTimeZone(value: string | undefined): value is string {
    if (!value) return false
    try {
      new Intl.DateTimeFormat('en', { timeZone: value })
      return true
    } catch {
      return false
    }
  }

  // The parent wraps it in <Suspense fallback={…}>: the rest of the page stays static.
  export async function UserTime({ date }: { date: Date }) {
    const format = await getFormatter()
    const tz = (await cookies()).get('tz')?.value
    return (
      <time dateTime={date.toISOString()}>
        {format.dateTime(date, 'withTime', isTimeZone(tz) ? { timeZone: tz } : undefined)}
      </time>
    )
  }
  ```

  Проверено: с `tz=America/New_York` приходит «2:30 PM», без cookie и с битым значением — «8:30 PM» по глобальному поясу. Значение валидируй: неизвестный пояс в `Intl` бросает `RangeError`. Цена — страница становится `◐`: оболочка статическая, время стримится на каждый запрос, а ответ уходит с `Cache-Control: private, no-cache, no-store`, то есть CDN его не кеширует.

  Не читай cookie в `getRequestConfig` для страниц под `[locale]`, хотя документация next-intl это и предлагает. Конфиг нужен каждой из них вне `<Suspense>`, и сборка падает: «Next.js encountered uncached or runtime data during prerendering». Без Cache Components сборка пройдёт, но все эти страницы станут динамическими (`ƒ`). Исключение — раздел без языка в URL: там читать cookie можно, если для страниц под `[locale]` конфиг её не трогает ([рецепт](./02-app-router.md#раздел-на-языке-пользователя)).
- **Пояс пользователя на клиенте.** Страница остаётся статической и кешируемой. Время форматирует островок после гидрации:

  ```tsx
  'use client'
  // Example — NOT in the template: visitor's time zone on a static page.
  import { useFormatter } from 'next-intl'
  import { useSyncExternalStore } from 'react'

  const subscribe = () => () => {}
  const getBrowserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
  const getServerTimeZone = () => undefined

  export function LocalTime({ date }: { date: Date }) {
    const format = useFormatter()
    // Server render and hydration use the global zone, then React re-renders
    // with the browser's zone — no hydration mismatch.
    const timeZone = useSyncExternalStore(subscribe, getBrowserTimeZone, getServerTimeZone)
    return <time dateTime={date.toISOString()}>{format.dateTime(date, 'withTime', { timeZone })}</time>
  }
  ```

  `timeZone: undefined` в `overrides` означает «взять глобальный». `<Suspense>` здесь не нужен: текущее время островок не читает. Проверено в Chromium, Firefox и WebKit в поясе `America/New_York`, ошибок гидрации нет. Два ограничения. Один кадр время показано по `Europe/Kyiv`. И `useSyncExternalStore` спасает от разницы поясов, но не от разницы ICU: бери формат, который совпадает во всех браузерах, как `withTime`, а `short` в ru сломает гидрацию в Safari ([таблица выше](#getformatter-и-useformatter)).

Прочитать текущий пояс можно через `useTimeZone()` / `await getTimeZone()`.

### Дата без времени

День рождения или значение `<input type="date">` — это `'2026-05-10'`, без часов. `new Date('2026-05-10')` превращает его в полночь по UTC, а к западу от Гринвича в этот момент ещё вчера. С `TIME_ZONE = 'America/New_York'` сообщение с `{date, date, long}` покажет 9 мая. С `Europe/Kyiv` дата верная, и ошибку заметят, только когда пояс сменится.

Такую дату форматируй в UTC. Заведи для неё именованный формат:

```ts
// Example — dateTime in src/shared/i18n/formats.ts
calendarDate: { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' },
```

`format.dateTime(new Date('2026-05-10'), 'calendarDate')` и `{date, date, calendarDate}` в сообщении дают 10 мая в любом поясе.

- **«Сегодня» считай в поясе сайта:** `new Intl.DateTimeFormat('sv-SE', { timeZone: TIME_ZONE }).format(new Date())` возвращает `2026-05-10`, потому что в Швеции дату так и пишут. `new Date().toISOString().slice(0, 10)` в Киеве после полуночи ещё отдаёт вчерашний день, а популярная для этого `en-CA` в Node 20.0 печатает `5/10/2026`. Где на сервере можно читать текущее время — [выше](#на-сервере-опорная-дата-обязательна).
- **Календарь вроде DayPicker отдаёт полночь по часам посетителя**, и `toISOString()` в Киеве снова даёт вчерашний день. На сервер отправляй `new Intl.DateTimeFormat('sv-SE').format(day)`.
- **`<input type="date">` отправляет `2026-05-10` на любом языке, а показывает дату в формате браузера:** с английским браузером на `/ru` стоит `05/10/2026`. Если это мешает, возьми [календарь с локалью](./10-faq.md#календарь-из-библиотеки-на-русской-странице--по-английски).
- **В тайском и фарси свой календарь:** 2026 год печатается как 2569 и ۱۴۰۵. Привычный год вернёт `calendar: 'gregory'` в формате, цифры фарси при этом останутся.

## Перенос в свой проект

1. Объяви `formats` в `formats.ts` с `satisfies Formats`, передай их в `request.ts` и подключи `Formats: typeof formats` в `AppConfig` ([01-setup.md](./01-setup.md)).
2. Имена выбирай осознанно. `short`/`long`/`currency`/`percent` перекрывают ICU-стили в сообщениях, а `dateTime`-форматы действуют и на `{x, time, …}`. Время держи в отдельном формате.
3. Задай `timeZone` явно, иначе HTML будет зависеть от машины сборки.
4. Не задавай `now` в `request.ts`. На сервере считай относительное время от явной даты или внутри `'use cache'`, на клиенте — через `useNow` под `<Suspense>`, с `use(browser())` в первой строке островка.
5. Форматируй на сервере (`getFormatter`). `useFormatter` — для островков, которым действительно нужен клиент, и с форматами, которые совпадают во всех браузерах.
6. Списки сортируй через `Intl.Collator` с локалью страницы.
7. В тестах сравнивай строки с нормализацией пробелов. После обновления Node перепроверь ожидаемые строки. Как устроены e2e-проверки, описано в [14-testing.md](./14-testing.md).
