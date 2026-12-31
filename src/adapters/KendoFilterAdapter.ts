import { Condition, ConditionBuilder, ConditionGroup } from '../builder'
import { SimpleValue } from '../builder/interfaces/types'
import { ConditionInputError, describe, escapeLikeValue, fieldResolver, MAX_NESTING_DEPTH, requireLevel, validateCondition } from '../utils'

import { IConditionDeserializer, IDeserializationOptions } from './interfaces/IConditionAdapter'

/**
 * Kendo UI DataSource filter format
 * @see https://docs.telerik.com/kendo-ui/api/javascript/data/datasource/configuration/filter
 */
export interface IKendoItem {
  field: string
  operator: KendoOperator
  value: any
}

export interface IKendoGroup {
  logic: 'and' | 'or'
  filters: Array<IKendoItem | IKendoGroup>
}

export type KendoFilter = IKendoItem | IKendoGroup

export enum EKendoOperator {
  EQ = 'eq',
  NEQ = 'neq',
  ISNULL = 'isnull',
  ISNOTNULL = 'isnotnull',
  LT = 'lt',
  LTE = 'lte',
  GT = 'gt',
  GTE = 'gte',
  STARTSWITH = 'startswith',
  ENDSWITH = 'endswith',
  CONTAINS = 'contains',
  IN = 'in',
  ISEMPTY = 'isempty',
  ISNULLOREMPTY = 'isnullorempty',
  ISNOTEMPTY = 'isnotempty',
  ISNOTNULLOREMPTY = 'isnotnullorempty',
  DOESNOTSTARTWITH = 'doesnotstartwith',
  DOESNOTCONTAIN = 'doesnotcontain',
  DOESNOTENDWITH = 'doesnotendwith',
}

/**
 * Kendo UI filter operators
 */
export type KendoOperator =
  | 'eq' // Equal to
  | 'neq' // Not equal to
  | 'lt' // Less than
  | 'lte' // Less than or equal to
  | 'gt' // Greater than
  | 'gte' // Greater than or equal to
  | 'startswith' // Starts with
  | 'endswith' // Ends with
  | 'contains' // Contains
  | 'doesnotcontain' // Does not contain
  | 'doesnotstartwith' // Does not start with
  | 'doesnotendwith' // Does not end with
  | 'isempty' // Is empty
  | 'isnotempty' // Is not empty
  | 'isnull' // Is null
  | 'isnotnull' // Is not null
  | 'isnullorempty' // Is null or empty
  | 'isnotnullorempty' // Is not null or empty
  | 'in' // In array

type KendoConverter = (field: string, value: unknown) => Condition

/** One reading of a filter. `valuesLeft` counts down. */
interface IReading {
  nameOf: (clientName: string) => string
  maxDepth: number
  maxValues: number
  valuesLeft: number
}

function escapedText(operator: KendoOperator, field: string, value: unknown): string {
  if (value === undefined || typeof value === 'object') {
    throw new ConditionInputError(`Kendo '${operator}' filter for field '${field}' requires a value (string|number|boolean)`)
  }
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the check above leaves no object
  return escapeLikeValue(String(value))
}

const KENDO_CONVERTERS: Record<string, KendoConverter> = {
  eq: (field, value) => (value === null ? { field, op: '$isnull' } : { field, op: '$eq', value: value as SimpleValue }),
  neq: (field, value) => (value === null ? { field, op: '$notnull' } : { field, op: '$ne', value: value as SimpleValue }),
  gt: (field, value) => ({ field, op: '$gt', value: value as SimpleValue }),
  gte: (field, value) => ({ field, op: '$gte', value: value as SimpleValue }),
  lt: (field, value) => ({ field, op: '$lt', value: value as SimpleValue }),
  lte: (field, value) => ({ field, op: '$lte', value: value as SimpleValue }),
  in: (field, value) => {
    // Client-controlled input: validate here so garbage fails with a clear
    // message instead of producing a malformed condition
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' || typeof v === 'number')) {
      throw new ConditionInputError(`Kendo 'in' filter for field '${field}' requires an array of strings or numbers`)
    }
    return { field, op: '$in', value }
  },
  // Negated pattern operators use $notilike so that an operator and its
  // negation stay case-insensitive symmetrically
  contains: (field, value) => ({ field, op: '$ilike', value: `%${escapedText('contains', field, value)}%` }),
  doesnotcontain: (field, value) => ({ field, op: '$notilike', value: `%${escapedText('doesnotcontain', field, value)}%` }),
  startswith: (field, value) => ({ field, op: '$ilike', value: `${escapedText('startswith', field, value)}%` }),
  endswith: (field, value) => ({ field, op: '$ilike', value: `%${escapedText('endswith', field, value)}` }),
  doesnotstartwith: (field, value) => ({ field, op: '$notilike', value: `${escapedText('doesnotstartwith', field, value)}%` }),
  doesnotendwith: (field, value) => ({ field, op: '$notilike', value: `%${escapedText('doesnotendwith', field, value)}` }),
  isnull: (field) => ({ field, op: '$isnull' }),
  isnotnull: (field) => ({ field, op: '$notnull' }),
  isempty: (field) => ({ field, op: '$eq', value: '' }),
  isnotempty: (field) => ({ field, op: '$ne', value: '' }),
  isnullorempty: (field) =>
    ({
      $or: [
        { field, op: '$isnull' },
        { field, op: '$eq', value: '' },
      ],
    }) as ConditionGroup,
  isnotnullorempty: (field) =>
    ({
      $and: [
        { field, op: '$notnull' },
        { field, op: '$ne', value: '' },
      ],
    }) as ConditionGroup,
}

