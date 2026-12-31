import { expect, it } from 'vitest'

import { escapeLikeValue } from '../src'
import { toMssqlLikePattern } from '../src/utils'

it.each([
  ['a\\_b', 'a[_]b'],
  ['100\\%', '100[%]'],
  ['\\[a-z]', '[[]a-z]'],
  ['C:\\\\dir', 'C:\\dir'],
  ['\\\\%', '\\%'],
  ['\\\\\\%', '\\[%]'],
  ['\\x', 'x'],
  ['%a_b[c-d]%', '%a_b[c-d]%'],
  ['trailing\\', 'trailing\\'],
  ['line\\\nbreak', 'line\nbreak'],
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
  const chars = ['a', '%', '_', '[', ']', '\\', '^', '-']
  const texts = chars.flatMap((a) => chars.flatMap((b) => chars.flatMap((c) => chars.map((d) => a + b + c + d))))
  const literal = (text: string): string => text.replace(/[%_[]/g, '[$&]')
  for (const text of texts) {
    expect(toMssqlLikePattern(`%${escapeLikeValue(text)}%`)).toBe(`%${literal(text)}%`)
  }
})

it('escapeLikeValue escapes the wildcards, the escape character and an opening bracket', () => {
  expect(escapeLikeValue('[a]_50%\\')).toBe('\\[a]\\_50\\%\\\\')
  expect(escapeLikeValue('x]y^-')).toBe('x]y^-')
})
