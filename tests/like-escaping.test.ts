import { describe, expect, it } from 'vitest'

import { ConditionBuilder, escapeLikeValue } from '../src'
import { completeLikePattern, toMssqlLikePattern } from '../src/utils'

import { forKnex, forKysely, forMikroOrm } from './support/adapters'

const CHARS = ['a', '%', '_', '[', ']', '\\', '^', '-', '\n']
const TEXTS = CHARS.flatMap((a) => CHARS.flatMap((b) => CHARS.flatMap((c) => CHARS.map((d) => a + b + c + d))))

describe('a pattern whose last backslash escapes nothing', () => {
  it.each([
    ['\\', '\\\\'],
    ['%dir\\', '%dir\\\\'],
    ['%dir\\\\\\', '%dir\\\\\\\\'],
    ['50\\%\\', '50\\%\\\\'],
    ['line\n\\', 'line\n\\\\'],
  ])('%j becomes %j', (pattern, expected) => {
    expect(completeLikePattern(pattern)).toBe(expected)
  })

  it.each(['', '%', '%50\\%%', '%50\\%', '%dir\\\\', '\\\\\\\\', 'dir\\\\%', 'line\\\n', '\\😀'])('the finished %j stays', (pattern) => {
    expect(completeLikePattern(pattern)).toBe(pattern)
  })

  it('a text that escapeLikeValue wrote is always finished', () => {
    for (const text of TEXTS) {
      expect(completeLikePattern(escapeLikeValue(text))).toBe(escapeLikeValue(text))
    }
  })

  it('toMssqlLikePattern reads it as the finished pattern', () => {
    const read = (pattern: string): string => {
      try {
        return toMssqlLikePattern(pattern)
      } catch (error) {
        return (error as Error).message
      }
    }
    for (const text of TEXTS) {
      expect(read(text), text).toBe(read(completeLikePattern(text)))
    }
  })

  it('the condition keeps it as it was written, also after a query was built from it', () => {
    const condition = ConditionBuilder.create().where('name').like('%dir\\').build()
    forKnex('postgres', condition)
    forKysely('postgres', condition)
    forMikroOrm('postgres', condition)
    expect(condition).toEqual({ field: 'name', op: '$like', value: '%dir\\' })
    expect(ConditionBuilder.from(condition).build()).toEqual(condition)
  })
})

it.each([
  ['a\\_b', 'a[_]b'],
  ['100\\%', '100[%]'],
  ['\\[a-z]', '[[]a-z]'],
  ['C:\\\\dir', 'C:[\\]dir'],
  ['\\\\%', '[\\]%'],
  ['\\\\\\%', '[\\][%]'],
  ['\\x', 'x'],
  ['%a_b[c-d]%', '%a_b[c-d]%'],
  ['trailing\\', 'trailing[\\]'],
  ['line\\\nbreak', 'line\nbreak'],
  ['line\\\\\nbreak', 'line[\\]\nbreak'],
  ['[a-z]\\_[^b]', '[a-z][_][^b]'],
  ['\\[a\\_]', '[[]a[_]]'],
  ['[]\\_', '[][_]'],
  ['a_[b', 'a_[b'],
])('toMssqlLikePattern rewrites %j to %j', (pattern, expected) => {
  expect(toMssqlLikePattern(pattern)).toBe(expected)
})

it.each(['[\\^b]%', '[\\_]%', '[\\]_]%', '%[\\%\\_]%', '[a]x[b\\_]', '[\\_', '[a\\[b', '[a\\'])(
  'toMssqlLikePattern refuses the escape inside the character class of %j',
  (pattern) => {
    expect(() => toMssqlLikePattern(pattern)).toThrow(/backslash escape inside a character class/)
  }
)

it('toMssqlLikePattern accepts every combination of special characters that escapeLikeValue wrote', () => {
  const literal = (text: string): string => text.replace(/[%_[\\]/g, '[$&]')
  for (const text of TEXTS) {
    expect(toMssqlLikePattern(`%${escapeLikeValue(text)}%`)).toBe(`%${literal(text)}%`)
  }
})

it('escapeLikeValue escapes the wildcards, the escape character and an opening bracket', () => {
  expect(escapeLikeValue('[a]_50%\\')).toBe('\\[a]\\_50\\%\\\\')
  expect(escapeLikeValue('x]y^-')).toBe('x]y^-')
})
