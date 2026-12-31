/**
 * 404 for requests without a valid locale: request.ts calls notFound() for an
 * unknown [locale] value. Only paths the proxy skips get here — /api/foo,
 * /unknown.txt (src/proxy.ts): they reach the [locale] segment as they are.
 * Unknown URLs inside a locale get the localized [locale]/not-found.tsx.
 *
 * There is no root layout above this file, so it renders <html lang> and <body>
 * itself. Next.js answers such a request with an empty shell and React renders
 * this page in the browser, so there is nothing to hydrate. That also means a
 * `metadata` export isn't applied; React hoists the <title> into <head>. This
 * holds only while [locale]/[...rest] exists: without a catch-all Next.js puts
 * this file inside its own <html>, and hydration fails.
 *
 * No global-not-found.tsx: with cacheComponents the [locale] segment accepts any
 * value, so every URL matches a route and that file would never be shown.
 */
export default function RootNotFound() {
  return (
    <html lang="en">
      <body>
        <title>Page not found</title>
        <main
          style={{
            fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            textAlign: 'center',
            padding: '4rem 2rem',
          }}
        >
          <h1 style={{ fontSize: '4rem', margin: 0, color: '#6b7280' }}>404</h1>
          <p style={{ fontSize: '1.125rem', color: '#4b5563' }}>Page not found</p>
          <p>
            {/* A plain <a>: the full page load replaces this <html>. A client
                navigation would remove its lang from the <html> of the next page
                as well. The proxy redirects / to the visitor's locale. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={{ color: '#2563eb', textDecoration: 'underline' }}>
              Go home
            </a>
          </p>
        </main>
      </body>
    </html>
  )
}
