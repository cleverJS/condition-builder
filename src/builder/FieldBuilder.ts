import { deepClone, NULL_OPS, quote, validateFieldName, validateOperatorValue } from '../utils'

import { ConditionBuilder } from './ConditionBuilder'
import { BasicValue, ConditionItem, Operator, Range, SimpleValue, SimpleValueArray } from './interfaces/types'

export class FieldBuilder<TSchema = Record<string, any>> {
  readonly #parent: ConditionBuilder<TSchema>
  readonly #field: string

  public constructor(parent: ConditionBuilder<TSchema>, field: string) {
    if (typeof field !== 'string' || field.trim().length === 0) {
      throw new Error('Field name must be a non-empty string')
    }
    this.#parent = parent
    this.#field = field
  }

  // Comparison operators
  public eq(value: BasicValue): ConditionBuilder<TSchema> {
    return this.#createCondition('$eq', value)
  }
  public ne(value: BasicValue): ConditionBuilder<TSchema> {
    return this.#createCondition('$ne', value)
  }
  public gt(value: Exclude<SimpleValue, boolean | null>): ConditionBuilder<TSchema> {
    return this.#createCondition('$gt', value)
  }
  public gte(value: Exclude<SimpleValue, boolean | null>): ConditionBuilder<TSchema> {
    return this.#createCondition('$gte', value)
  }
  public lt(value: Exclude<SimpleValue, boolean | null>): ConditionBuilder<TSchema> {
    return this.#createCondition('$lt', value)
  }
  public lte(value: Exclude<SimpleValue, boolean | null>): ConditionBuilder<TSchema> {
    return this.#createCondition('$lte', value)
  }

  // Pattern matching operators
  public like(value: string): ConditionBuilder<TSchema> {
    return this.#createCondition('$like', value)
  }
  public notLike(value: string): ConditionBuilder<TSchema> {
    return this.#createCondition('$notlike', value)
  }
  public ilike(value: string): ConditionBuilder<TSchema> {
    return this.#createCondition('$ilike', value)
  }
  public notIlike(value: string): ConditionBuilder<TSchema> {
    return this.#createCondition('$notilike', value)
  }

  // Array operators
  public in(values: SimpleValueArray): ConditionBuilder<TSchema> {
    return this.#createCondition('$in', values)
  }
  public notIn(values: SimpleValueArray): ConditionBuilder<TSchema> {
    return this.#createCondition('$notin', values)
  }

  // Range operators
  public between(start: Range, end: Range): ConditionBuilder<TSchema> {
    return this.#createCondition('$between', [start, end])
  }

  public notBetween(start: Range, end: Range): ConditionBuilder<TSchema> {
    return this.#createCondition('$notbetween', [start, end])
  }

  // Null operators
  public isNull(): ConditionBuilder<TSchema> {
    return this.#createCondition('$isnull')
  }
  public isNotNull(): ConditionBuilder<TSchema> {
    return this.#createCondition('$notnull')
  }

  // Builder chain helper
  public and(): ConditionBuilder<TSchema> {
    return this.#parent
  }

  #createCondition(op: Operator, value?: unknown): ConditionBuilder<TSchema> {
    const path = `condition (field ${quote(this.#field)})`
    // addCondition() makes the same checks on its own clone, but for data. So nothing may be left for it to refuse
    validateFieldName(this.#field, 'condition', Error)
    validateOperatorValue(op, value, path, Error)
    // Only $eq and $ne come here with null. A forgotten value looks the same as a wish for IS NULL. In data null keeps that meaning
    if (value === null) {
      const hint = op === '$eq' ? 'For IS NULL use isNull(), or { $isnull: true }' : 'For IS NOT NULL use isNotNull(), or { $notnull: true }'
      throw new Error(`${path}: ${op} does not accept null. ${hint} in the object form`)
    }
    if (Array.isArray(value) && value.length === 0) {
      throw new Error(`${path}: ${op} requires a non-empty array`)
    }
    const cloned = deepClone(value, Error)
    validateOperatorValue(op, cloned, path, Error)
    const condition = NULL_OPS.has(op) ? { op, field: this.#field } : { op, field: this.#field, value: cloned }
    return this.#parent.addCondition(<ConditionItem>condition)
  }
}
