/**
 * Localization integrity checks. Run with: npm run check:translations
 *
 * Against the source locale (routing.defaultLocale), for every other locale:
 *   1. Key parity — exactly the same keys (a regional variant of the source
 *      language, en-GB next to en, may hold only the differences).
 *   2. Value-type parity — each leaf has the same JS type (string/array/…).
 *   3. ICU parity — every message uses the same arguments ({name}, {count, …})
 *      with the same kind of value (text / number / date), declines by number
 *      where the source does ({n, plural, …} — unless the locale has a single
 *      plural form), the same select
 *      keys ({role, select, admin {…} …} — keys are values from code, never
 *      translated) and the same rich-text tags (<link>…</link>).
 *
 * For every locale, including the source:
 *   4. No empty strings — '' is a value, so the default-locale fallback in
 *      load-messages.ts would not kick in and the UI would show nothing.
 *   5. ICU syntax — each message parses (unbalanced braces, select/plural
 *      without an `other` branch, unclosed tags).
 *   6. Plural categories — `plural`/`selectordinal` branches use only the
 *      categories CLDR defines for that locale, and if a message spells out
 *      any of them besides `other`, it spells out all of them (e.g. ru needs
 *      one/few/many/other: "Минимум 2 символов" is the classic bug).
 *   7. The number in plural branches — if `other` prints it, so does every
 *      category that stands for several numbers (ru `one` is 1, 21, 31, …:
 *      "one {один элемент}" would be shown for 21).
 *   8. JSON — valid, and no key is written twice (JSON.parse keeps the last).
 *
 * Missing client-side messages are not checked here — they depend on which
 * namespaces each <ClientMessages> passes; the e2e suite fails on any console
 * error, including next-intl's MISSING_MESSAGE.
 *
 * Exits with code 1 on any problem.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  type MessageFormatElement,
  type PluralElement,
  TYPE,
  parse,
} from '@formatjs/icu-messageformat-parser'

import { routing } from '../src/shared/i18n/routing'

const MESSAGES_DIR = join(process.cwd(), 'src/shared/i18n/messages')
const SOURCE_LOCALE = routing.defaultLocale

type Json = Record<string, unknown>

const problems: string[] = []
const report = (locale: string, key: string, message: string) =>
  problems.push(`${locale}: ${key} — ${message}`)

function valueType(value: unknown): string {
  if (Array.isArray(value)) return 'array'
  if (value === null) return 'null'
  return typeof value
}

/** Flatten to dotted leaf path -> value (objects recurse, arrays are leaves). */
function collectLeaves(obj: Json, prefix = '', out = new Map<string, unknown>()) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      collectLeaves(value as Json, path, out)
    } else {
      out.set(path, value)
    }
  }
  return out
}

