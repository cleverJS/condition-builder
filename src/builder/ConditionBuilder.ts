import {
  BETWEEN_OPS,
  checkDepth,
  deepClone,
  describe,
  isConditionGroup,
  KNOWN_OPERATORS,
  MAX_NESTING_DEPTH,
  normalizeConditionOperators,
  normalizeOperator,
  NULL_OPS,
  pruneEmptyGroups,
  quote,
  requireLevel,
  validateCondition,
  validateConditionItem,
  validateOperatorValue,
} from '../utils'

import { FieldBuilder } from './FieldBuilder'
import { WhereDescriptor } from './interfaces/descriptors'
import {
  ArrayOperator,
  BasicOperator,
  BasicValue,
  BetweenOperator,
  BetweenValue,
  ComparisonOperator,
  ComparisonValue,
  Condition,
  ConditionGroup,
  ConditionItem,
  NullOperator,
  PatternOperator,
  SimpleValueArray,
} from './interfaces/types'

export class ConditionBuilder<TSchema = Record<string, any>> {
  readonly #root: ConditionGroup
  readonly #current: ConditionGroup[] = []

  public static get MAX_NESTING_DEPTH(): number {
    return MAX_NESTING_DEPTH
  }

  public constructor(...args: [] | [initialCondition: Condition]) {
    // The number of arguments, not the value: an empty condition selects every row, so a forgotten one must not become empty
    if (args.length === 0) {
      this.#root = { $and: [] }
    } else {
      const [initialCondition] = args
      // An $or root gets a level more below, and the builder must not make a tree that is too deep for the adapters
      checkDepth(initialCondition, MAX_NESTING_DEPTH - ((initialCondition as ConditionGroup | undefined)?.$or ? 1 : 0))
      const cloned = deepClone(initialCondition)
      normalizeConditionOperators(cloned)
      validateCondition(cloned)
      this.#root = isConditionGroup(cloned) && !cloned.$or ? cloned : { $and: [cloned] }
    }
    this.#current = [this.#root]
  }

  public static create<TSchema = Record<string, any>>(): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(obj: WhereDescriptor<TSchema>): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(field: keyof TSchema & string, op: BasicOperator, value: BasicValue): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(
    field: keyof TSchema & string,
    op: ComparisonOperator,
    value: ComparisonValue
  ): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(field: keyof TSchema & string, op: PatternOperator, value: string): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(
    field: keyof TSchema & string,
    op: ArrayOperator,
    value: SimpleValueArray
  ): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(
    field: keyof TSchema & string,
    op: BetweenOperator,
    value: BetweenValue
  ): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(
    field: keyof TSchema & string,
    op: NullOperator,
    ...value: [] | [value: boolean]
  ): ConditionBuilder<TSchema>
  public static create<TSchema = Record<string, any>>(...args: [arg?: unknown, op?: string, value?: unknown]): ConditionBuilder<TSchema> {
    const builder = new ConditionBuilder<TSchema>()

    if (args.length === 0) {
      return builder
    }

    const [arg, op, value] = args
    if (ConditionBuilder.#isWhereDescriptor(arg)) {
      ConditionBuilder.#assertNotConditionShape(arg)
      return builder.#handleWhereDescriptor(deepClone(arg, Error) as WhereDescriptor<TSchema>)
    }

    if (typeof arg === 'string' && arg.length > 0 && args.length > 1) {
      return builder.#handleOperatorCondition(arg, op, deepClone(value, Error))
    }

    throw new Error(
      `Invalid arguments for ConditionBuilder.create(): expected no arguments, a descriptor object, or (field, operator, value), got ${describe(arg)}`
    )
  }

  /**
   * Create a ConditionBuilder from an existing ConditionGroup or ConditionItem.
   * The condition is cloned, operators are normalized to canonical form and the
   * whole tree is validated. A missing condition throws too: create() starts an empty builder.
   */
  public static from<TSchema = Record<string, any>>(condition: Condition): ConditionBuilder<TSchema> {
    return new ConditionBuilder<TSchema>(condition)
  }

