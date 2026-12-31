<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# next-intl specifics in this template

Шаблон — эталон локализации для Next.js 16.5 + next-intl 4.17, на дефолтах `create-next-app` (Cache Components, Partial Prefetching, ESLint 10, Tailwind через Turbopack). Ключевое поведение закреплено тестами (`tests/unit`, `tests/e2e`). Обоснования и замеры — в `docs/`.

## Файловые конвенции
- `src/proxy.ts` (не `middleware.ts` — Next.js 16 переименовал), импорт остаётся `next-intl/middleware`. Matcher пропускает сегмент `api` (но не `/apiary`), всё, что начинается с `/_next` и `/_vercel`, сегмент `opengraph-image` на любой глубине и любой путь с точкой (не только `/favicon.ico`, но и `/blog/v1.2`); исключённые пути идут мимо ВСЕЙ логики proxy (учитывай при композиции с auth/CSP). Закреплено в `tests/unit/proxy-matcher.test.ts`. Middleware две: загрузка страницы следует за языком посетителя, запросы клиентского роутера (`Sec-Fetch-Dest: empty`) остаются на языке URL. С одной роутер бесконечно повторял префетчи, если cookie сменилась в соседней вкладке. Для `localePrefix: 'never'` верни `export default createMiddleware(routing)`.
- **Нет `src/app/layout.tsx`.** Корневой layout — `src/app/[locale]/layout.tsx`: только так `[locale]` становится root param и работает `next/root-params`. Не добавляй pass-through layout обратно.
- `src/shared/i18n/` — ядро: `routing.ts`, `request.ts`, `load-messages.ts` (словари с fallback на `en` по каждому ключу) и `formats.ts` (именованные форматы, `TIME_ZONE`) — оба работают и вне Next.js, `navigation.ts` (+ `localizePath`, `internalHref`), `ClientMessages.tsx`, `messages/{en,ru,uk}.json`. `en.json` — source of truth; `en.d.json.ts` рядом генерируется (`createMessagesDeclaration`) и в git не хранится.
- `src/shared/seo/` — `buildPageMetadata`, alternates/hreflang, пути OG-картинки (`ogImagePath`) и RSS (`blogFeedPath`), `OG_LOCALE`. `src/shared/config/site.ts` — `SITE_URL` (env).
- FSD-слайсы `src/{entities,features,widgets}/<slice>/` (сегменты `ui/`, `api/`, `model/` по необходимости + барель `index.ts`). Импорт из чужого слайса — только через барель (ESLint `no-restricted-imports`). Клиентские островки одной страницы — в `src/app/[locale]/<route>/_components/`.

## Cache Components (`docs/02-app-router.md`)
- Экспорты `dynamicParams`, `dynamic`, `revalidate`, `runtime` не поддерживаются. Данные кешируй через `'use cache'`.
- `new Date()` при пререндере роняет сборку, поэтому в `request.ts` нет `now`. На сервере передавай в `relativeTime` опорную дату, живое время — `useNow()` в клиентском островке под `<Suspense>`, первой строкой `use(browser())` (образец — `demo/formats/_components/LiveRelativeTime.tsx`).
- Next.js прячет страницу, с которой ушли, а при возвращении запускает её эффекты снова. Разовые действия (toast) не ставь в `useEffect`: в `ContactForm` toast показывает `send`.
- `cookies()` и `headers()` держи под `<Suspense>`: иначе страница без `instant = false` не соберётся. Клиентские хуки, читающие URL (`usePathname`, `useParams`, `useSelectedLayoutSegment(s)`), — тоже: иначе не соберётся маршрут без `generateStaticParams`.
- `unstable_cache` с переводами не используй: локали в его ключе нет, и все языки получат первый закешированный. `'use cache'` локаль учитывает.
- Страница с параметром (`blog/[slug]`): `ensureStatic = 'navigation'` даёт честный 404 на неизвестный slug (без него первый ответ — 200). `instant = false` вместо `<Suspense>` вокруг статьи: длинный текст React уносит в скрытый `<div>`, без JS его не видно. Ссылкам на такие страницы ставь `prefetch`.
- `experimental.optimisticRouting: false` не убирай: у `en` нет префикса, и роутер принимает `/about` за `[locale]`.

## 404
- `[locale]/not-found.tsx` (Server Component, локализованный) показывают `[locale]/[...rest]/page.tsx` (`/ru/foo`, а также `/xx/about` — proxy считает `xx` путём) и страницы, вызвавшие `notFound()`. Заголовок вкладки берётся из `generateMetadata` той страницы, которая вызвала `notFound()`.
- `src/app/not-found.tsx` (английский, свои `<html lang="en">`/`<body>`) — для путей мимо proxy, где локали нет: `/api/foo`, `/unknown.txt`. Ссылка на главную — обычный `<a>`: клиентский переход оставил бы сайт без `<html lang>`.
- С сервера 404 приходит пустой оболочкой `<html id="__next_error__">`, страницу рисует браузер (для `[...rest]` содержимое приходит вторым запросом). Статус и `noindex` видны в `curl`, содержимое проверяй в браузере (`docs/09-error-pages.md`).

