import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

const MESSAGES = 'src/shared/i18n/messages'
const root = process.cwd()
// The script reads the dictionaries from the working directory, so it can be
// pointed at a broken copy of them.
const copy = mkdtempSync(join(tmpdir(), 'messages-'))
after(() => rmSync(copy, { recursive: true, force: true }))

function check(cwd: string) {
  const args = [require.resolve('tsx/cli'), join(root, 'scripts/check-translations.ts')]
  const { status, stderr } = spawnSync(process.execPath, args, { cwd, encoding: 'utf-8' })
  return { status, stderr }
}

// This script is the only guard of every dictionary except en.json: types are
// built from en.json alone, and the fallback hides a missing key in the UI.
describe('check:translations', () => {
  test('accepts the dictionaries of the project', () => {
    assert.deepEqual(check(root), { status: 0, stderr: '' })
  })

  test('reports each kind of broken translation', () => {
    cpSync(join(root, MESSAGES), join(copy, MESSAGES), { recursive: true })
    // A language with four plural forms. Without ru in the project take another one.
    const file = join(copy, MESSAGES, 'ru.json')
    const ru = JSON.parse(readFileSync(file, 'utf-8'))
    delete ru.site.name
    ru.site.extra = 'x'
    ru.home.title = 5
    ru.home.description = 'Текст}'
    ru.common.languageSwitcher = ''
    ru.plurals.items = '{count, plural, one {# элемент} other {# элементов}}'
    ru.plurals.step = '{step, selectordinal, one {#-ый} other {#-й}} шаг'
    ru.plurals.greeting = 'Привет, {nam}!'
    ru.plurals.role = '{role, select, admin {Админ} other {Гость}}'
    ru.plurals.terms = 'Согласен с <link>условиями</link>'
    ru.blog.publishedOn = 'Опубликовано {date}'
    ru.contact.errors.messageTooShort = 'Минимум {min} символов'
    ru.contact.errors.messageTooLong =
      '{max, plural, one {Один символ} few {# символа} many {# символов} other {# символа}}'
    ru.notFound.title = 'Не найдено {'
    // JSON.stringify can't write a key twice.
    writeFileSync(file, JSON.stringify(ru).replace('"notFound":{', '"notFound":{"title":"x",'))

    const { status, stderr } = check(copy)
    assert.equal(status, 1)
    for (const problem of [
      'site.name — missing',
      'site.extra — extra',
      'home.title — type number, en has string',
      'home.description — extra closing brace }',
      'common.languageSwitcher — empty string',
      'plurals.items — {count, plural} is missing few, many',
      'plurals.step — {step, selectordinal} has categories one',
      'plurals.greeting — missing argument {name}',
      'plurals.role — {role, select} is missing the "editor" branch',
      'plurals.terms — missing tag <strong>',
      'blog.publishedOn — {date} takes a text',
      'contact.errors.messageTooShort — {min} is not declined',
      'contact.errors.messageTooLong — {max, plural} doesn\'t print the number in "one"',
      'notFound.title — invalid ICU',
      'ru.json — the same key is written twice',
    ]) {
      assert.ok(stderr.includes(`ru: ${problem}`), `not reported: ${problem}\n${stderr}`)
    }
  })

  test('names the file with invalid JSON', () => {
    writeFileSync(join(copy, MESSAGES, 'ru.json'), '{')
    const { status, stderr } = check(copy)
    assert.equal(status, 1)
    assert.match(stderr, /ru\.json: .*JSON/)
  })
})
