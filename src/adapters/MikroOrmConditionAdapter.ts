import { FilterQuery } from '@mikro-orm/core'

import { Condition, ConditionGroup, ConditionItem } from '../builder'
import {
  BETWEEN_OPS,
  checkDialect,
  isConditionGroup,
  KNOWN_OPERATORS,
  mapFieldName,
  NULL_OPS,
  PATTERN_OPS,
  pruneEmptyGroups,
  SqlDialect,
  toMssqlLikePattern,
} from '../utils'

import { IConditionSerializer, ISerializationOptions } from './interfaces/IConditionAdapter'

// Runtime check for @mikro-orm/core availability
let mikroOrmAvailable = true
try {
  require.resolve('@mikro-orm/core')
} catch {
  mikroOrmAvailable = false
}

const MIKRO_STANDARD_OPS: Record<string, string> = {
  $ne: '$ne',
  $gt: '$gt',
  $gte: '$gte',
  $lt: '$lt',
  $lte: '$lte',
  $in: '$in',
  $nin: '$nin',
  $notin: '$nin',
}

function requireValue(field: string, op: string, value: unknown): void {
  if (!KNOWN_OPERATORS.has(op) || NULL_OPS.has(op)) {
    return
  }
  const values: unknown[] = Array.isArray(value) ? value : [value]
  if (values.includes(undefined)) {
    throw new Error(`field '${field}': operator ${op} needs a value, got undefined`)
  }
  if (BETWEEN_OPS.has(op) && !(Array.isArray(value) && value.length >= 2)) {
    throw new Error(`field '${field}': operator ${op} needs an array of two values`)
  }
}

function requireSafePattern(field: string, op: string, value: unknown, dialect?: SqlDialect): void {
  const negated = op === '$notlike' || op === '$notilike'
  if (negated && typeof value !== 'string') {
    throw new Error(`field '${field}': operator ${op} needs a string pattern`)
  }
  if (!PATTERN_OPS.has(op) || typeof value !== 'string' || !value.includes('\\')) {
    return
  }
  if (dialect === 'sqlite') {
    throw new Error(
      `field '${field}': operator ${op}: SQLite does not read '\\' in the pattern as an escape character through MikroORM, ` +
        'and the filter would select the wrong rows. Use the Knex or Kysely adapter for this condition.'
    )
  }
  if (negated && dialect === undefined) {
    throw new Error(
      `field '${field}': operator ${op}: the database may not read '\\' in the pattern as an escape character, ` +
        'and the negated filter would then match every row that is not NULL. ' +
        "Pass options.dialect ('postgres', 'mysql' or 'mssql'; SQLite is not supported)."
    )
  }
}

/**
 * Adapter to convert ConditionGroup or ConditionItem to MikroORM FilterQuery format
 */
export class MikroOrmConditionAdapter implements IConditionSerializer<FilterQuery<unknown>> {
  public constructor() {
    if (!mikroOrmAvailable) {
      throw new Error(
        'MikroOrmConditionAdapter requires the "@mikro-orm/core" package to be installed. ' +
          'Install it with: npm install @mikro-orm/core or pnpm add @mikro-orm/core'
      )
    }
  }

  /**
   * Convert a ConditionGroup or ConditionItem to MikroORM FilterQuery
   */
  // eslint-disable-next-line sonarjs/function-return-type -- FilterQuery<T> is itself a union type in MikroORM
  public serialize<T>(condition: Condition, options?: ISerializationOptions): FilterQuery<T> {
    checkDialect(options?.dialect)
    // Empty groups are a no-op by contract; prune them at any nesting level
    const pruned = pruneEmptyGroups(condition)
    let result = {} as FilterQuery<T>
    if (pruned && isConditionGroup(pruned)) {
      result = this.#convertGroup<T>(pruned, options)
    } else if (pruned) {
      result = this.#convertItem(pruned, options) as FilterQuery<T>
    }
    return result
  }

  // eslint-disable-next-line sonarjs/function-return-type -- FilterQuery<T> is itself a union type in MikroORM
  #convertGroup<T>(group: ConditionGroup, options?: ISerializationOptions): FilterQuery<T> {
    const isOr = group.$or !== undefined
    const conditions = (isOr ? group.$or : group.$and) ?? []
    const converted = conditions.map((cond) => this.serialize<T>(cond, options))

    let result: FilterQuery<T>
    if (converted.length === 1) {
      result = converted[0]
    } else if (isOr) {
      result = { $or: converted } as FilterQuery<T>
    } else {
      result = { $and: converted } as FilterQuery<T>
    }
    return result
  }

  #convertItem(item: ConditionItem, options?: ISerializationOptions): Record<string, unknown> {
    const field = mapFieldName(item.field, options)
    const at = (expr: unknown): Record<string, unknown> => ({ [field]: expr })
    const { op } = item
    const value: unknown = 'value' in item ? item.value : undefined
    requireValue(item.field, op, value)
    requireSafePattern(item.field, op, value, options?.dialect)

    const mikroOp = MIKRO_STANDARD_OPS[op]
    if (mikroOp) {
      return at({ [mikroOp]: value })
    }

    if (PATTERN_OPS.has(op)) {
      return this.#convertPattern(at, op, value, options?.dialect)
    }

    return this.#convertSpecialItem(at, op, value)
  }

  #convertPattern(at: (expr: unknown) => Record<string, unknown>, op: string, value: unknown, dialect?: SqlDialect): Record<string, unknown> {
    const insensitive = op === '$ilike' || op === '$notilike'
    const likeOp = insensitive && (dialect === undefined || dialect === 'postgres') ? '$ilike' : '$like'
    const pattern = dialect === 'mssql' && typeof value === 'string' ? toMssqlLikePattern(value) : value
    const filter = at({ [likeOp]: pattern })
    // MikroORM rejects $not inside a property filter ("The operator "not" is not permitted"),
    // so the negation wraps the whole filter instead
    return op === '$notlike' || op === '$notilike' ? { $not: filter } : filter
  }

  #convertSpecialItem(at: (expr: unknown) => Record<string, unknown>, op: string, value: unknown): Record<string, unknown> {
    switch (op) {
      case '$eq':
        return at(value)
      case '$between': {
        const [min, max] = value as [unknown, unknown]
        return at({ $gte: min, $lte: max })
      }
      case '$notbetween': {
        const [min, max] = value as [unknown, unknown]
        return { $or: [at({ $lt: min }), at({ $gt: max })] }
      }
      case '$isnull':
        return at(null)
      case '$notnull':
        return at({ $ne: null })
      default:
        throw new Error(`Unsupported operator: ${op}`)
    }
  }
}