## Локаль на сервере — `next/root-params`
- `request.ts` читает локаль через `rootParams.locale()` и вызывает `notFound()` для неизвестной. **`setRequestLocale` не нужен** (deprecated с next-intl 4.13.5). `generateStaticParams` в `[locale]/layout.tsx` обязателен: без него сборка падает.
- В `getRequestConfig` бери аргумент `locale` (override от вызывающего), а не `requestLocale` (deprecated с 4.13.6; в проекте без Cache Components одна его деструктуризация делает все страницы динамическими).
- Server Components, включая `generateMetadata`: `getLocale()`, `getTranslations('ns')` — без явного `locale`.
- Где root params недоступны — передавай локаль явно: `getTranslations({ locale, namespace })`. Это Server Actions, Route Handlers (образец — `blog/rss.xml/route.ts`), metadata-роуты картинок (`opengraph-image`, `generateImageMetadata`) и `generateStaticParams` самого `[locale]/layout.tsx`. Route Handler под `[locale]` объявляет свой `generateStaticParams`, иначе рендерится на каждый запрос.
- Письма, cron, очереди: `createTranslator({ locale, messages: await loadMessages(locale), namespace, formats, timeZone: TIME_ZONE })` — из `request.ts` он ничего не берёт. Образец `src/features/contact/api/confirmation-email.ts`.
- Server Action: привязывай локаль в Server Component — `<ContactForm action={submitContact.bind(null, locale)} />`, в action проверяй `hasLocale`: bound-аргументы приходят от клиента. `.bind` в том же Client Component, где вызван `useActionState`, вешает сервер одной отправкой формы без JS (`docs/12-server-actions.md`). В браузере форма вызывает action через `send` с `try/catch`: иначе обрыв сети или новый деплой заменяет страницу на `error.tsx`, и введённый текст пропадает.

## Типы
- Layout: `LayoutProps<'/[locale]'>`; страницам params обычно не нужны, а если нужны — `PageProps<'/[locale]/blog/[slug]'>`; Route Handler — `RouteContext<'/[locale]/…'>` (глобальные хелперы из `next typegen`).
- Тип локали: `import type { Locale } from 'next-intl'` (выведен из `routing.locales` в `src/global.d.ts`).
- `npm run typecheck` начинает с `next typegen`: route types, `next/root-params` и `en.d.json.ts` — сгенерированные файлы.
- ICU-аргументы строго типизированы: `{count, plural, …}` требует number, `{name}` — обязательный аргумент.

## Переводы и клиент
- Server Component: `getTranslations('ns')` (async) или `useTranslations('ns')` (не-async) — сообщения остаются на сервере.
- Client Component: `useTranslations('ns')`, но namespace должен быть передан провайдером. Layout отдаёт клиенту только `error` (для `error.tsx`). Островок страницы оборачивай в `<ClientMessages namespaces={['ns']}>`. У клиентского компонента свой namespace (`contactForm`), серверные строки страницы (`contact`: title, intro, errors) на клиент не уходят. Для пары строк проще передать переведённый текст пропом (так сделаны `LangSwitcher`, `ErrorTrigger`).
- Даты, валюту и названия языков форматируй на сервере: ICU браузера отличается от ICU Node, и такой островок может сломать гидрацию (`docs/05-formatting.md`).
- Контролируемое поле (`value` + `onChange`) можно изменить до гидрации, и React не вызовет `onChange`: в state останется старое значение, и следующий рендер сотрёт введённое. Считай значение из `ref` в `useEffect` (образец — `PluralsPlayground`). `<input>` с `defaultValue` это не нужно (`docs/03-translations.md`).
- Текст для людей — только из `messages/*.json`: ESLint ругается на буквы прямо в JSX и в `aria-label`, `alt`, `placeholder`, `title`. Строки внутри `{…}` он не видит, следи сам.
- Тон и термины. ru и uk обращаются на «ты» («Введи email», «Спробуй ще раз»), кавычки «ёлочки», многоточие одним знаком «…». Апостроф в uk прямой (`'`), но не перед `{`: там он экранирует ICU. Имена в `{скобках}`, теги, ключевые слова ICU и имена форматов не переводи. Один термин — один перевод: сначала найди, как это слово уже переведено.
- `onError`/`getMessageFallback` из `request.ts` действуют только на сервере.
- `error.tsx` и `global-error.tsx` — `'use client'`, проп `retry` (стабилен с Next 16.3), типы `Pick<ErrorInfo, 'error' | 'retry'>` из `next/error`. Над `global-error.tsx` нет провайдера: язык он берёт из `useParams`, тексты хранит в себе (`TEXT`).

