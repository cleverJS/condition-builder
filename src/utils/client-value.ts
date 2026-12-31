import { FieldType } from '../adapters/interfaces/IConditionAdapter'

import { ConditionInputError } from './condition-input-error'
import { describe } from './condition-validation'
import { isUnusableValue } from './type-guards'

const PLAIN_NUMBER = /^-?\d+$|^-?\d+\.\d+$/
const DAY = /^\d{4}-\d\d-\d\d$/
const CLOCK = /^T\d\d:\d\d$|^T\d\d:\d\d:\d\d$|^T\d\d:\d\d:\d\d\.\d{1,9}$/
const ZONE = /Z$|[+-]\d\d:\d\d$/

interface IValueReader {
  wanted: string
  /** Gives undefined for a value that the type does not take. */
  read: (value: unknown) => unknown
}

const READERS: ReadonlyMap<FieldType, IValueReader> = new Map<FieldType, IValueReader>([
  ['number', { wanted: `a finite number, also as text such as '15' or '-1.5', up to ${Number.MAX_SAFE_INTEGER}`, read: readNumber }],
  ['boolean', { wanted: 'true or false, also as text', read: readBoolean }],
  // Only a check. The value stays: the drivers write a Date in the time zone of the process, and some columns then miss it
  [
    'date',
    {
      wanted: "a date such as '2026-03-01' or '2026-03-01T10:30:00Z', for a day that exists",
      read: (value) => (isDate(value) ? value : undefined),
    },
  ],
])

export const FIELD_TYPES: readonly unknown[] = ['text', ...READERS.keys()]

const PLAIN_FORMAT = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 21 })

/** The digits of `String()` without an exponent: SQL Server does not read '5e-7' for a decimal column. */
export function writeNumber(value: number): string {
  // String() first: format(-0) gives '-0'. The types take a text from ES2023 on
  return PLAIN_FORMAT.format(String(value) as unknown as number)
}

/**
 * The value of a client for the condition. The client must not choose its type, so the server names it, or it is text.
 * `null` and a missing value pass: the check of the condition knows whether the operator takes them.
 * @param type - undefined for a field to which the server gave none
 * @param place - The start of the error text, such as `Field 'age'`
 */
export function readClientValue(type: FieldType | undefined, value: unknown, place: string): unknown {
  const reader = type && READERS.get(type)
  if (value === null || value === undefined || !reader) {
    return readText(value, type)
  }
  const result = reader.read(value)
  if (result === undefined) {
    throw new ConditionInputError(`${place} requires ${reader.wanted}, got ${describe(value)}`)
  }
  return result
}

/**
 * SQL Server compares a column of text with a number by converting the column, row by row, also in rows that another
 * condition excludes. So the answer would depend on rows that the caller may not see. MySQL does the same in an update and
 * a delete. A text is converted the other way: once, to the type of the column.
 * The rest stays as it is, and the check of the condition refuses it. As text, NaN and an object would pass.
 */
function readText(value: unknown, type: FieldType | undefined): unknown {
  if (typeof value === 'boolean') {
    // A flag column of all four databases reads '1' and '0'. The type 'text' says that the column holds words
    const [yes, no] = type === 'text' ? ['true', 'false'] : ['1', '0']
    return value ? yes : no
  }
  return Number.isFinite(value) ? writeNumber(value as number) : value
}

function readNumber(value: unknown): number | undefined {
  if (typeof value === 'string' && PLAIN_NUMBER.test(value)) {
    const number = Number(value)
    // JavaScript would change a larger one, and the filter would find another row
    return Math.abs(number) <= Number.MAX_SAFE_INTEGER ? number : undefined
  }
  return Number.isFinite(value) ? (value as number) : undefined
}

function readBoolean(value: unknown): boolean | undefined {
  if (value === true || value === 'true') {
    return true
  }
  return value === false || value === 'false' ? false : undefined
}

function isDate(value: unknown): boolean {
  if (typeof value !== 'string') {
    return value instanceof Date && !isUnusableValue(value)
  }
  const day = value.slice(0, 10)
  const time = value.slice(10)
  const hasShape = DAY.test(day) && (time === '' || CLOCK.test(time.replace(ZONE, '')))
  // Date.parse() knows the ranges, but it takes the hour 24, which SQL Server and MySQL refuse, and moves 31 February to March
  return hasShape && !Number.isNaN(Date.parse(value)) && !time.startsWith('T24') && new Date(day).toISOString().startsWith(day)
}
