import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { formats } from '../../src/shared/i18n/formats'

// Dictionaries of its own: the languages and texts of the project can change.
const directory = mkdtempSync(join(tmpdir(), 'messages-'))
after(() => rmSync(directory, { recursive: true, force: true }))

function check(...args: string[]) {
  const script = [require.resolve('tsx/cli'), 'scripts/check-translations.ts']
  const { status, stderr } = spawnSync(process.execPath, [...script, ...args], { encoding: 'utf-8' })
  return { status, stderr }
}

/** Checks a Russian dictionary (four plural forms) against an English one. */
function checkRu(en: object, ru: object | string, ...flags: string[]) {
  writeFileSync(join(directory, 'en.json'), JSON.stringify(en))
  writeFileSync(join(directory, 'ru.json'), typeof ru === 'string' ? ru : JSON.stringify(ru))
  return check(directory, 'en', 'ru', ...flags)
}

/** key: [English message, broken Russian message, expected report] */
const BROKEN: Record<string, [en: unknown, ru: unknown, report: string]> = {
  type: ['Title', 5, 'type number, en has string'],
  brace: ['Text', 'Текст}', 'extra closing brace }'],
  syntax: ['Not found', 'Не найдено {', 'invalid ICU: EXPECT_ARGUMENT_CLOSING_BRACE at "{"'],
  skeleton: ['{date, date, ::yyyyMMMd}', '{date, date, ::YYYYMMMd}', 'invalid ICU: `Y/u/U/r`'],
  'flat.key': ['Text', 'Текст', 'a dot in the key'],
  blank: ['Text', '  ', 'empty string'],
  group: [{ a: 'A' }, 'А', 'nested differently from en'],
  leaf: ['A', { a: 'А' }, 'nested differently from en'],
  argument: ['Hi, {name}!', 'Привет, {nam}!', 'missing argument {name}'],
  newArgument: ['Hi!', 'Привет, {name}!', 'unknown argument {name}'],
  tag: ['I <b>agree</b>', 'Согласен', 'missing tag <b>'],
  newTag: ['I agree', '<b>Согласен</b>', 'unknown tag <b>'],
  branch: [
    '{role, select, admin {Admin} editor {Editor} other {Guest}}',
    '{role, select, admin {Админ} other {Гость}}',
    '{role, select} is missing the "editor" branch',
  ],
  date: ['On {date, date, long}', 'От {date}', '{date} takes a text, en passes a date'],
  dateFormat: ['On {date, date, long}', 'От {date, date, длинный}', 'unknown format "длинный"'],
  numberFormat: ['{price, number, currency}', '{price, number, curency}', 'unknown format "curency"'],
  forms: [
    '{count, plural, one {# item} other {# items}}',
    '{count, plural, one {# элемент} other {# элементов}}',
    '{count, plural} is missing few, many',
  ],
  ordinal: [
    '{step, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} step',
    '{step, selectordinal, one {#-ый} other {#-й}} шаг',
    '{step, selectordinal} has categories one',
  ],
  declined: [
    'At least {min, plural, one {# character} other {# characters}}',
    'Минимум {min} символов',
    '{min} is not declined',
  ],
  numberInOne: [
    '{max, plural, one {One character} other {# characters}}',
    '{max, plural, one {Один символ} few {# символа} many {# символов} other {# символа}}',
    '{max, plural} doesn\'t print the number in "one"',
  ],
}

// This script is the only guard of every dictionary except en.json: types are
// built from en.json alone, and the fallback hides a missing key in the UI.
describe('check:translations', () => {
  test('accepts the dictionaries of the project', () => {
    // As in CI: a translation may come after the feature.
    const { status, stderr } = check('--allow-missing')
    assert.equal(status, 0, stderr)
  })

  test('reports each kind of broken translation, also with --allow-missing', () => {
    const column = (index: 0 | 1) =>
      Object.fromEntries(Object.entries(BROKEN).map(([key, row]) => [key, row[index]]))
    for (const flags of [[], ['--allow-missing']]) {
      const { status, stderr } = checkRu(column(0), column(1), ...flags)
      assert.equal(status, 1)
      for (const [key, [, , report]] of Object.entries(BROKEN)) {
        const line = new RegExp(`^  - ru: ${key}(\\.a)? — ${RegExp.escape(report)}`, 'm')
        assert.match(stderr.slice(stderr.indexOf('✗')), line)
      }
    }
  })

  test('a missing, extra or empty translation is an error, with --allow-missing a note', () => {
    const args = [{ a: 'A', b: 'B', c: 'C' }, { b: '', c: 'Ц', d: 'Д' }] as const
    const strict = checkRu(...args)
    const pending = checkRu(...args, '--allow-missing')
    assert.deepEqual([strict.status, pending.status], [1, 0])
    for (const line of ['ru: a — missing', 'ru: b — empty string', 'ru: d — extra']) {
      assert.ok(strict.stderr.includes(line) && pending.stderr.includes(line), line)
    }
    // Nothing stands behind the source locale.
    assert.equal(checkRu({ a: '' }, { a: '' }, '--allow-missing').status, 1)
  })

  test('a regional variant of the source language may hold only the differences', () => {
    writeFileSync(join(directory, 'en.json'), JSON.stringify({ a: 'Color', b: 'B' }))
    for (const [locale, status] of [['en-GB', 0], ['en-Dsrt', 1]] as const) {
      writeFileSync(join(directory, `${locale}.json`), JSON.stringify({ a: 'Colour' }))
      assert.equal(check(directory, 'en', locale).status, status, locale)
    }
  })

  test('knows the names from formats.ts', () => {
    const messages = Object.fromEntries([
      ...Object.keys(formats.dateTime).map((name) => [`date_${name}`, `{date, date, ${name}}`]),
      ...Object.keys(formats.number).map((name) => [`number_${name}`, `{price, number, ${name}}`]),
    ])
    const { status, stderr } = checkRu(messages, messages)
    assert.equal(status, 0, stderr)
  })

  test('finds a dot in a nested key too', () => {
    const { status, stderr } = checkRu({ a: { 'b.c': 'A' } }, { a: { 'b.c': 'А' } }, '--allow-missing')
    assert.equal(status, 1)
    assert.match(stderr, /ru: b\.c — a dot in the key/)
  })

  test('names the file with invalid JSON or a repeated key', () => {
    assert.match(checkRu({}, '{').stderr, /^✗ ru\.json: .*JSON/)
    assert.match(checkRu({}, 'null').stderr, /ru: ru\.json — null instead of an object/)
    assert.equal(checkRu({}, '[]', '--allow-missing').status, 1)
    const repeated = checkRu({ a: 'A' }, '{"a":"Б","a":"А"}', '--allow-missing')
    assert.equal(repeated.status, 1)
    assert.match(repeated.stderr, /ru: ru\.json — the same key is written twice/)
  })

  test('mentions a dictionary that no locale uses', () => {
    writeFileSync(join(directory, 'uk-UA.json'), '{}')
    const { status, stderr } = checkRu({}, {})
    assert.equal(status, 0)
    assert.match(stderr, /uk-UA\.json is not used/)
  })
})
