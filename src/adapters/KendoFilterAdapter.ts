import { Condition, ConditionBuilder, ConditionGroup } from '../builder'
import { SimpleValue, SimpleValueArray } from '../builder/interfaces/types'
import {
  ConditionInputError,
  describe,
  escapeLikeValue,
  fieldResolver,
  isConditionGroup,
  isUnusableValue,
  MAX_NESTING_DEPTH,
  quote,
  readClientValue,
  refuseNul,
  requireLevel,
  validateCondition,
  validateFieldName,
  validateOperatorValue,
  writeNumber,
} from '../utils'

import { FieldType, IConditionDeserializer, IDeserializationLimits, IDeserializationOptions } from './interfaces/IConditionAdapter'

// SQL Server takes the fewest parameters of the four databases: 2098 in a query. No value of a filter costs more than one,
// so 98 are left for the query of the service. SQLite takes a long list, but only about 1000 tests: a service with SQLite
// needs a lower limit (docs/adr/0007-one-limit-for-the-size-of-a-filter.md)
const DEFAULT_MAX_VALUES = 2000
/** How an error names a filter that is one test. A test in a group is `filters[0]`, and in a group of that group `filters[0].filters[1]`. */
const ROOT = 'filter'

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

/** Gives a value of the client the type of its field. */
type ReadValue = (value: unknown) => unknown

type KendoConverter = (field: string, value: unknown, read: ReadValue) => Condition

/** One reading of a filter. `valuesLeft` counts down. */
interface IReading {
  nameOf: (clientName: string) => string
  typeOf: (clientName: string) => FieldType | undefined
  normalizerOf: (clientName: string) => ReadValue | undefined
  maxDepth: number
  maxValues: number
  valuesLeft: number
}

function escapedText(operator: KendoOperator, field: string, value: unknown): string {
  if (value === undefined || typeof value === 'object') {
    throw new ConditionInputError(`Kendo '${operator}' filter for field ${quote(field)} requires a value (string|number|boolean)`)
  }
  // The condition gets a text, so its own check lets it pass, and the query would search for the word NaN or Infinity
  if (isUnusableValue(value)) {
    throw new ConditionInputError(`Kendo '${operator}' filter for field ${quote(field)} requires a finite number, got ${String(value)}`)
  }
  refuseNul(value, `Kendo '${operator}' filter for field ${quote(field)}`)
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the first check leaves no object
  return escapeLikeValue(typeof value === 'number' ? writeNumber(value) : String(value))
}

/** They compare with a text, also `isempty` and its kin. MySQL and SQL Server read the empty text as 0 for a column of numbers. */
const TEXT_OPERATORS: ReadonlySet<string> = new Set<KendoOperator>([
  'contains',
  'doesnotcontain',
  'startswith',
  'doesnotstartwith',
  'endswith',
  'doesnotendwith',
  'isempty',
  'isnotempty',
  'isnullorempty',
  'isnotnullorempty',
])

/**
 * They compare with a whole value, and only a whole value has a form in which it is stored. `contains` takes a part of one:
 * trimmed, 'ann ' would find other rows.
 */
const EXACT_OPERATORS: ReadonlySet<string> = new Set<KendoOperator>(['eq', 'neq', 'in'])

function valueReader(operator: string, field: string, type: FieldType | undefined, normalize?: ReadValue): ReadValue {
  const place = `Kendo '${operator}' filter for field ${quote(field)}`
  if (type !== undefined && type !== 'text' && TEXT_OPERATORS.has(operator)) {
    throw new ConditionInputError(`${place} is for text, and the field has the type '${type}'`)
  }
  // `gt` and its kin take no boolean. As the text '1' it would get past the check of the condition
  const takesBoolean = operator === 'eq' || operator === 'neq'
  const read: ReadValue = (value) => (typeof value === 'boolean' && !takesBoolean ? value : readClientValue(type, value, place))
  return normalize && EXACT_OPERATORS.has(operator) ? (value) => normalize(read(value)) : read
}

