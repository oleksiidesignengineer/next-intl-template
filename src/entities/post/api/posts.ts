import type { Locale } from 'next-intl'

import type { BlogPost, LocalizedPost } from '../model/types'

export const blogPosts: BlogPost[] = [
  {
    publishedAt: '2026-04-12T10:00:00Z',
    originalLocale: 'en',
    translations: {
      en: {
        slug: 'hello-world',
        title: 'Hello, world!',
        excerpt: 'A first post showing how dynamic routes work in this template.',
        body: 'This page is statically generated for every locale at build time via generateStaticParams. Each language has its own slug, and the URL gets the locale prefix automatically.\n\nThe content you see here is hardcoded in src/entities/post/api/posts.ts — in a real project you would fetch it from a CMS (Sanity, Strapi, Contentful) or a database, passing the active locale to filter translations.',
      },
      ru: {
        slug: 'привет-мир',
        title: 'Привет, мир!',
        excerpt: 'Первый пост, демонстрирующий работу динамических роутов в шаблоне.',
        body: 'Эта страница статически генерируется для каждой локали на этапе build через generateStaticParams. У каждого языка свой slug, а префикс локали URL получает автоматически.\n\nКонтент, который ты видишь, захардкожен в src/entities/post/api/posts.ts — в реальном проекте ты бы получал его из CMS (Sanity, Strapi, Contentful) или базы данных, передавая активную локаль для выбора переводов.',
      },
      uk: {
        slug: 'pryvit-svit',
        title: 'Привіт, світ!',
        excerpt: 'Перший пост, що демонструє роботу динамічних роутів у шаблоні.',
        body: 'Ця сторінка статично генерується для кожної локалі на етапі build через generateStaticParams. У кожної мови свій slug, а префікс локалі URL отримує автоматично.\n\nКонтент, який ти бачиш, захардкоджений у src/entities/post/api/posts.ts — у реальному проєкті ти б отримував його з CMS (Sanity, Strapi, Contentful) або бази даних, передаючи активну локаль для вибору перекладів.',
      },
    },
  },
  {
    publishedAt: '2026-04-28T14:30:00Z',
    originalLocale: 'en',
    translations: {
      en: {
        slug: 'next-intl-tips',
        title: 'Three next-intl tips you might miss',
        excerpt: 'useNow without hydration errors, formats in one file, and the pathnames trade-off.',
        body: 'Tip 1: useNow({ updateInterval: 1000 }) keeps relative time fresh. Wrap the component in <Suspense> and start it with use(browser()): a time rendered by the server is outdated by the time of hydration.\n\nTip 2: Define formats centrally in src/shared/i18n/formats.ts so format.dateTime(d, "short") works everywhere with one source of truth.\n\nTip 3: Keep pathnames minimal — only routes whose URL truly differs per locale. The Link wrapper at src/shared/ui/Link.tsx makes this scale.',
      },
      ru: {
        slug: 'next-intl-tips',
        title: 'Три приёма next-intl, которые легко пропустить',
        excerpt: 'useNow без ошибок гидрации, formats в одном файле и trade-off pathnames.',
        body: 'Приём 1: useNow({ updateInterval: 1000 }) держит относительное время свежим. Оберни компонент в <Suspense> и начни его с use(browser()): время, посчитанное сервером, к моменту гидрации уже устарело.\n\nПриём 2: задавай форматы в src/shared/i18n/formats.ts централизованно, чтобы format.dateTime(d, "short") работал везде с единой точкой правды.\n\nПриём 3: держи pathnames минимальным — только маршруты, чьи URL реально отличаются по локалям. Обёртка Link в src/shared/ui/Link.tsx делает это масштабируемым.',
      },
      uk: {
        slug: 'next-intl-tips',
        title: 'Три прийоми next-intl, які легко пропустити',
        excerpt: 'useNow без помилок гідрації, formats в одному файлі і trade-off pathnames.',
        body: 'Прийом 1: useNow({ updateInterval: 1000 }) тримає відносний час свіжим. Обгорни компонент у <Suspense> і почни його з use(browser()): час, порахований сервером, на момент гідрації вже застарів.\n\nПрийом 2: задавай формати в src/shared/i18n/formats.ts централізовано, щоб format.dateTime(d, "short") працював усюди з єдиною точкою правди.\n\nПрийом 3: тримай pathnames мінімальним — лише маршрути, чиї URL дійсно відрізняються за локалями. Обгортка Link у src/shared/ui/Link.tsx робить це масштабованим.',
      },
    },
  },
  {
    publishedAt: '2026-05-10T09:15:00Z',
    originalLocale: 'en',
    translations: {
      en: {
        slug: 'i18n-best-practices',
        title: 'i18n best practices for production',
        excerpt: 'Translation parity, fallback strategy, locale persistence — what to set up before launch.',
        body: 'Run npm run check:translations in CI to catch missing keys before they ship.\n\nSwitching the language through Link or useRouter from next-intl stores the choice in the NEXT_LOCALE cookie, which the proxy respects on the next visit to /. It is a session cookie by default; to keep it across browser restarts, opt in with localeCookie.maxAge in routing.ts.\n\nKeep en.json (or your default locale) as the single source of truth — let TypeScript derive the Messages type from it.',
      },
      ru: {
        slug: 'i18n-best-practices',
        title: 'Best practices i18n для продакшена',
        excerpt: 'Паритет переводов, стратегия fallback, сохранение локали — что настроить до релиза.',
        body: 'Запускай npm run check:translations в CI, чтобы ловить пропавшие ключи до того, как они уедут в прод.\n\nСмена языка через Link или useRouter из next-intl сохраняет выбор в cookie NEXT_LOCALE, которую proxy учитывает при следующем заходе на /. По умолчанию это сессионная cookie; чтобы она переживала перезапуск браузера, включи localeCookie.maxAge в routing.ts.\n\nДержи en.json (или твой defaultLocale) единственной точкой правды — пусть TypeScript выводит из него тип Messages.',
      },
    },
  },
]