  public where(field: keyof TSchema & string): FieldBuilder<TSchema>
  public where(obj: WhereDescriptor<TSchema>): ConditionBuilder<TSchema>
  public where(field: keyof TSchema & string, op: BasicOperator, value: BasicValue): ConditionBuilder<TSchema>
  public where(field: keyof TSchema & string, op: ComparisonOperator, value: ComparisonValue): ConditionBuilder<TSchema>
  public where(field: keyof TSchema & string, op: PatternOperator, value: string): ConditionBuilder<TSchema>
  public where(field: keyof TSchema & string, op: ArrayOperator, value: SimpleValueArray): ConditionBuilder<TSchema>
  public where(field: keyof TSchema & string, op: BetweenOperator, value: BetweenValue): ConditionBuilder<TSchema>
  public where(field: keyof TSchema & string, op: NullOperator, ...value: [] | [value: boolean]): ConditionBuilder<TSchema>
  public where(
    ...args: [arg: (keyof TSchema & string) | WhereDescriptor<TSchema>, op?: string, value?: unknown]
  ): ConditionBuilder<TSchema> | FieldBuilder<TSchema> {
    const [arg, op, value] = args
    if (ConditionBuilder.#isWhereDescriptor(arg)) {
      ConditionBuilder.#assertNotConditionShape(arg)
      return this.#handleWhereDescriptor(deepClone(arg, Error))
    }

    // Not a test for undefined: with a forgotten operator the condition would be lost without an error
    if (args.length < 2) {
      return new FieldBuilder<TSchema>(this, arg)
    }

    return this.#handleOperatorCondition(arg, op, deepClone(value, Error))
  }

  public orGroup(callback: (builder: ConditionBuilder<TSchema>) => void): ConditionBuilder<TSchema> {
    return this.#createGroup('or', callback)
  }

  public andGroup(callback: (builder: ConditionBuilder<TSchema>) => void): ConditionBuilder<TSchema> {
    return this.#createGroup('and', callback)
  }

  public addCondition(condition: ConditionItem): ConditionBuilder<TSchema> {
    const cloned = deepClone(condition)
    normalizeConditionOperators(cloned)
    validateConditionItem(cloned)
    const group = this.#getCurrentGroup()
    const key = group.$and ? '$and' : '$or'
    group[key]!.push(cloned)
    return this
  }

  /**
   * Produce the final Condition. Empty groups (e.g. an orGroup() whose callback
   * added nothing) are pruned — they are a no-op by contract — and single-item
   * groups are unwrapped. An empty builder produces { $and: [] }.
   */
  public build(): Condition {
    const pruned = pruneEmptyGroups(this.#root)
    if (!pruned) {
      return { $and: [] }
    }
    return this.#unwrapSingleCondition(deepClone(pruned))
  }

  /**
   * Unwrap single conditions from unnecessary $and or $or groups
   * For example: { $and: [{ field: 'name', op: '$eq', value: 'John' }] }
   * becomes: { field: 'name', op: '$eq', value: 'John' }
   */
  #unwrapSingleCondition(condition: Condition): Condition {
    if (!isConditionGroup(condition)) {
      return condition
    }

    const key = condition.$and ? '$and' : '$or'
    const children = condition[key]!.map((child) => this.#unwrapSingleCondition(child))
    return children.length === 1 ? children[0] : { [key]: children }
  }

  static #isWhereDescriptor(arg: unknown): arg is WhereDescriptor {
    return typeof arg === 'object' && arg !== null && !Array.isArray(arg) && !(arg instanceof Date)
  }

