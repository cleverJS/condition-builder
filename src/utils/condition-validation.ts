import { Condition, ConditionGroup, ConditionItem } from '../builder/interfaces/types'

import { ConditionInputError, ErrorClass } from './condition-input-error'
import { ARRAY_OPS, BASIC_OPS, BETWEEN_OPS, COMPARISON_OPS, KNOWN_OPERATORS, NULL_OPS, PATTERN_OPS } from './operator-sets'
import { isConditionGroup, isRangeValue, isSimpleValue, isUnusableValue } from './type-guards'

export const MAX_NESTING_DEPTH = 50
const MAX_REPEATED_TEXT = 1000

export { ARRAY_OPS, BASIC_OPS, BETWEEN_OPS, COMPARISON_OPS, KNOWN_OPERATORS, NULL_OPS, PATTERN_OPS }

/**
 * Normalize an operator to its canonical form: lowercase with a `$` prefix
 * (e.g. 'EQ' -> '$eq', '$ILIKE' -> '$ilike'). Does not check that the result is known.
 */
export function normalizeOperator(op: string): string {
  const lower = op.toLowerCase()
  return lower.startsWith('$') ? lower : `$${lower}`
}

/**
 * Validate a single ConditionItem. Data may hold two values that the fluent FieldBuilder API refuses:
 * - an empty array for $in/$notin: deserialized input (e.g. an empty multi-select filter)
 *   legitimately produces it, and adapters serialize it as always-false (or always-true for $notin)
 * - null for $eq/$ne: stored conditions hold it, and adapters serialize it as IS NULL/IS NOT NULL
 */
export function validateConditionItem(item: unknown, path = 'condition'): asserts item is ConditionItem {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    throw new ConditionInputError(`${path}: a condition item must be an object, got ${describe(item)}`)
  }
  refuseItemWithGroup(item, path)

  const { field, op } = item as { field?: unknown; op?: unknown }
  validateFieldName(field, path)
  const at = `${path} (field ${quote(field)})`
  if (typeof op !== 'string' || !KNOWN_OPERATORS.has(op)) {
    throw new ConditionInputError(`${at}: unknown operator ${describe(op)}`)
  }

  const value = (item as { value?: unknown }).value
  validateOperatorValue(op, value, at)
}

/**
 * Knex writes `*` without quotes. MikroORM reads `$exists`, `$some`, `$none` and `$every` as its operators, and version 7
 * drops a condition on `__proto__`. The MySQL drivers that use sqlstring put values also into a `?` inside a quoted name,
 * so a value could go on as SQL.
 */
export function validateFieldName(field: unknown, path: string, errorClass: ErrorClass = ConditionInputError): asserts field is string {
  if (typeof field !== 'string' || field.trim().length === 0) {
    throw new errorClass(`${path}: 'field' must be a non-empty string, got ${describe(field)}`)
  }
  if (field.startsWith('$') || /[*?]/.test(field) || field === '__proto__') {
    throw new errorClass(`${path} (field ${quote(field)}): a field name must not start with '$', contain '*' or '?', or be '__proto__'`)
  }
}

/**
 * Validate a whole Condition tree: groups must contain exactly one of $and/$or
 * holding an array, and every leaf must be a valid ConditionItem.
 */
export function validateCondition(condition: unknown, path = 'condition'): asserts condition is Condition {
  checkDepth(condition)
  validateNode(condition, path)
}

/** Comes before all code that walks or clones a tree, because there a deep one overflows the stack. */
export function checkDepth(condition: unknown, levelsLeft = MAX_NESTING_DEPTH): void {
  const { $and, $or } = (condition ?? {}) as ConditionGroup
  for (const children of [$and, $or]) {
    if (Array.isArray(children)) {
      requireLevel(levelsLeft)
      children.forEach((child) => checkDepth(child, levelsLeft - 1))
    }
  }
}

export function requireLevel(levelsLeft: number, max = MAX_NESTING_DEPTH, errorClass: ErrorClass = ConditionInputError): void {
  if (levelsLeft < 1) {
    throw new errorClass(`Maximum nesting depth of ${max} exceeded`)
  }
}

function validateNode(condition: unknown, path: string): void {
  if (condition === null || typeof condition !== 'object' || Array.isArray(condition)) {
    throw new ConditionInputError(`${path}: a condition must be an object, got ${describe(condition)}`)
  }

  if (isConditionGroup(condition)) {
    validateGroup(condition, path)
  } else {
    validateConditionItem(condition, path)
  }
}

function validateGroup(group: ConditionGroup, path: string): void {
  refuseItemWithGroup(group, path)
  if (group.$and !== undefined && group.$or !== undefined) {
    throw new ConditionInputError(`${path}: a condition group must contain either '$and' or '$or', not both`)
  }

  const key = group.$and !== undefined ? '$and' : '$or'
  const children: unknown = group[key]
  if (!Array.isArray(children)) {
    throw new ConditionInputError(`${path}.${key} must be an array, got ${describe(children)}`)
  }
  // forEach() skips the holes of a list, and pruneEmptyGroups() then drops them
  for (const [index, child] of children.entries()) {
    validateNode(child, `${path}.${key}[${index}]`)
  }
}

