import assert from 'node:assert/strict'
import { test } from 'node:test'

import { escapeXml } from '../../src/shared/seo/feed'

test('a title from a CMS cannot break the RSS feed', () => {
  assert.equal(escapeXml('Tom & Jerry <b>"x"</b> \u{1F680}'), 'Tom &#38; Jerry &#60;b&#62;&#34;x&#34;&#60;/b&#62; \u{1F680}')
  // Illegal in XML 1.0 in any form: a vertical tab, NUL and a backspace.
  assert.equal(escapeXml('one\u000btwo\u0000\u0008'), 'onetwo')
  assert.equal(escapeXml('line\n\ttab'), 'line\n\ttab')
})