## Навигация
- `<Link>` — из `@/shared/ui/Link` (default export): обёртка с `href: string`, чтобы не перечислять все маршруты в `pathnames`. Query и hash во внутренних путях поддерживаются (`/about?ref=terms` → `/ru/o-nas?ref=terms`); якоря, внешние URL и `mailto:` проходят как есть (`src/shared/lib/href.ts`, `tests/unit/href.test.ts`).
- `pathnames` держим минимальным: только маршруты с РАЗНЫМИ URL по локалям.
- `useRouter`, `usePathname`, `redirect`, `getPathname`, `localizePath` — из `@/shared/i18n/navigation`. ESLint запрещает `next/link`, а из `next/navigation` — `useRouter`, `usePathname`, `redirect`, `permanentRedirect`. `redirect` и `useRouter` принимают только маршруты из `pathnames`, остальные пути заворачивай в `internalHref('/blog?page=2')`. Адрес, который пришёл от посетителя (`?returnTo=`), сначала проверь: `internalHref` пропустит и внешний.
- Slug из `params` приходит percent-encoded: сначала `decodeURIComponent` в `try/catch` (`getSlug` в `blog/[slug]/page.tsx`; без него `/blog/100%25` отвечает 500), в `href` и `redirect` — `encodeURIComponent`. Сырая кириллица в `redirect` — ответ 500.
- `LangSwitcher` — кнопка и нативный popover со ссылками: работает без JS и с клавиатуры. Не меняй на `<select>` с `onChange`: он переключает язык первым же нажатием клавиши. По клику — `router.replace({ pathname, params, query }, { locale })` внутри `startTransition` из `useTransition` (иначе ошибка не дойдёт до `global-error.tsx`). Query читается из `window.location` в момент смены — не через `useSearchParams` (это выбросило бы переключатель из статического HTML). `#hash` при смене языка не сохраняется (обход — в `docs/06-navigation.md`). `takeFocus` возвращает фокус: у каждой локали своя копия layout, старая прячется вместе с кнопкой.
- Текущая страница в меню — `NavLink` (`aria-current`): сравнивай с `usePathname` из `@/shared/i18n/navigation`, он отдаёт `/about` и на `/ru/o-nas`.
- `localeDetection` включён: ЛЮБОЙ URL без префикса (не только `/`) редиректит по cookie `NEXT_LOCALE`, затем по `Accept-Language` (`/about` у русского браузера → 307 `/ru/o-nas`). В тестах и `curl` задавай `Accept-Language` явно. Ответ на такой URL зависит от заголовков, которых нет в `Vary`, — про CDN см. `docs/15-production-checklist.md`.
- Cookie `NEXT_LOCALE` — сессионная (дефолт next-intl). При смене языка через next-intl `Link`/`useRouter` её ставит клиент. Proxy ставит её только на document-запросах и только если локаль страницы отличается от cookie или (без cookie) от `Accept-Language`.

## SEO и контент по локалям
- `generateMetadata` каждой страницы (кроме `[...rest]`) → `buildPageMetadata({ href, title, description, noindex?, contentLocale? })`: canonical, hreflang (+ `x-default`), OpenGraph/Twitter, og:image своей локали.
- `href` — строка или карта `{ en: '/blog/hello-world', ru: … }`, если slug свой у каждого языка или страница есть не во всех локалях. Непереведённый пост показывается на языке оригинала: `contentLocale` ведёт canonical на оригинал, `lang`/`dir` стоят на тексте, в списке, sitemap и hreflang его нет.
- `generateStaticParams` поста отдаёт slug только своей локали, иначе сборка растёт как посты × языки². На чужой slug приводят proxy и переключатель: страница рендерится по первому запросу и редиректит на свой. Для `output: 'export'` и `dynamicParams = false` нужны slug всех языков: там по запросу ничего не рендерится (`docs/11-dynamic-routes.md`).
- Абсолютные URL — от `SITE_URL` (`absoluteUrl`), hreflang в sitemap и в `<head>` — из одного `buildLanguageUrls`. Link-заголовок proxy выключен (`alternateLinks: false`).

## Проверки
`npm run check:translations`, `npm run lint`, `npm run typecheck`, `npm run build`, затем `npm test` (`test:unit` — node:test без сборки, `test:e2e` — Playwright против production-сборки). Всё это гоняет CI, но с `check:translations -- --allow-missing`: недостающий перевод там — замечание, а не ошибка, на сайте будет текст `defaultLocale`. Перед релизом запусти без флага. Открой изменённую страницу и в `next dev`: ошибки Cache Components про `<Suspense>` и мгновенную навигацию видны только там.

