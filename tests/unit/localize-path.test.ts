import assert from 'node:assert/strict'
import { test } from 'node:test'

import { localizePath } from '../../src/shared/i18n/navigation'

// canonical, hreflang, sitemap and RSS are built from this helper.
test('localizePath: prefix, localized pathname, query and hash', () => {
  assert.equal(localizePath('en', '/blog'), '/blog')
  assert.equal(localizePath('ru', '/'), '/ru')
  assert.equal(localizePath('ru', '/about'), '/ru/o-nas')
  assert.equal(localizePath('uk', '/about?tag=a&tag=b#team'), '/uk/pro-nas?tag=a&tag=b#team')
})
