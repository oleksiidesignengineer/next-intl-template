/**
 * Canonical origin of the site — the single source for `metadataBase`,
 * canonical/hreflang URLs, sitemap.xml and robots.txt.
 *
 * Set `SITE_URL` (e.g. https://example.com) in every deployed environment.
 * On Vercel the production domain is used when it's unset; locally it falls
 * back to http://localhost:3000.
 *
 * Set it for the build AND for the running server: static pages get it at build
 * time, pages rendered later (revalidation, slugs outside generateStaticParams,
 * the first request for a non-ASCII slug) read it from the environment of the
 * server.
 */
function resolveSiteUrl(): URL {
  if (process.env.SITE_URL) {
    const url = new URL(process.env.SITE_URL)
    // absoluteUrl() would drop a path from canonical and sitemap, metadataBase
    // would keep it in og:image.
    if (url.pathname !== '/') throw new Error(`SITE_URL must have no path, got "${process.env.SITE_URL}"`)
    return url
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
  }
  return new URL('http://localhost:3000')
}

export const SITE_URL = resolveSiteUrl()

/** Absolute URL for a path on this site: absoluteUrl('/ru/o-nas'). */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).toString()
}
