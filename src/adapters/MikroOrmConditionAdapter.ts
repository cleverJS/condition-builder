import type { FilterQuery } from '@mikro-orm/core'

import { Condition, ConditionGroup, ConditionItem } from '../builder'
import {
  completeLikePattern,
  isConditionGroup,
  ISqlAdapterOptions,
  likeOperator,
  mapFieldName,
  PATTERN_OPS,
  quote,
  requireDialect,
  SqlDialect,
  toMssqlLikePattern,
  validateAndPrune,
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

/**
 * Adapter to convert ConditionGroup or ConditionItem to MikroORM FilterQuery format
 */
export class MikroOrmConditionAdapter implements IConditionSerializer<FilterQuery<unknown>> {
  readonly #dialect: SqlDialect

  public constructor(options: ISqlAdapterOptions) {
    if (!mikroOrmAvailable) {
      throw new Error(
        'MikroOrmConditionAdapter requires the "@mikro-orm/core" package to be installed. ' +
          'Install it with: npm install @mikro-orm/core or pnpm add @mikro-orm/core'
      )
    }
    this.#dialect = requireDialect('MikroOrmConditionAdapter', options)
  }

  /**
   * Convert a ConditionGroup or ConditionItem to MikroORM FilterQuery
   */
  // eslint-disable-next-line sonarjs/function-return-type -- FilterQuery<T> is itself a union type in MikroORM
  public serialize<T>(condition: Condition, options?: ISerializationOptions): FilterQuery<T> {
    const checked = validateAndPrune(condition)
    return (checked ? this.#convert(checked, options) : {}) as FilterQuery<T>
  }

  #convert(condition: Condition, options?: ISerializationOptions): Record<string, unknown> {
    return isConditionGroup(condition) ? this.#convertGroup(condition, options) : this.#convertItem(condition, options)
  }

  #convertGroup(group: ConditionGroup, options?: ISerializationOptions): Record<string, unknown> {
    const isOr = group.$or !== undefined
    const conditions = (isOr ? group.$or : group.$and) ?? []
    const converted = conditions.map((child) => this.#convert(child, options))

    if (converted.length === 1) {
      return converted[0]
    }
    return isOr ? { $or: converted } : { $and: converted }
  }

  #convertItem(item: ConditionItem, options?: ISerializationOptions): Record<string, unknown> {
    const field = mapFieldName(item.field, options)
    const at = (expr: unknown): Record<string, unknown> => ({ [field]: expr })
    const { op } = item
    const value: unknown = 'value' in item ? item.value : undefined

    const mikroOp = MIKRO_STANDARD_OPS[op]
    if (mikroOp) {
      return at({ [mikroOp]: value })
    }

    if (PATTERN_OPS.has(op)) {
      return this.#convertPattern(at, item.field, op, value as string)
    }

    return this.#convertSpecialItem(at, op, value)
  }

  #convertPattern(at: (expr: unknown) => Record<string, unknown>, field: string, op: string, value: string): Record<string, unknown> {
    const { negated, like } = likeOperator(op, this.#dialect)
    if (this.#dialect === 'sqlite' && value.includes('\\')) {
      throw new Error(
        `field ${quote(field)}: operator ${op}: SQLite does not read '\\' in the pattern as an escape character through MikroORM, ` +
          'and the filter would select the wrong rows. Use the Knex or Kysely adapter for this condition.'
      )
    }
    const pattern = this.#dialect === 'mssql' ? toMssqlLikePattern(value) : completeLikePattern(value)
    const filter = at({ [`$${like}`]: pattern })
    // MikroORM rejects $not inside a property filter ("The operator "not" is not permitted"),
    // so the negation wraps the whole filter instead
    return negated ? { $not: filter } : filter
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