/** Object keys written in a JSON text: strings followed by a colon. */
const countKeys = (json: string) =>
  [...json.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(([, colon]) => colon).length

function loadLocale(locale: string): Map<string, unknown> {
  const text = readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf-8')
  let messages: Json
  try {
    messages = JSON.parse(text)
  } catch (error) {
    throw new Error(`${locale}.json: ${(error as Error).message}`)
  }
  if (countKeys(text) !== countKeys(JSON.stringify(messages))) {
    report(locale, `${locale}.json`, 'the same key is written twice, only the last value is used')
  }
  return collectLeaves(messages)
}

/** What a caller passes: `{name}` and select take text, plural takes a number… */
type ValueKind = 'text' | 'number' | 'date'

type IcuInfo = {
  args: Map<string, ValueKind>
  /** Arguments that pick a plural/selectordinal branch somewhere in the message. */
  pluralArgs: Set<string>
  selectKeys: Map<string, Set<string>>
  tags: Set<string>
  plurals: { arg: string; ordinal: boolean; categories: string[]; options: PluralElement['options'] }[]
}

/** Does the text print the number: `#`, {count} or {count, number}? */
const printsNumber = (elements: MessageFormatElement[], arg: string): boolean =>
  elements.some(
    (el) =>
      el.type === TYPE.pound ||
      ((el.type === TYPE.argument || el.type === TYPE.number) && el.value === arg) ||
      (el.type === TYPE.tag && printsNumber(el.children, arg))
  )

function analyze(
  elements: MessageFormatElement[],
  info: IcuInfo = { args: new Map(), pluralArgs: new Set(), selectKeys: new Map(), tags: new Set(), plurals: [] }
) {
  for (const el of elements) {
    switch (el.type) {
      case TYPE.argument:
        // A plain {x} accepts anything; keep a more specific kind if seen.
        if (!info.args.has(el.value)) info.args.set(el.value, 'text')
        break
      case TYPE.number:
        info.args.set(el.value, 'number')
        break
      case TYPE.date:
      case TYPE.time:
        info.args.set(el.value, 'date')
        break
      case TYPE.select: {
        info.args.set(el.value, 'text')
        const keys = info.selectKeys.get(el.value) ?? new Set<string>()
        for (const key of Object.keys(el.options)) if (key !== 'other') keys.add(key)
        info.selectKeys.set(el.value, keys)
        for (const option of Object.values(el.options)) analyze(option.value, info)
        break
      }
      case TYPE.plural:
        info.args.set(el.value, 'number')
        info.pluralArgs.add(el.value)
        info.plurals.push({
          arg: el.value,
          ordinal: el.pluralType === 'ordinal',
          // `=0`, `=1` are exact matches, not CLDR categories.
          categories: Object.keys(el.options).filter((key) => !key.startsWith('=')),
          options: el.options,
        })
        for (const option of Object.values(el.options)) analyze(option.value, info)
        break
      case TYPE.tag:
        info.tags.add(el.value)
        analyze(el.children, info)
        break
    }
  }
  return info
}

/** Parse every string message of a locale; returns key -> ICU info. */
function checkIcu(locale: string, leaves: Map<string, unknown>): Map<string, IcuInfo> {
  const result = new Map<string, IcuInfo>()
  for (const [key, value] of leaves) {
    if (typeof value !== 'string') continue
    if (value.trim() === '') {
      report(locale, key, 'empty string (the default-locale fallback does not apply to it)')
      continue
    }
    let ast: MessageFormatElement[]
    try {
      ast = parse(value, { requiresOtherClause: true })
    } catch (error) {
      report(locale, key, `invalid ICU: ${(error as Error).message}`)
      continue
    }
    const info = analyze(ast)
    result.set(key, info)

    // The parser takes an extra } as text. Quoted '{braces}' are text on purpose.
    const unquoted = value.replace(/''/g, '').replace(/'[{}<>#][^']*'?/g, '')
    if (unquoted.split('}').length > unquoted.split('{').length) report(locale, key, 'extra closing brace }')

    for (const { arg, ordinal, categories, options } of info.plurals) {
      const rules = new Intl.PluralRules(locale, { type: ordinal ? 'ordinal' : 'cardinal' })
      const allowed = rules.resolvedOptions().pluralCategories as string[]
      const kind = ordinal ? 'selectordinal' : 'plural'
      const unknown = categories.filter((c) => !allowed.includes(c))
      if (unknown.length > 0) {
        report(locale, key, `{${arg}, ${kind}} has categories ${unknown.join(', ')} that ${locale} doesn't use (CLDR: ${allowed.join(', ')})`)
      }
      const specific = categories.filter((c) => c !== 'other')
      const missing = allowed.filter((c) => !categories.includes(c))
      if (specific.length > 0 && missing.length > 0) {
        report(locale, key, `{${arg}, ${kind}} is missing ${missing.join(', ')} (CLDR for ${locale}: ${allowed.join(', ')})`)
      }
      if (!options.other || !printsNumber(options.other.value, arg)) continue
      for (const category of specific.filter((c) => !printsNumber(options[c].value, arg))) {
        const numbers = Array.from({ length: 200 }, (_, n) => n).filter((n) => !options[`=${n}`] && rules.select(n) === category)
        if (numbers.length > 1) report(locale, key, `{${arg}, ${kind}} doesn't print the number in "${category}" (${numbers.slice(0, 3).join(', ')}, …)`)
      }
    }
  }
  return result
}

const diff = (a: Iterable<string>, b: { has(x: string): boolean }) => [...a].filter((x) => !b.has(x))

const languageOf = (locale: string) => new Intl.Locale(locale).language

const source = loadLocale(SOURCE_LOCALE)
const sourceIcu = checkIcu(SOURCE_LOCALE, source)

for (const locale of routing.locales) {
  if (locale === SOURCE_LOCALE) continue
  const target = loadLocale(locale)

  // A regional variant of the source language (en-GB next to en) holds only the
  // differences: loadMessages takes the rest from the source locale.
  const isVariant = languageOf(locale) === languageOf(SOURCE_LOCALE)
  for (const key of source.keys()) {
    if (!isVariant && !target.has(key)) report(locale, key, `missing (present in ${SOURCE_LOCALE})`)
  }
  for (const key of target.keys()) {
    if (!source.has(key)) report(locale, key, `extra (absent from ${SOURCE_LOCALE})`)
  }
  for (const [key, value] of source) {
    if (target.has(key) && valueType(target.get(key)) !== valueType(value)) {
      report(locale, key, `type ${valueType(target.get(key))}, ${SOURCE_LOCALE} has ${valueType(value)}`)
    }
  }

  const targetIcu = checkIcu(locale, target)
  for (const [key, expected] of sourceIcu) {
    const actual = targetIcu.get(key)
    if (!actual) continue
    for (const arg of diff(expected.args.keys(), actual.args)) report(locale, key, `missing argument {${arg}}`)
    for (const arg of diff(actual.args.keys(), expected.args)) report(locale, key, `unknown argument {${arg}}`)
    for (const [arg, kind] of expected.args) {
      const actualKind = actual.args.get(arg)
      // A plain {x} in the translation is fine for text and numbers (it's
      // printed as is); a date must stay {x, date}/{x, time}.
      if (actualKind && actualKind !== kind && !(actualKind === 'text' && kind !== 'date')) {
        report(locale, key, `{${arg}} takes a ${actualKind}, ${SOURCE_LOCALE} passes a ${kind}`)
      }
    }
    // A plain {min} where en declines by number silently loses the plural
    // forms — unless the language has a single form anyway (ja, zh, …).
    const cardinalForms = new Intl.PluralRules(locale).resolvedOptions().pluralCategories.length
    for (const arg of expected.pluralArgs) {
      if (actual.args.has(arg) && !actual.pluralArgs.has(arg) && cardinalForms > 1) {
        report(locale, key, `{${arg}} is not declined: ${SOURCE_LOCALE} uses {${arg}, plural, …} and ${locale} has ${cardinalForms} plural forms`)
      }
    }
    for (const [arg, keys] of expected.selectKeys) {
      // A plain {role} would print the value from code.
      const actualKeys = actual.selectKeys.get(arg) ?? new Set<string>()
      for (const k of diff(keys, actualKeys)) report(locale, key, `{${arg}, select} is missing the "${k}" branch`)
    }
    for (const tag of diff(expected.tags, actual.tags)) report(locale, key, `missing tag <${tag}>`)
    for (const tag of diff(actual.tags, expected.tags)) report(locale, key, `unknown tag <${tag}>`)
  }
}

if (problems.length > 0) {
  console.error(`✗ ${problems.length} translation problem(s):`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log(`✓ ${routing.locales.join(', ')}: keys, ICU syntax, arguments, tags and plural categories in sync with ${SOURCE_LOCALE}`)
