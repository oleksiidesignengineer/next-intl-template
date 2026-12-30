import type { Locale } from 'next-intl'

export type BlogPostTranslation = {
  /** Slug of this language version, unique within the language. */
  slug: string
  title: string
  excerpt: string
  body: string
}

export type BlogPost = {
  publishedAt: string // ISO date string
  /** Language the post was written in: shown where a translation is missing. */
  originalLocale: Locale
  /** Only the languages the post exists in, each with its own slug. */
  translations: Partial<Record<Locale, BlogPostTranslation>>
}

/** A post as one locale sees it — what a CMS returns for a requested locale. */
export type LocalizedPost = BlogPostTranslation & {
  /** Internal href of the post in this locale, already percent-encoded. */
  href: string
  publishedAt: string
  /** Language of the texts: the requested locale, or the original if untranslated. */
  contentLocale: Locale
  /** Internal href of every language version — for hreflang and the sitemap. */
  hrefs: Partial<Record<Locale, string>>
}
