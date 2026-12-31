# Запоминание выбранной локали: cookie `NEXT_LOCALE`

Коротко:

- При префиксной маршрутизации язык задаёт URL. Cookie влияет только на URL без префикса: при `as-needed` это `/`, `/about`, `/blog` и т.д.
- Cookie в шаблоне сессионная, как по умолчанию в next-intl. Долгий `maxAge` включается явно (opt-in).
- Писать cookie в коде приложения не нужно: её ставят proxy (на document-запросах) и навигация next-intl (на клиенте).
- Исключение — смена языка на сервере, например после логина. Там нужны Server Action, `cookies().set()` и `redirect({ href, locale })`.
- Отдельный эндпоинт для смены языка не нужен.
- Если перед приложением стоит CDN, proxy должен выполняться до кеша.
- Автоматический редирект по языку браузера можно заменить предложением: рецепт [в конце](#предложить-язык-вместо-редиректа).

Ответы proxy ниже сняты с production-сборки шаблона (Next.js 16.5.3, next-intl 4.17.5).

## Где cookie влияет на язык, а где нет

Proxy выбирает локаль в таком порядке: префикс в URL → cookie → `Accept-Language` → `defaultLocale`. Cookie и `Accept-Language` участвуют, только пока `localeDetection: true`, и только при загрузке страницы. Запросы клиентского роутера (`Sec-Fetch-Dest: empty`) остаются на языке своего URL, причина — в [01-setup.md](./01-setup.md#7-srcproxyts).

| Запрос | Ответ |
|---|---|
| `/` + `Accept-Language: ru` | 307 → `/ru` |
| `/` + `Cookie: NEXT_LOCALE=uk` | 307 → `/uk` |
| `/about` + `Cookie: NEXT_LOCALE=ru` | 307 → `/ru/o-nas` |
| `/about` + `Cookie: NEXT_LOCALE=ru`, префетч или клик в роутере | 200, страница на английском |
| `/ru` + `Cookie: NEXT_LOCALE=uk` (document) | 200, страница на русском, `Set-Cookie: NEXT_LOCALE=ru` |
| `/en/about` + `Cookie: NEXT_LOCALE=ru` (document) | 307 → `/about`, `Set-Cookie: NEXT_LOCALE=en` |

**`Accept-Language` сопоставляется нестрого.** next-intl использует алгоритм «best fit» (`@formatjs/intl-localematcher`), который учитывает близость языков:

- Если в заголовке нет ни одного языка сайта, срабатывает близкий. С локалями `en`, `ru`, `uk` заголовок `be-BY,be;q=0.9` или `kk-KZ` даёт `/ru`, то же для киргизского, узбекского, армянского и азербайджанского. Польский, болгарский и грузинский получают английскую версию.
- Если язык сайта в списке есть, выигрывает он: `be-BY,be;q=0.9,en-US;q=0.8,en;q=0.7` даёт английскую.
- Заголовок с `*` или с некорректным тегом (`ru,*;q=0.5`, `ru-RU,en_US;q=0.8`) next-intl отбрасывает целиком: посетитель получает дефолтную локаль и cookie `en`. Если такие клиенты важны, убери лишние элементы в proxy до вызова middleware.

Не подходит такое распределение — выключи `localeDetection` или выбирай локаль сам до вызова middleware.

Отсюда главное: **язык меняется переходом на URL другой локали, а не записью cookie.** Страницы `/ru/*` пререндерены на русском, и на первом же document-запросе proxy вернёт cookie к значению из префикса. Схема «записать cookie и вызвать `router.refresh()`» на префиксных URL не работает. Она осмысленна только при `localePrefix: 'never'` ([08-pathnames.md](./08-pathnames.md)) и в [разделе без языка в URL](./02-app-router.md#раздел-на-языке-пользователя).

## Почему cookie сессионная

В [src/shared/i18n/routing.ts](../src/shared/i18n/routing.ts) `localeCookie` не задан, поэтому действуют дефолты next-intl: имя `NEXT_LOCALE`, `SameSite=Lax`, без `Max-Age`. Документация next-intl объясняет: «To be compliant out of the box, `next-intl` does not set the `max-age` value of the cookie, making it a session cookie that expires when a browser is closed».

Это важно потому, что proxy ставит cookie и тем, кто ничего не выбирал. В `syncCookie` два условия: cookie есть, но не совпадает с локалью запроса, или cookie нет, а локаль запроса не совпадает с лучшим совпадением по `Accept-Language`. Второе условие срабатывает и у тех, кто язык не выбирал. Проверено:

- открыл присланную ссылку `/ru/o-nas` из английского браузера → `Set-Cookie: NEXT_LOCALE=ru`;
- запрос вообще без `Accept-Language` (боты, curl) → `/` отдаёт `Set-Cookie: NEXT_LOCALE=en`.

Годовая cookie в таких случаях хранила бы предпочтение, которое пользователь не выражал. По ePrivacy/GDPR это, скорее всего, вопрос согласия (оценка, не юридическая консультация). Требования различаются по регионам, и next-intl прямо советует проверять их самостоятельно.

**Цена сессионной cookie при `as-needed`.** После перезапуска браузера выбор дефолтной локали забывается: `/about` с `Accept-Language: ru` снова уводит на `/ru/o-nas`. Выбор остальных локалей держится в самом URL (закладки, история), поэтому на них это почти не влияет.

**Как включить долгую cookie** (opt-in, комментарий об этом есть в `routing.ts`):

```ts
// Example
localeCookie: { maxAge: 60 * 60 * 24 * 365 },
```

С ней, вероятно, понадобится cookie-баннер или согласие. Документация next-intl отдельно советует увеличивать `maxAge` при `localePrefix: 'never'`: там cookie — единственное место, где хранится выбор. При `as-needed` пользы от неё меньше, а юридическая цена та же.

**`localeCookie: false`** ставь только вместе с `localeDetection: false`. Иначе при `as-needed` пользователь с «чужим» `Accept-Language` не сможет остаться на дефолтной локали ([08-pathnames.md](./08-pathnames.md#прочие-опции-кратко)).

## Кто и когда ставит cookie

**1. Proxy — только на document-запросах.** Prefetch, RSC-запросы при soft-навигации и ревалидация cookie не трогают. Тот же `/ru/o-nas` с `Sec-Fetch-Dest: empty` отвечает без `Set-Cookie`. Запрос вообще без `Sec-Fetch-Dest` (curl, боты, старые клиенты) proxy считает document-запросом (`if (secFetchDest != null && secFetchDest !== 'document') return`). Поэтому голый curl на `/` в замере выше получил `Set-Cookie`. Комментарий в [исходнике next-intl](https://github.com/amannn/next-intl/blob/main/packages/next-intl/src/middleware/syncCookie.ts) (в собранном пакете его нет):

> Only document requests indicate that the user is actually navigating to a page—in contrast to background requests of the client-side router like prefetches and cache revalidations. […] Locale switches via a soft navigation update the cookie on the client side.

Поменял в `routing.localeCookie` имя или атрибуты — proxy возьмёт их оттуда же.

**2. Клиентская навигация next-intl** пишет `document.cookie` с атрибутами из `routing.localeCookie`. Это делают:
- `useRouter().push/replace/prefetch` с опцией `locale`, отличной от текущей, — перед навигацией;
- `<Link locale>` с другой локалью — по клику.

`path` равен `basePath` или `/`. На клиенте `basePath` next-intl берёт из env, который задаёт `createNextIntlPlugin`, поэтому плагин в [next.config.ts](../next.config.ts) нужен и для этого. LangSwitcher работает через этот механизм, а e2e проверяет, что после переключения cookie равна `ru` ([tests/e2e/i18n.spec.ts](../tests/e2e/i18n.spec.ts)). Без JS и до гидрации ссылка в его меню — обычная загрузка страницы, и cookie ставит proxy.

**3. Не ставят cookie:**
- `next/link` и `useRouter` из `next/navigation`;
- `fetch`;
- серверный `redirect` из `@/shared/i18n/navigation`: в его серверной сборке кода для cookie нет.

Cookie остаётся со старым языком, и следующий заход на `/` уведёт на него. Поэтому внутренние переходы идут только через API из [06-navigation.md](./06-navigation.md).

**Cookie одна на все вкладки, и «Назад» её не возвращает.** Поэтому на странице без префикса она может называть другой язык: после «Назад» с русской страницы на `/blog`, после смены языка в соседней вкладке, после клика по ссылке, пока смена языка ещё грузится. Ссылки и формы на такой странице остаются английскими, а F5 ведёт на `/ru/…`. С `localePrefix: 'always'` язык задаёт сам URL.

## После логина: язык из профиля

Типичная задача: в профиле хранится `preferredLocale`, и после входа пользователь должен попасть на свой язык. Пример (в шаблоне такого action нет):

```ts
// Example
'use server'

import { hasLocale } from 'next-intl'
import { cookies } from 'next/headers'

import { internalHref, redirect } from '@/shared/i18n/navigation'
import { routing } from '@/shared/i18n/routing'

export async function signIn(formData: FormData) {
  const user = await authenticate(formData) // your auth
  const locale = hasLocale(routing.locales, user.preferredLocale)
    ? user.preferredLocale
    : routing.defaultLocale

  // Same name and attributes as next-intl's own cookie (defaults: NEXT_LOCALE,
  // SameSite=Lax, no Max-Age). Mirror any routing.localeCookie overrides here.
  const store = await cookies()
  store.set('NEXT_LOCALE', locale, { sameSite: 'lax' })

  // '/' is not in `pathnames`, so redirect() alone doesn't accept it (docs/08)
  redirect({ href: internalHref('/'), locale })
}
```

**Зачем cookie руками.** При включённом JS `redirect` из Server Action не порождает document-запрос. Next сам запрашивает целевую страницу на сервере RSC-запросом с заголовками браузера (`Sec-Fetch-Dest: empty`) и отдаёт её в ответе action. Proxy считает такой запрос фоновым и cookie не синхронизирует, а серверный `redirect` next-intl её не трогает. Без `store.set` пользователь со старой cookie `ru`, которому нужен `en`, увидит английскую страницу, а после перезагрузки — снова русскую. Проверено настоящим action (сниппет выше) в Chromium, Firefox и WebKit на production-сборке: старт с `/ru/...` с cookie `ru`, цель — `en`.

| Вариант action | JS включён | Без JS |
|---|---|---|
| как в примере, со `store.set` | `/`, страница английская, cookie `en` | то же |
| без `store.set` | `/`, страница английская, но cookie `ru`: после перезагрузки — `/ru` | `/ru` |
| без `store.set`, `forcePrefix: true` | страница английская, но в адресе остаётся `/en`, а cookie — `ru` | `/`, английская |

С JS целевую страницу запрашивает сам сервер, и proxy отвечает ему по URL: `/` — по-английски, cookie не меняется. Без JS ответ action — 303, браузер идёт по нему document-запросом: на `/` решает старая cookie, а на `/en` proxy сам её переписывает. Вариант со `store.set` работает в обоих режимах. С JS Next подставляет cookie, поставленные action, во внутренний запрос к целевой странице (в `next/dist/server/app-render/action-handler.js`: «responseCookies always take precedence»). Без JS браузер сохраняет `Set-Cookie` из 303 до перехода.

**Атрибуты должны совпадать с `routing.localeCookie`.**
- Если разойдутся `path` или `domain`, получатся две разные cookie с одним именем. `cookies().set()` по умолчанию ставит `Path=/` (документация Next: «The only option with a default value is `path`»). При `basePath` передай `path: basePath`, как делает next-intl.
- Если разойдутся `maxAge` или `secure`, cookie останется одна, но её срок жизни и флаги будут зависеть от того, кто записал её последним: action или proxy/клиент. Включил их в `routing.ts` — добавь и сюда. А лучше вынеси объект с атрибутами в константу рядом с `routing` и используй его в обоих местах.

Ещё три детали:
- **Локаль в action передаётся явно**, root params в Server Actions недоступны ([12-server-actions.md](./12-server-actions.md)). `preferredLocale` из БД всё равно валидируй через `hasLocale`.
- **`redirect` вызывай вне `try/catch`**: он бросает исключение.
- **Смена языка в настройках профиля** делается тем же приёмом: сохранить в БД, поставить cookie, сделать `redirect` на ту же страницу в новой локали.

### Вернуть на страницу, с которой увели

Auth-проверка в proxy отправила человека с `/ru/akkaunt?tab=1` на `/ru/login?returnTo=%2Faccount%3Ftab%3D1` ([рецепт](./01-setup.md#returnto-и-библиотека-входа)). Страница логина кладёт адрес в форму:

```tsx
// example: src/app/[locale]/login/page.tsx
import { signIn } from './actions'

// The form needs the query. Rendered without <Suspense>, it also works
// without JavaScript.
export const instant = false

export default async function LoginPage({ searchParams }: PageProps<'/[locale]/login'>) {
  const { returnTo } = await searchParams
  return (
    <form action={signIn}>
      <input type="hidden" name="returnTo" value={typeof returnTo === 'string' ? returnTo : ''} />
      {/* your fields and the submit button */}
    </form>
  )
}
```

В `signIn` меняется последняя строка:

```ts
redirect({ href: internalHref(safeReturnTo(formData.get('returnTo'))), locale })
```

Проверка обязательна. Ссылку `/login?returnTo=//evil.example` может прислать кто угодно: человек войдёт на твоём сайте и окажется на чужом.

```ts
// example: src/shared/lib/return-to.ts
const BASE = 'http://localhost'

/** The page to open after login; '/' if `value` leads to another site. */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/'
  // The parser of the browser: '\' is '/', a tab and a newline disappear, '..' is
  // resolved. That is why the result is checked, and not the string itself.
  const url = URL.parse(value, BASE)
  if (!url || url.origin !== BASE || url.pathname.startsWith('//')) return '/'
  return url.pathname + url.search
}
```

Проверки попроще пропускают чужой адрес:

| Проверка | Что проходит |
|---|---|
| `startsWith('/')` | `//evil.example` |
| ещё и `!startsWith('//')` | `/\evil.example` |
| регулярка `/^\/(?![\/\\])/` | `/\t/evil.example`, где `\t` — символ табуляции: браузер его выбрасывает |
| `new URL(value, BASE).origin === BASE` | `/x/..//evil.example`: его `pathname` — уже `//evil.example` |

**Проверяй на языке по умолчанию.** У `uk` впереди встаёт `/uk`, и даже с первой проверкой из таблицы переход остаётся на сайте. У `en` префикса нет, и дыра видна только там.

`safeReturnTo` проверена на этих адресах, `https://evil.example`, `javascript:`, `%2F%2Fevil.example`, `/%2F%2Fevil.example`, `/ru//evil.example` и ещё двух десятках похожих: Chromium, Firefox и WebKit, с JavaScript и без, все остались на сайте. А `/ru/akkaunt?tab=1` после входа с украинским профилем открывается как `/uk/обліковий-запис?tab=1`.

## Отдельный эндпоинт для языка не нужен

Route Handler вида `POST /api/locale`, который ставит cookie, при префиксной маршрутизации лишний:

- cookie уже ставят proxy и навигация next-intl, с одинаковыми атрибутами;
- язык он не меняет: `/ru` с `Cookie: NEXT_LOCALE=uk` отдаёт русскую страницу и переписывает cookie обратно на `ru`;
- проверку происхождения запроса пришлось бы писать самому. В Server Actions она встроена: «Next.js compares the host in the request's `Origin` header with `x-forwarded-host`, or `host` when `x-forwarded-host` is absent. A mismatch is rejected unless the origin host matches an entry in `allowedOrigins`».

Эндпоинт имеет смысл, только если локаль меняет клиент вне React-навигации и без префиксов в URL: нативное приложение или WebView при `localePrefix: 'never'`. Тогда нужно:
- валидировать локаль через `hasLocale`;
- проверять `Origin` против `x-forwarded-host ?? host` (или использовать токен) и решить, что делать с запросами без `Origin`;
- ставить атрибуты cookie ровно как в `routing.localeCookie`.

## CDN и кеширование

Ответ на URL без префикса зависит от заголовков, которых нет в ключе кеша. Вот что отдаёт production-сборка на `/` без cookie и `Accept-Language` (выборка заголовков):

```
HTTP/1.1 200 OK
set-cookie: NEXT_LOCALE=en; Path=/; SameSite=lax
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
Cache-Control: s-maxage=31536000
```

Тот же `/` с `Accept-Language: ru` отдаёт 307 → `/ru`, с `Cookie: NEXT_LOCALE=uk` — 307 → `/uk`. У редиректов proxy нет `Cache-Control`. В `Vary` нет ни `Cookie`, ни `Accept-Language`.

**Правильная схема — proxy до кеша.** Документация Next.js ([CDN Caching](https://nextjs.org/docs/app/guides/cdn-caching)): «`proxy.js` (previously Middleware) should run before the CDN cache so it remains the source of truth for auth, redirects, and rewrites. If your deployment places `proxy.js` behind the CDN, configure the cache layer to bypass caching for routes that depend on `proxy.js` decisions». Vercel работает именно так: Routing Middleware выполняется «before Vercel checks the CDN cache» ([документация Vercel](https://vercel.com/docs/routing-middleware)). У `next start` без внешнего CDN кеш Next тоже стоит после proxy.

**Что ломается, если CDN стоит перед приложением и кеширует по URL** (Cloudflare, CloudFront, nginx `proxy_cache` и т.п.):

- Закешированный 200 для `/` (`s-maxage` на год) раздаётся всем. Detection по cookie и `Accept-Language` на URL без префикса перестаёт работать: пользователь, выбравший `uk`, получает английскую главную.
- Если правило «cache everything» закеширует 307 от proxy, всех уведёт на одну локаль. По HTTP-спецификации (RFC 9110, §15.1) 307 без `Cache-Control` эвристически не кешируется, но агрессивные правила CDN это обходят.
- Ответы с `Set-Cookie` разные CDN обрабатывают по-разному: одни не кешируют, другие вырезают заголовок или кешируют вместе с ним. Проверь это в документации своего CDN.

**Варианты, если proxy за CDN:**

1. **Не кешировать в общем кеше URL без префикса** (при `as-needed` это все страницы дефолтной локали) или включить в ключ кеша значение `NEXT_LOCALE` и нормализованный язык из `Accept-Language`. Ответы proxy с 307 не кешировать.
2. **Сделать ответы однозначными по URL.** Вариант первый — `localePrefix: 'always'`: страницы всегда с префиксом, а без префикса идут только 307. Вариант второй — `localeDetection: false` вместе с `localeCookie: false`: URL без префикса всегда отдаёт дефолтную локаль. Плата — префикс у основного рынка или потеря автоопределения языка; второе смягчает [предложение языка](#предложить-язык-вместо-редиректа). Компромиссы описаны в [08-pathnames.md](./08-pathnames.md#localeprefix-as-needed-always-never).

Префиксные страницы тоже иногда несут `Set-Cookie`: `/ru/o-nas` из английского браузера отдаёт `Set-Cookie: NEXT_LOCALE=ru` вместе с `s-maxage`. Повторная раздача этой cookie согласована с URL, поэтому сама по себе безвредна, но правило для `Set-Cookie` на CDN всё равно должно быть осознанным.

## Предложить язык вместо редиректа

Google советует: «Avoid automatically redirecting users from one language version of a site to a different language version of a site» ([документация](https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites)). Шаблон редиректит только с URL без префикса, `/ru/…` и `/uk/…` открываются у всех. Но присланную английскую ссылку русский браузер по умолчанию так и не откроет.

| | Редирект (шаблон) | Предложение |
|---|---|---|
| Первый экран | сразу на языке браузера | может быть на чужом языке |
| Английская ссылка в русском браузере | открывается русская версия | открывается английская |
| Ответ на URL без префикса | зависит от cookie и `Accept-Language` | один для всех, кешируется по URL |

Рецепт ниже собран на копии шаблона с Cache Components, страницы остались статическими. Импорты и часть классов в сниппетах опущены.

**1. Выключи определение и cookie** в `routing.ts`:

```ts
// example
localeDetection: false,
localeCookie: false,
```

**2. Вынеси переключение языка в хук**, чтобы им пользовались и `LangSwitcher`, и баннер. Хук запоминает, что язык уже выбран: после этого предлагать нечего.

```ts
// example: src/features/locale-switch/model/use-switch-locale.ts
'use client'

const CHOSEN_KEY = 'locale-chosen'

/** True after the visitor picked or declined a language in this tab. */
export const isLocaleChosen = () => sessionStorage.getItem(CHOSEN_KEY) !== null
export const markLocaleChosen = () => sessionStorage.setItem(CHOSEN_KEY, '1')

export function useSwitchLocale() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useParams()
  const [pending, startTransition] = useTransition()

  function switchLocale(locale: Locale) {
    markLocaleChosen()
    const query = window.location.search
    startTransition(() => {
      router.replace(
        // @ts-expect-error -- pathname and params come from the current route
        { pathname, params, query },
        { locale }
      )
    })
  }

  return { switchLocale, pending }
}
```

В `LangSwitcher` вызов `switchLocale(locale)` заменяет всё, что идёт в `onClick` после `takeFocus = locale`. `pathname` и `params` ему по-прежнему нужны для `href` ссылок.

**3. Баннер.** Язык браузера читается только на клиенте, поэтому сервер и гидрация рендерят пустоту, а HTML остаётся одинаковым для всех:

```tsx
// example: src/features/locale-switch/ui/LocaleSuggestion.tsx
'use client'

const subscribe = () => () => {}

/** First browser language the site has: ['ru-RU', 'en'] → 'ru'. */
function preferredLocale(locales: readonly Locale[]): Locale | undefined {
  if (isLocaleChosen()) return undefined
  return navigator.languages
    .map((tag) => new Intl.Locale(tag).language)
    .map((language) => locales.find((locale) => locale === language))
    .find((locale) => locale !== undefined)
}

export function LocaleSuggestion({ texts }: { texts: readonly LocaleSuggestionTexts[] }) {
  const current = useLocale()
  const { switchLocale, pending } = useSwitchLocale()
  const [dismissed, setDismissed] = useState(false)
  const preferred = useSyncExternalStore(
    subscribe,
    () => preferredLocale(texts.map(({ locale }) => locale)),
    () => undefined
  )

  const suggestion = texts.find(({ locale }) => locale === preferred)
  if (!suggestion || suggestion.locale === current || dismissed) return null

  return (
    // Fixed: appearing after hydration must not shift the page (CLS).
    <div role="region" aria-label={suggestion.text} lang={suggestion.locale} dir={suggestion.dir} className="fixed inset-x-0 bottom-0 z-10 …">
      <p>{suggestion.text}</p>
      <button type="button" disabled={pending} onClick={() => switchLocale(suggestion.locale)}>
        {suggestion.accept}
      </button>
      <button type="button" onClick={() => { markLocaleChosen(); setDismissed(true) }}>
        {suggestion.dismiss}
      </button>
    </div>
  )
}
```

`LocaleSuggestionTexts` — это `{ locale, dir, text, accept, dismiss }`. Для региональных локалей (`en-GB`) сравнение по одному языку доработай.

**4. Тексты на всех языках готовит layout**: предложение должен понять тот, кто не понимает страницу.

```tsx
// example: src/app/[locale]/layout.tsx
const suggestions = await Promise.all(
  routing.locales.map(async (other) => {
    const t = await getTranslations({ locale: other, namespace: 'localeSuggestion' })
    return { locale: other, dir: TEXT_DIRECTION[other], text: t('text'), accept: t('accept'), dismiss: t('dismiss') }
  })
)

<Suspense>
  <LocaleSuggestion texts={suggestions} />
</Suspense>
```

`<Suspense>` нужен по той же причине, что и вокруг `LangSwitcher`: хук читает URL ([06-navigation.md](./06-navigation.md#usepathname)).

Что получилось в Chromium, Firefox и WebKit с русским браузером: `/about` отвечает 200 без `Set-Cookie`, баннер появляется на русском, кнопка ведёт на `/ru/o-nas`. После ручного возврата на английский и перезагрузки баннера нет, после отказа — тоже.

Часть e2e-тестов шаблона завязана на автоопределение и cookie, их придётся поменять:
- `blog.spec.ts` — `an English link opens the Russian version, not a 404`;
- `forms-errors.spec.ts` — «global-error replaces a broken layout and `retry` restores the page»: ошибку в нём вызывает запись cookie;
- `i18n.spec.ts` — `keeps the localized pathname, multi-valued query and sets the cookie`;
- `routing.spec.ts` — «`/` redirects by Accept-Language», «ANY unprefixed URL follows the visitor's language, not only `/`», «the proxy sets a SESSION cookie, only on document requests», «/en/… stores the default locale: the only way to it without JS» и «a locale redirect keeps the query».

Чек-лист перед продакшном — в [15-production-checklist.md](./15-production-checklist.md), тесты — в [14-testing.md](./14-testing.md).