/** Code that checks only `field` would not see the group in the same object, and the group would run. */
function refuseItemWithGroup(condition: object, path: string): void {
  const { field, op } = condition as { field?: unknown; op?: unknown }
  if (isConditionGroup(condition) && (field ?? op ?? null) !== null) {
    const at = typeof field === 'string' ? `${path} (field ${quote(field)})` : path
    throw new ConditionInputError(`${at}: a condition item must not contain '$and' or '$or'`)
  }
}

/**
 * The first step of every serializer. Returns null when nothing constrains the query.
 * An adapter that returns an applier calls it twice: in serialize(), so that the error comes early,
 * and in the applier, because the caller can change the condition in between.
 */
export function validateAndPrune(condition: Condition): Condition | null {
  validateCondition(condition)
  return pruneEmptyGroups(condition)
}

/**
 * Remove empty groups from a condition tree. An empty group is a no-op by contract:
 * it does not constrain the query. Returns null when the whole tree is empty: a query
 * with such a condition selects every row. Never mutates the input.
 */
export function pruneEmptyGroups(condition: Condition): Condition | null {
  if (!isConditionGroup(condition)) {
    return condition
  }

  if (condition.$and !== undefined && condition.$or !== undefined) {
    throw new ConditionInputError("A condition group must contain either '$and' or '$or', not both")
  }

  const key = condition.$and !== undefined ? '$and' : '$or'
  const children = condition[key] ?? []
  const pruned = children.map(pruneEmptyGroups).filter((child): child is Condition => child !== null)

  if (pruned.length === 0) {
    return null
  }

  return { [key]: pruned }
}

/**
 * Bring every operator in a condition tree to canonical form in place
 * (e.g. '$EQ' -> '$eq', 'like' -> '$like'). Tolerates malformed trees so it can
 * run before validation. Call only on trees you own (a fresh deep clone).
 */
export function normalizeConditionOperators(condition: unknown): void {
  if (condition === null || typeof condition !== 'object' || Array.isArray(condition)) {
    return
  }
  const group = condition as ConditionGroup
  const children = group.$and ?? group.$or
  if (Array.isArray(children)) {
    children.forEach(normalizeConditionOperators)
    return
  }
  const item = condition as { op?: unknown }
  if (typeof item.op === 'string') {
    item.op = normalizeOperator(item.op)
  }
}

const VALUE_RULES: Array<{ ops: ReadonlySet<string>; valid: (value: unknown) => boolean; requirement: string }> = [
  {
    ops: ARRAY_OPS,
    // every() skips the holes of a list such as [1, , 2], includes() does not
    valid: (value) => Array.isArray(value) && !value.includes(undefined) && value.every((v) => typeof v === 'string' || typeof v === 'number'),
    requirement: 'an array of strings or numbers',
  },
  {
    ops: BETWEEN_OPS,
    valid: (value) => Array.isArray(value) && value.length === 2 && isRangeValue(value[0]) && isRangeValue(value[1]),
    requirement: 'a tuple/array of two values [start, end], each being string|number|Date',
  },
  { ops: PATTERN_OPS, valid: (value) => typeof value === 'string', requirement: 'a string value' },
  { ops: COMPARISON_OPS, valid: isRangeValue, requirement: 'a comparable value (string|number|Date)' },
  { ops: BASIC_OPS, valid: isSimpleValue, requirement: 'a simple value (string|number|Date|boolean|null)' },
]

/** Where a test stands in the filter of a client, and the operator as the client wrote it: a filter has 'eq' where the condition has $eq. */
export interface IFilterPlace {
  path: string
  operator: string
}

/** @param at - The start of the error text. For a filter of a client, an `IFilterPlace`: its error must not show the inside of a condition */
export function validateOperatorValue(op: string, value: unknown, at: string | IFilterPlace, errorClass: ErrorClass = ConditionInputError): void {
  const { path, operator } = typeof at === 'string' ? { path: at, operator: op } : at
  if (NULL_OPS.has(op)) {
    if (value !== undefined) {
      throw new errorClass(`${path}: ${operator} does not accept a value`)
    }
    return
  }

  if (value === undefined) {
    throw new errorClass(`${path}: value is required for operator ${operator}`)
  }

  const rule = VALUE_RULES.find(({ ops }) => ops.has(op))
  if (rule && !rule.valid(value)) {
    throw new errorClass(`${path}: ${operator} requires ${rule.requirement}`)
  }

  const unusable = (Array.isArray(value) ? (value as unknown[]) : [value]).find(isUnusableValue)
  if (unusable !== undefined) {
    throw new errorClass(`${path}: ${operator} requires finite numbers and valid dates, got ${String(unusable)}`)
  }
}

/**
 * A text that can come from a client, as an error repeats it. Repeated in full, one of a megabyte would fill the answer
 * and the log. The quotes are written here, so that the length of a text that was cut stands behind them.
 */
export function quote(text: string, mark: "'" | '' = "'"): string {
  if (text.length <= MAX_REPEATED_TEXT) {
    return `${mark}${text}${mark}`
  }
  return `${mark}${text.slice(0, MAX_REPEATED_TEXT)}…${mark} (${text.length} characters)`
}

export function describe(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  switch (typeof value) {
    case 'object':
      return 'an object'
    case 'function':
      return 'a function'
    case 'string':
      return `${quote(value)} (string)`
    default:
      // eslint-disable-next-line @typescript-eslint/no-base-to-string -- only primitives remain after the object/function branches
      return `${quote(String(value))} (${typeof value})`
  }
}
