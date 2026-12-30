import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { buildContactSchema } from '../../src/features/contact/model/schema'

// The texts don't matter here, only which rule fires.
const schema = buildContactSchema(((key: string) => key) as never)
const errors = (email: string, message = 'Long enough message') =>
  schema.safeParse({ email, message }).error?.issues.map((issue) => issue.message) ?? []

describe('contact form schema', () => {
  test('accepts addresses in national domains', () => {
    for (const email of ['user@example.com', 'user@пример.рф', 'info@пошта.укр', 'user@xn--e1afmkfd.xn--p1ai']) {
      assert.deepEqual(errors(email), [], email)
    }
  })

  test('refuses what is not a single address', () => {
    for (const email of ['bad', 'user@localhost', 'user@127.0.0.11', 'a@example.com,b@example.com', 'A <a@example.com>']) {
      assert.deepEqual(errors(email), ['emailInvalid'], email)
    }
    assert.deepEqual(errors(''), ['emailRequired'])
  })

  test('limits the text to 10–1000 characters without the blanks around it', () => {
    assert.deepEqual(errors('user@example.com', ' \n'.repeat(10)), ['messageTooShort'])
    assert.deepEqual(errors('user@example.com', '😀'.repeat(9)), ['messageTooShort'])
    assert.deepEqual(errors('user@example.com', '😀'.repeat(1000)), [])
    assert.deepEqual(errors('user@example.com', 'x'.repeat(1001)), ['messageTooLong'])
  })
})