/** Every post, newest first. */
export function getAllPosts(): BlogPost[] {
  return [...blogPosts].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  )
}

/** Posts translated into `locale`, newest first. */
export function getPosts(locale: Locale): LocalizedPost[] {
  return getAllPosts()
    .filter((post) => post.translations[locale])
    .map((post) => localize(post, locale))
}

/**
 * The post with this slug, as `locale` sees it. The slug of `locale` wins, then
 * a slug of any other language counts too. In that case `post.slug` differs from
 * the requested one, and the page redirects (see blog/[slug]/page.tsx).
 */
export function findPost(locale: Locale, slug: string): LocalizedPost | undefined {
  const post =
    blogPosts.find(({ translations }) => translations[locale]?.slug === slug) ??
    blogPosts.find(({ translations }) => Object.values(translations).some((t) => t.slug === slug))
  return post && localize(post, locale)
}

/** Every slug of every language. */
export function getAllSlugs(): string[] {
  const slugs = blogPosts.flatMap(({ translations }) =>
    Object.values(translations).map((translation) => translation.slug)
  )
  return [...new Set(slugs)]
}

/** Internal href per language the post exists in: { en: '/blog/hello-world', … }. */
export function getPostHrefs({ translations }: BlogPost): Partial<Record<Locale, string>> {
  return Object.fromEntries(
    Object.entries(translations).map(([locale, { slug }]) => [locale, postHref(slug)])
  )
}

// Encoded, because a slug may be non-ASCII ('привет-мир') and an href also ends
// up in the Location header of a redirect, where raw Cyrillic is a 500.
function postHref(slug: string): string {
  return `/blog/${encodeURIComponent(slug)}`
}

function localize(post: BlogPost, locale: Locale): LocalizedPost {
  const contentLocale = post.translations[locale] ? locale : post.originalLocale
  const translation = post.translations[contentLocale]
  if (!translation) throw new Error(`Post has no text in its original locale "${contentLocale}"`)
  return {
    ...translation,
    href: postHref(translation.slug),
    publishedAt: post.publishedAt,
    contentLocale,
    hrefs: getPostHrefs(post),
  }
}
