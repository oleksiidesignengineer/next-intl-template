import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'

const withNextIntl = createNextIntlPlugin({
  requestConfig: './src/shared/i18n/request.ts',
  experimental: {
    // Generates en.d.json.ts next to en.json (on dev/build/`next typegen`) so
    // ICU arguments are strictly typed: t('items', { count: 'x' }) is a type
    // error, and `{min, plural, …}` requires a number.
    createMessagesDeclaration: './src/shared/i18n/messages/en.json',
  },
})

const nextConfig: NextConfig = {
  // Don't advertise the framework in HTTP responses.
  poweredByHeader: false,

  // The defaults of create-next-app. What they mean for localized pages (`now`,
  // `dynamicParams`, 404 status): docs/02-app-router.md, "Cache Components".
  cacheComponents: true,
  partialPrefetching: true,

  // Tailwind CSS v4 as a Turbopack loader.
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },

  experimental: {
    // The client router predicts the route of URLs it hasn't fetched yet. It
    // doesn't know that the proxy rewrites the unprefixed /about to /en/about:
    // after a visit to /ru it takes `about` for a [locale] value, and prefetches
    // answer 404 (vercel/next.js#96893, #102906). Only `localePrefix:
    // 'as-needed'` is affected. Re-check on Next.js upgrades.
    optimisticRouting: false,
  },

  // Minimal defensive headers. CSP is NOT included here — a strict CSP
  // is project-specific (third-party scripts, inline styles, etc.) and
  // wrong defaults break the app. Add one in your real project tailored
  // to your scripts/images/connect sources.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          // Prevent MIME-type sniffing — browser uses declared Content-Type.
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Clickjacking protection — site can be framed only by itself.
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          // Restrict Referer leakage to other origins.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

export default withNextIntl(nextConfig)
