import { Condition, ConditionGroup, Range, SimpleValue } from '../builder/interfaces/types'

/** A key that holds `undefined` counts as absent. */
export function isConditionGroup(condition: Condition): condition is ConditionGroup {
  const { $and, $or } = condition as ConditionGroup
  return $and !== undefined || $or !== undefined
}

export function isSimpleValue(value: unknown): value is SimpleValue {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value instanceof Date
}

export function isComparisonValue(value: unknown): value is Exclude<SimpleValue, boolean | null> {
  return typeof value === 'string' || typeof value === 'number' || value instanceof Date
}

export function isRangeValue(value: unknown): value is Range {
  return typeof value === 'string' || typeof value === 'number' || value instanceof Date
}

/**
 * NaN, an infinity and an invalid Date. In a query each database treats them in its own way: MySQL reads `Infinity` as the
 * name of a column. JSON turns them into null, and a stored condition would then mean IS NULL.
 */
export function isUnusableValue(value: unknown): value is number | Date {
  if (typeof value === 'number') {
    return !Number.isFinite(value)
  }
  // Not instanceof: a Proxy of a Date passes that, and its getTime() throws a TypeError
  return Object.prototype.toString.call(value) === '[object Date]' && Number.isNaN((value as Date).getTime())
}
