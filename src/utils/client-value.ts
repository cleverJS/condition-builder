import { FieldType } from '../adapters/interfaces/IConditionAdapter'

import { ConditionInputError } from './condition-input-error'
import { describe } from './condition-validation'

const PLAIN_NUMBER = /^-?\d+$|^-?\d+\.\d+$/
const DAY = /^\d{4}-\d\d-\d\d$/
const CLOCK = /^T\d\d:\d\d$|^T\d\d:\d\d:\d\d$|^T\d\d:\d\d:\d\d\.\d{1,9}$/
const ZONE = /Z$|[+-]\d\d:\d\d$/
/** What `integer` and `int` hold on PostgreSQL, SQL Server and MySQL. */
const MIN_INTEGER = -(2 ** 31)
const MAX_INTEGER = 2 ** 31 - 1
const MIN_BIGINT = -(2n ** 63n)
const MAX_BIGINT = 2n ** 63n - 1n
/** No more digits than the largest `bigint` has, so a text of a million digits is not calculated. */
const DIGITS = /^-?\d{1,19}$/
/** The driver of SQL Server takes no Date outside these years, and PostgreSQL has no year 0000. An offset can lead into the year 10000. */
const FIRST_YEAR = 1753
const LAST_YEAR = 9999

interface IValueReader {
  wanted: string
  /** Gives undefined for a value that the type does not take. */
  read: (value: unknown) => unknown
}

const READERS: ReadonlyMap<FieldType, IValueReader> = new Map<FieldType, IValueReader>([
  ['number', { wanted: `a finite number, also as text such as '15' or '-1.5', up to ${Number.MAX_SAFE_INTEGER}`, read: readNumber }],
  ['integer', { wanted: `a whole number from ${MIN_INTEGER} to ${MAX_INTEGER}, also as text such as '15'`, read: readInteger }],
  [
    'bigint',
    { wanted: `a whole number from ${MIN_BIGINT} to ${MAX_BIGINT}, and as text where it is beyond ${Number.MAX_SAFE_INTEGER}`, read: readBigint },
  ],
  ['boolean', { wanted: 'true or false, also as text', read: readBoolean }],
  [
    'date',
    {
      wanted: `a day such as '2026-03-01', or a moment with its time zone such as '2026-03-01T10:30:00Z', from ${FIRST_YEAR} to ${LAST_YEAR}`,
      read: readDate,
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
    refuseNul(value, place)
    return readText(value, type)
  }
  const result = reader.read(value)
  if (result === undefined) {
    throw new ConditionInputError(`${place} requires ${reader.wanted}, got ${describe(value)}`)
  }
  return result
}

/** PostgreSQL takes no text with this character. The rule is one for all databases, so that a filter means the same on each. */
export function refuseNul(value: unknown, place: string): void {
  if (typeof value === 'string' && value.includes('\0')) {
    throw new ConditionInputError(`${place} takes no text with the character NUL`)
  }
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

function readInteger(value: unknown): number | undefined {
  const number = readNumber(value)
  return number !== undefined && Number.isInteger(number) && number >= MIN_INTEGER && number <= MAX_INTEGER ? number : undefined
}

/** Gives a text: a number beyond 2^53 is not exact, and a condition holds no `bigint` of JavaScript. */
function readBigint(value: unknown): string | undefined {
  // A larger number was rounded before it arrived, and the filter would find another row
  const isWhole = typeof value === 'string' ? DIGITS.test(value) : Number.isSafeInteger(value)
  if (!isWhole) {
    return undefined
  }
  const number = BigInt(value as string | number)
  return number >= MIN_BIGINT && number <= MAX_BIGINT ? String(number) : undefined
}

function readBoolean(value: unknown): boolean | undefined {
  if (value === true || value === 'true') {
    return true
  }
  return value === false || value === 'false' ? false : undefined
}

/**
 * A moment becomes a Date, so the driver writes it by the same clock as the Date of a service. Knex and Kysely round it to 1/300
 * of a second for SQL Server. A day stays a text: written as a Date, it can move to the day before.
 */
function readDate(value: unknown): unknown {
  if (typeof value !== 'string') {
    return isMoment(value) ? value : undefined
  }
  const day = value.slice(0, 10)
  const time = value.slice(10)
  const hasShape = DAY.test(day) && (time === '' || (ZONE.test(time) && CLOCK.test(time.replace(ZONE, ''))))
  const moment = new Date(value)
  // A Date moves 31 February to March
  const isTaken = hasShape && isMoment(moment) && new Date(day).toISOString().startsWith(day)
  if (!isTaken) {
    return undefined
  }
  return time === '' ? value : moment
}

function isMoment(value: unknown): boolean {
  // The year of an invalid Date is NaN
  const year = value instanceof Date ? value.getUTCFullYear() : NaN
  return year >= FIRST_YEAR && year <= LAST_YEAR
}