## Добавление страницы
1. `src/app/[locale]/<route>/page.tsx`: тексты через `getTranslations`, `generateMetadata` → `buildPageMetadata`.
2. Namespace в `en.json` и в остальных словарях.
3. URL отличается по языкам — запись в `pathnames` для КАЖДОЙ локали: пропуск TypeScript не заметит, локаль получит внутренний путь.
4. Страница для поиска — в `STATIC_PAGES` (`src/app/sitemap.ts`), остальным `noindex: true`. Забудешь оба — упадёт e2e.
5. Пункт меню — в `NAV_ITEMS` (`SiteHeader.tsx`) и ключ в `header`.
6. Клиентский островок — в `<ClientMessages>`, его namespace — в `islands` теста `messages sent to the client`.

Обход в e2e берёт страницы из сборки, поэтому новую подхватит сам. Маршруту без `generateStaticParams` нужен свой тест: в сборке его страниц нет.

## Добавление новой локали
1. `src/shared/i18n/routing.ts`: код в `locales` и в каждой записи `pathnames`: пропуск — не ошибка типов, локаль получит внутренний путь (`/de/about`).
2. `src/shared/i18n/messages/<code>.json` зеркально к `en.json`. `check:translations` проверит ключи, ICU и plural-категории CLDR этой локали. Непереведённое можно пропустить или оставить `''`: покажется текст `defaultLocale`. Региональный вариант языка по умолчанию (`en-GB`) хранит только отличия.
3. `OG_LOCALE` в `src/shared/seo/og-locale.ts`, `TEXT_DIRECTION` в `src/shared/config/locales.ts` (`'rtl'` для арабского, иврита, фарси) и `TEXT` в `src/app/global-error.tsx` — TypeScript потребует все три записи. Переводы постов в `src/entities/post/api/posts.ts` необязательны.
4. Шрифт: Geist покрывает латиницу, кириллицу и вьетнамский — для них хватит subset в `Geist({ subsets })` в `[locale]/layout.tsx`. Для японского и китайского ничего не подключай: браузер возьмёт системный шрифт по `lang`, а `next/font` добавил бы десятки килобайт CSS на каждую страницу. Для других письменностей (арабская, иврит, греческая, тайская, деванагари) подключи второй `next/font` (например, Noto Sans Arabic) с `preload: false` и поставь его первым для своего языка в `src/shared/styles/globals.css`: `:lang(ar) { --font-text: var(--font-noto-arabic); }`. Дописать его после Geist недостаточно: раньше сработает запасной Arial, в нём есть арабица, иврит и греческий (`docs/10-faq.md`). В `opengraph-image.tsx` передай в `fonts` шрифт этой письменности; для арабского, иврита, хинди и тайского возьми готовый PNG: `next/og` путает порядок слов и накладывает знаки друг на друга (`docs/07-metadata-seo.md`).
5. `LOCALE_NATIVE_NAMES` вычислится через `Intl.DisplayNames` — проверь, как выглядит название (для китайского привычнее написать `简体中文` вручную). Обход страниц, проверка `<html lang dir>` и ширины 360 px в e2e подхватят локаль сами (`LOCALES = routing.locales`). Править тесты не нужно, проверки её текстов — по желанию.

## Удаление локали и другая `defaultLocale`
- Убери код из `locales` и `pathnames`, удали `messages/<code>.json`, записи в `OG_LOCALE`, `TEXT_DIRECTION` и `TEXT` (`global-error.tsx`), переводы в `posts.ts` (их покажет `npm run typecheck`). В тестах поправь тексты этой локали; что не меняется поиском с заменой — `docs/PORTABILITY.md`, «Впиши своё».
- Старые адреса станут 404. Добавь в `redirects` из `next.config.ts` правила `/uk` → `/`, `/uk/pro-nas` → `/about`, `/uk/:path*` → `/:path*`. Правило для `/uk` нужно отдельно: `/:path*` с пустым путём даёт пустой `Location`.
- Удаляешь `en`: `createMessagesDeclaration` в `next.config.ts` и импорты в `src/global.d.ts` и `tests/e2e/i18n.spec.ts` переведи на словарь новой `defaultLocale`.
- Другая `defaultLocale`: исходным для `check:translations` и fallback становится её словарь, `x-default` и URL без префикса переходят к ней, старый английский `/about` отвечает 307. Корневая 404 написана по-английски — переведи её. Браузер в e2e возьмёт новый язык сам, но тексты и адреса старого `en` записаны примерно в двадцати тестах: поправь их.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