const KENDO_CONVERTERS: Record<string, KendoConverter> = {
  eq: (field, value, read) => (value === null ? { field, op: '$isnull' } : { field, op: '$eq', value: read(value) as SimpleValue }),
  neq: (field, value, read) => (value === null ? { field, op: '$notnull' } : { field, op: '$ne', value: read(value) as SimpleValue }),
  gt: (field, value, read) => ({ field, op: '$gt', value: read(value) as SimpleValue }),
  gte: (field, value, read) => ({ field, op: '$gte', value: read(value) as SimpleValue }),
  lt: (field, value, read) => ({ field, op: '$lt', value: read(value) as SimpleValue }),
  lte: (field, value, read) => ({ field, op: '$lte', value: read(value) as SimpleValue }),
  in: (field, value, read) => {
    // Client-controlled input: validate here so garbage fails with a clear
    // message instead of producing a malformed condition
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' || typeof v === 'number')) {
      throw new ConditionInputError(`Kendo 'in' filter for field ${quote(field)} requires an array of strings or numbers`)
    }
    const values = value.map(read)
    if (values.some((one) => one instanceof Date)) {
      throw new ConditionInputError(
        `Kendo 'in' filter for field ${quote(field)} takes days such as '2026-03-01' and no moments: a condition holds no Date in a list`
      )
    }
    return { field, op: '$in', value: values as SimpleValueArray }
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
  isnullorempty: (field) => ({
    $or: [
      { field, op: '$isnull' },
      { field, op: '$eq', value: '' },
    ],
  }),
  isnotnullorempty: (field) => ({
    $and: [
      { field, op: '$notnull' },
      { field, op: '$ne', value: '' },
    ],
  }),
}

/** The limits of `given`, and those of `defaults` where it has none. */
function readLimits(given: IDeserializationLimits, defaults: Required<IDeserializationLimits>): Required<IDeserializationLimits> {
  return {
    maxDepth: readLimit('maxDepth', given.maxDepth, MAX_NESTING_DEPTH) ?? defaults.maxDepth,
    maxValues: readLimit('maxValues', given.maxValues, Number.MAX_SAFE_INTEGER) ?? defaults.maxValues,
  }
}

function readLimit(name: string, value: number | undefined, max: number): number | undefined {
  if (value !== undefined && !(Number.isInteger(value) && value >= 1 && value <= max)) {
    throw new Error(`Option '${name}' must be a whole number from 1 to ${max}, got ${describe(value)}`)
  }
  return value
}

/** A filter without a value counts too: thousands of them are also too much for a query. */
function countValues(condition: Condition): number {
  return 'value' in condition && Array.isArray(condition.value) ? Math.max(condition.value.length, 1) : 1
}

/**
 * Adapter to convert Kendo UI DataSource filter to ConditionBuilder
 *
 * Supports both simple filters and composite filters with nested logic.
 *
 * @example
 * const adapter = new KendoFilterAdapter()
 * const kendoFilter: KendoFilter = {
 *   logic: 'and',
 *   filters: [
 *     { field: 'name', operator: 'eq', value: 'John' },
 *     { field: 'age', operator: 'gt', value: 25 }
 *   ]
 * }
 * const builder = adapter.deserialize(kendoFilter, { fields: ['name', 'age'] })
 */
export class KendoFilterAdapter implements IConditionDeserializer<KendoFilter> {
  readonly #limits: Required<IDeserializationLimits>

  /**
   * @param limits - The limits for every filter that this adapter reads. A call of `deserialize()` can set its own
   */
  public constructor(limits: IDeserializationLimits = {}) {
    this.#limits = readLimits(limits, { maxDepth: MAX_NESTING_DEPTH, maxValues: DEFAULT_MAX_VALUES })
  }