  static #assertNotConditionShape(arg: object): void {
    if ('$and' in arg || '$or' in arg || ('field' in arg && 'op' in arg)) {
      throw new Error(
        'This object looks like a built Condition, not a field descriptor. ' +
          'Use ConditionBuilder.from(condition) to start from an existing condition, or addCondition() to append a raw condition item.'
      )
    }
  }

  #getCurrentGroup(): ConditionGroup {
    return this.#current[this.#current.length - 1]
  }

  #isSimpleValue(value: unknown): value is Date | string | number | boolean | null {
    return value === null || typeof value !== 'object' || value instanceof Date
  }

  #handleWhereDescriptor(descriptor: WhereDescriptor<TSchema>): ConditionBuilder<TSchema> {
    Object.entries(descriptor).forEach(([key, value]) => {
      if (this.#isSimpleValue(value)) {
        new FieldBuilder<TSchema>(this, key).eq(value as BasicValue)
        return
      }

      if (Array.isArray(value)) {
        new FieldBuilder<TSchema>(this, key).in(value)
        return
      }

      this.#handleComplexDescriptorValue(key, value as Record<string, unknown>)
    })

    return this
  }

  #handleOperatorCondition(field: string, op: unknown, value: unknown): ConditionBuilder<TSchema> {
    // Comes first, because it refuses a forgotten field, and the errors below repeat the field
    const fieldBuilder = new FieldBuilder<TSchema>(this, field)
    if (typeof op !== 'string' || !KNOWN_OPERATORS.has(normalizeOperator(op))) {
      // An object from JSON can have no text: String({ toString: 1 }) throws
      throw new Error(`Unknown operator: ${Object(op) === op ? describe(op) : quote(String(op), '')} (field ${quote(field)})`)
    }
    const canonical = normalizeOperator(op)
    if (BETWEEN_OPS.has(canonical)) {
      validateOperatorValue(canonical, value, `condition (field ${quote(field)})`, Error)
    }
    if (NULL_OPS.has(canonical) && value !== undefined && typeof value !== 'boolean') {
      throw new Error(`condition (field ${quote(field)}): ${canonical} accepts only a boolean or no value`)
    }
    return this.#applyOperator(fieldBuilder, canonical, value)
  }

  #applyOperator(fb: FieldBuilder<TSchema>, op: string, value: unknown): ConditionBuilder<TSchema> {
    switch (op) {
      case '$eq':
        return fb.eq(value as BasicValue)
      case '$ne':
        return fb.ne(value as BasicValue)
      case '$gt':
        return fb.gt(value as ComparisonValue)
      case '$gte':
        return fb.gte(value as ComparisonValue)
      case '$lt':
        return fb.lt(value as ComparisonValue)
      case '$lte':
        return fb.lte(value as ComparisonValue)
      case '$like':
        return fb.like(value as string)
      case '$notlike':
        return fb.notLike(value as string)
      case '$ilike':
        return fb.ilike(value as string)
      case '$notilike':
        return fb.notIlike(value as string)
      case '$in':
        return fb.in(value as SimpleValueArray)
      case '$nin':
      case '$notin':
        return fb.notIn(value as SimpleValueArray)
      case '$between':
      case '$notbetween':
        return this.#applyBetween(fb, op, value)
      case '$isnull':
      case '$notnull':
        return this.#applyNullOperator(fb, op, value)
      default:
        throw new Error(`Unknown operator: ${op}`)
    }
  }

  #applyBetween(fb: FieldBuilder<TSchema>, op: '$between' | '$notbetween', value: unknown): ConditionBuilder<TSchema> {
    const [start, end] = value as BetweenValue
    return op === '$between' ? fb.between(start, end) : fb.notBetween(start, end)
  }

  #applyNullOperator(fb: FieldBuilder<TSchema>, op: '$isnull' | '$notnull', value: unknown): ConditionBuilder<TSchema> {
    // { $isnull: false } means "is not null" and vice versa
    const wantNull = op === '$isnull' ? value !== false : value === false
    return wantNull ? fb.isNull() : fb.isNotNull()
  }

  #handleComplexDescriptorValue(key: string, value: Record<string, unknown>): void {
    if ('op' in value) {
      this.#handleExplicitOperatorDescriptor(key, value)
      return
    }

    const entries = Object.entries(value)
    if (entries.length === 0) {
      throw new Error(`Empty object is not a valid condition for field ${quote(key)}`)
    }

    const addAll = (): void => {
      for (const [opKey, opValue] of entries) {
        const canonical = normalizeOperator(opKey)
        if (!KNOWN_OPERATORS.has(canonical)) {
          throw new Error(`Invalid operator key ${quote(opKey)} for field ${quote(key)}`)
        }
        // $isnull and $notnull do without a value elsewhere, but here a forgotten one would count as true
        if (opValue === undefined) {
          throw new Error(`condition (field ${quote(key)}): value is required for operator ${canonical}`)
        }
        this.#handleOperatorCondition(key, canonical, opValue)
      }
    }

    // Multiple operator keys are combined with AND: { age: { $gte: 18, $lte: 65 } }
    if (entries.length > 1 && this.#getCurrentGroup().$or) {
      this.andGroup(addAll)
    } else {
      addAll()
    }
  }

  #handleExplicitOperatorDescriptor(key: string, value: Record<string, unknown>): void {
    if (typeof value.op !== 'string') {
      throw new Error(`Operator must be a string in explicit operator format for field ${quote(key)}`)
    }
    // Only keys that look like an operator: a whole item, { [item.field]: item }, may hold others
    const lost = Object.keys(value).find((name) => name.startsWith('$') || KNOWN_OPERATORS.has(normalizeOperator(name)))
    if (lost !== undefined) {
      throw new Error(
        `condition (field ${quote(key)}): ${quote(lost)} must not stand beside 'op'. Write each operator as a key, such as { $gte: 18, $lte: 65 }`
      )
    }
    const canonical = normalizeOperator(value.op)
    // Null operators are the only ones that work without a value
    if (canonical !== '$isnull' && canonical !== '$notnull' && (!('value' in value) || value.value === undefined)) {
      throw new Error(`Missing 'value' property in explicit operator format for field ${quote(key)}`)
    }
    this.#handleOperatorCondition(key, canonical, value.value)
  }

  #createGroup(type: 'and' | 'or', callback: (builder: ConditionBuilder<TSchema>) => void): ConditionBuilder<TSchema> {
    requireLevel(MAX_NESTING_DEPTH - this.#current.length, MAX_NESTING_DEPTH, Error)

    const group: ConditionGroup = type === 'and' ? { $and: [] } : { $or: [] }
    const currentGroup = this.#getCurrentGroup()
    const key = currentGroup.$and ? '$and' : '$or'
    currentGroup[key]!.push(group)
    this.#current.push(group)

    try {
      callback(this)
    } finally {
      this.#current.pop()
    }

    return this
  }
}
