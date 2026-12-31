import { ConditionItem, SqlDialect } from '../../src'

/**
 * Rows of ordinary columns, and which of them a condition selects. Written from
 * docs/building-conditions.md and docs/condition-format.md, not from the adapters or their SQL.
 */

export interface IRow {
  id: number
  name: string | null
  code: string | null
  qty: number | null
  active: boolean | null
  created: Date | null
}

export const day = (date: number): Date => new Date(Date.UTC(2026, 0, date, 12, 30))

export const ROWS: IRow[] = [
  { id: 1, name: 'a_b', code: 'aa', qty: 0, active: true, created: day(1) },
  { id: 2, name: 'axb', code: 'bb', qty: 5, active: false, created: day(2) },
  { id: 3, name: 'A_B', code: 'cc', qty: -5, active: null, created: day(3) },
  { id: 4, name: '100% sure', code: 'dd', qty: 10, active: true, created: day(4) },
  { id: 5, name: '100x sure', code: 'ee', qty: null, active: false, created: null },
  { id: 6, name: '[a]', code: null, qty: 10, active: true, created: day(6) },
  { id: 7, name: 'back\\slash', code: 'aa', qty: 7, active: true, created: day(7) },
  { id: 8, name: 'имя_файла', code: 'bb', qty: 8, active: true, created: day(8) },
  { id: 9, name: 'имяХфайла', code: 'cc', qty: 9, active: false, created: day(9) },
  { id: 10, name: null, code: 'dd', qty: 1, active: true, created: day(10) },
  { id: 11, name: '', code: 'ee', qty: 2, active: true, created: day(11) },
  { id: 12, name: 'x[^a-z]y', code: 'aa', qty: 3, active: true, created: day(12) },
  { id: 13, name: "it's ? :x $1", code: 'aa', qty: 4, active: true, created: day(13) },
  { id: 14, name: 'ends\\\\', code: 'cc', qty: 6, active: false, created: day(14) },
  { id: 15, name: 'dir\\\nnext', code: 'dd', qty: 11, active: true, created: day(15) },
  { id: 16, name: 'dir\\\r\nnext', code: 'dd', qty: 12, active: true, created: day(16) },
  { id: 17, name: 'dirnext', code: 'dd', qty: 13, active: true, created: day(17) },
]

/** The collation decides about letter case in LIKE, not the library: these are the defaults of the test servers. */
const LIKE_IGNORES_CASE: Record<SqlDialect, boolean> = { postgres: false, sqlite: true, mysql: true, mssql: true }

/** A backslash at the end that escapes nothing means a backslash. */
function likeMatches(text: string, pattern: string, ignoreCase: boolean): boolean {
  const source = pattern.replace(/\\([\s\S])|[\s\S]/g, (char, escaped?: string) => {
    if (escaped === undefined && char === '%') return '[\\s\\S]*'
    if (escaped === undefined && char === '_') return '[\\s\\S]'
    return (escaped ?? char).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  })
  return new RegExp(`^${source}$`, ignoreCase ? 'iu' : 'u').test(text)
}

const COMPARE: Record<string, (cell: any, value: any) => boolean> = {
  $eq: (cell, value) => cell === value,
  $ne: (cell, value) => cell !== value,
  $gt: (cell, value) => cell > value,
  $gte: (cell, value) => cell >= value,
  $lt: (cell, value) => cell < value,
  $lte: (cell, value) => cell <= value,
  $in: (cell, list) => list.includes(cell),
  $notin: (cell, list) => !list.includes(cell),
  $nin: (cell, list) => !list.includes(cell),
  $between: (cell, [min, max]) => cell >= min && cell <= max,
  $notbetween: (cell, [min, max]) => cell < min || cell > max,
}

export function selects(row: IRow, item: ConditionItem, dialect: SqlDialect): boolean {
  const { op } = item
  const cell = row[item.field as keyof IRow]
  const value: unknown = 'value' in item ? item.value : undefined
  if (op === '$isnull' || (op === '$eq' && value === null)) return cell === null
  if (op === '$notnull' || (op === '$ne' && value === null)) return cell !== null
  if (Array.isArray(value) && value.length === 0) return op !== '$in'
  // Comparing with NULL is unknown in SQL, also for the negated operators, and an unknown row is not selected
  if (cell === null) return false

  const likeIgnoresCase = LIKE_IGNORES_CASE[dialect]
  if (op === '$like' || op === '$ilike') return likeMatches(cell as string, value as string, op === '$ilike' || likeIgnoresCase)
  if (op === '$notlike' || op === '$notilike') return !likeMatches(cell as string, value as string, op === '$notilike' || likeIgnoresCase)

  const comparable = (v: unknown): unknown => (v instanceof Date ? v.getTime() : v)
  return COMPARE[op](comparable(cell), Array.isArray(value) ? value.map(comparable) : comparable(value))
}