  /**
   * Convert Kendo filter to ConditionBuilder
   * @param filter - The Kendo filter to deserialize
   * @param options - The fields that the client may send, their types, and the limits for its filter
   */
  public deserialize(filter: KendoFilter, options: IDeserializationOptions): ConditionBuilder {
    const { nameOf, typeOf, normalizerOf } = fieldResolver(options)
    const { maxDepth, maxValues } = readLimits(options, this.#limits)
    const read = (names: Pick<IReading, 'nameOf' | 'normalizerOf'>): Condition =>
      this.#convert(filter, { ...names, typeOf, maxDepth, maxValues, valuesLeft: maxValues }, maxDepth, ROOT)

    // In the first reading a converter gets the name as the client sent it, so its error shows no name from behind a map.
    // validateCondition() is the net under the check of each test, with the same names: it sees a hole in `filters`, and the
    // group that a converter builds. No function of `normalize` runs here: it is code of the service, for each value once,
    // and only for a filter that passed
    validateCondition(read({ nameOf: (clientName) => clientName, normalizerOf: () => undefined }))
    return ConditionBuilder.from(read({ nameOf, normalizerOf }))
  }

  #convert(filter: KendoFilter | null, reading: IReading, levelsLeft: number, path: string): Condition {
    if (!filter) {
      throw new ConditionInputError(`Kendo filter must be an object, got ${describe(filter)}`)
    }
    return this.#isCompositeFilter(filter)
      ? this.#convertCompositeFilter(filter, reading, levelsLeft, path)
      : this.#convertSimpleFilter(filter, reading, path)
  }

  #isCompositeFilter(filter: KendoFilter): filter is IKendoGroup {
    const { field, operator, logic, filters } = filter as Partial<IKendoItem & IKendoGroup>
    const isItem = (field ?? operator ?? null) !== null
    const isGroup = (logic ?? filters ?? null) !== null
    if (isItem && isGroup) {
      const which = typeof field === 'string' ? `for field ${quote(field)}` : "with 'field' or 'operator'"
      throw new ConditionInputError(`Kendo filter ${which} must not contain 'logic' or 'filters'`)
    }
    return isGroup
  }

  #convertCompositeFilter(filter: IKendoGroup, reading: IReading, levelsLeft: number, path: string): ConditionGroup {
    requireLevel(levelsLeft, reading.maxDepth)
    if (!Array.isArray(filter.filters)) {
      throw new ConditionInputError("Kendo composite filter requires 'filters' to be an array")
    }
    if (filter.logic !== 'and' && filter.logic !== 'or') {
      throw new ConditionInputError(`Kendo composite filter requires 'logic' to be 'and' or 'or', got ${describe(filter.logic)}`)
    }
    const inside = path === ROOT ? '' : `${path}.`
    const conditions = filter.filters.map((child, index) => this.#convert(child, reading, levelsLeft - 1, `${inside}filters[${index}]`))

    if (filter.logic === 'and') {
      return { $and: conditions }
    } else {
      return { $or: conditions }
    }
  }

  #convertSimpleFilter(filter: IKendoItem, reading: IReading, path: string): Condition {
    if (typeof filter.field !== 'string' || filter.field.trim().length === 0) {
      throw new ConditionInputError("Kendo filter requires 'field' to be a non-empty string")
    }
    validateFieldName(filter.field, path)
    if (typeof filter.operator !== 'string') {
      throw new ConditionInputError(`Kendo filter for field ${quote(filter.field)} requires 'operator' to be a string`)
    }

    const operator = filter.operator.toLowerCase()
    if (!Object.hasOwn(KENDO_CONVERTERS, operator)) {
      throw new ConditionInputError(`Unsupported Kendo operator: ${quote(filter.operator, '')} (field ${quote(filter.field)})`)
    }

    const read = valueReader(operator, filter.field, reading.typeOf(filter.field), reading.normalizerOf(filter.field))
    const condition = KENDO_CONVERTERS[operator](reading.nameOf(filter.field), filter.value, read)
    if (!isConditionGroup(condition)) {
      const at = { path: `${path} (field ${quote(filter.field)})`, operator: quote(filter.operator) }
      validateOperatorValue(condition.op, 'value' in condition ? condition.value : undefined, at)
    }
    reading.valuesLeft -= countValues(condition)
    if (reading.valuesLeft < 0) {
      throw new ConditionInputError(
        `Kendo filter has more than ${reading.maxValues} values, a test without a value counted as one (field ${quote(filter.field)})`
      )
    }
    return condition
  }
}