function readLimit(name: string, value: number | undefined, max: number): number {
  if (value !== undefined && !(Number.isInteger(value) && value >= 1 && value <= max)) {
    throw new Error(`Option '${name}' must be a whole number from 1 to ${max}, got ${describe(value)}`)
  }
  return value ?? max
}

/** A filter without a value counts too: thousands of them are also too much for a query. */
function countValues(condition: Condition): number {
  return 'value' in condition && Array.isArray(condition.value) ? Math.max(condition.value.length, 1) : 1
}

/**
 * Adapter to convert Kendo UI DataSource filter to ConditionGroup
 *
 * Converts Kendo UI filter format to the internal ConditionGroup format.
 * Supports both simple filters and composite filters with nested logic.
 *
 * @example
 * const adapter = new KendoFilterAdapter()
 * const kendoFilter = {
 *   logic: 'and',
 *   filters: [
 *     { field: 'name', operator: 'eq', value: 'John' },
 *     { field: 'age', operator: 'gt', value: 25 }
 *   ]
 * }
 * const builder = adapter.deserialize(kendoFilter, { fields: ['name', 'age'] })
 */
export class KendoFilterAdapter implements IConditionDeserializer<KendoFilter> {
  /**
   * Convert Kendo filter to ConditionBuilder
   * @param filter - The Kendo filter to deserialize
   * @param options - The fields that the client may send, and the limits for its filter
   */
  public deserialize(filter: KendoFilter, options: IDeserializationOptions): ConditionBuilder {
    const resolve = fieldResolver(options)
    const maxDepth = readLimit('maxDepth', options.maxDepth, MAX_NESTING_DEPTH)
    const maxValues = readLimit('maxValues', options.maxValues, Number.MAX_SAFE_INTEGER)
    const read = (nameOf: IReading['nameOf']): Condition => this.#convert(filter, { nameOf, maxDepth, maxValues, valuesLeft: maxValues }, maxDepth)

    // An error of this check names the field as the client sent it. After the renaming it would show an internal name
    validateCondition(read((clientName) => clientName))
    return ConditionBuilder.from(read(resolve))
  }

  #convert(filter: KendoFilter | null, reading: IReading, levelsLeft: number): Condition {
    if (!filter) {
      throw new ConditionInputError(`Kendo filter must be an object, got ${describe(filter)}`)
    }
    return this.#isCompositeFilter(filter) ? this.#convertCompositeFilter(filter, reading, levelsLeft) : this.#convertSimpleFilter(filter, reading)
  }

  #isCompositeFilter(filter: KendoFilter): filter is IKendoGroup {
    const { field, operator, logic, filters } = filter as Partial<IKendoItem & IKendoGroup>
    const isItem = (field ?? operator ?? null) !== null
    const hasLogic = (logic ?? null) !== null
    const hasFilters = (filters ?? null) !== null
    if (isItem && hasLogic && hasFilters) {
      const which = typeof field === 'string' ? `for field '${field}'` : "with 'field' or 'operator'"
      throw new ConditionInputError(`Kendo filter ${which} must not contain 'logic' and 'filters'`)
    }
    return !isItem && (hasLogic || hasFilters)
  }

  #convertCompositeFilter(filter: IKendoGroup, reading: IReading, levelsLeft: number): ConditionGroup {
    requireLevel(levelsLeft, reading.maxDepth)
    if (!Array.isArray(filter.filters)) {
      throw new ConditionInputError("Kendo composite filter requires 'filters' to be an array")
    }
    if (filter.logic !== 'and' && filter.logic !== 'or') {
      throw new ConditionInputError(`Kendo composite filter requires 'logic' to be 'and' or 'or', got ${describe(filter.logic)}`)
    }
    const conditions = filter.filters.map((f) => this.#convert(f, reading, levelsLeft - 1))

    if (filter.logic === 'and') {
      return { $and: conditions }
    } else {
      return { $or: conditions }
    }
  }

  #convertSimpleFilter(filter: IKendoItem, reading: IReading): Condition {
    if (typeof filter.field !== 'string' || filter.field.trim().length === 0) {
      throw new ConditionInputError("Kendo filter requires 'field' to be a non-empty string")
    }
    if (typeof filter.operator !== 'string') {
      throw new ConditionInputError(`Kendo filter for field '${filter.field}' requires 'operator' to be a string`)
    }

    const operator = filter.operator.toLowerCase()
    if (!Object.hasOwn(KENDO_CONVERTERS, operator)) {
      throw new ConditionInputError(`Unsupported Kendo operator: ${filter.operator} (field '${filter.field}')`)
    }

    const condition = KENDO_CONVERTERS[operator](reading.nameOf(filter.field), filter.value)
    reading.valuesLeft -= countValues(condition)
    if (reading.valuesLeft < 0) {
      throw new ConditionInputError(
        `Kendo filter has more than ${reading.maxValues} values, a test without a value counted as one (field '${filter.field}')`
      )
    }
    return condition
  }
}
