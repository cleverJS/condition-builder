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
