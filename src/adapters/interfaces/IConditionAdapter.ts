import { Condition, ConditionBuilder } from '../../builder'
import type { AnyCaseFields } from '../../utils/field-mapping'

/**
 * Renames fields: a key becomes its value.
 * For `serialize()` the key is the field in the condition, and the value is the column.
 * In the `fields` of `deserialize()` the key is the name that the client sends, and the value is the field in the condition.
 *
 * @example
 * const columns: FieldNameMapping = { userId: 'user_id', createdAt: 'created_at' }
 */
export type FieldNameMapping = Record<string, string>

/**
 * Options for serialization
 */
export interface ISerializationOptions {
  /** The column for a field of the condition. A field that is not in the map keeps its name. */
  fieldMapping?: FieldNameMapping
}

/**
 * The names that a client may send. A map also renames: with `{ EntryId: 'id' }` the client sends `EntryId`,
 * and the condition gets `id`. `'*'`, alone or in a list, lets every other name through as it is.
 * The names are compared exactly, unless `anyCase()` made the list.
 *
 * @example
 * ['name', 'status', { EntryId: 'id' }]
 * anyCase(['name', 'status', { EntryId: 'id' }])
 */
export type AllowedFields = '*' | ReadonlyArray<string | FieldNameMapping> | ReadonlySet<string> | FieldNameMapping | AnyCaseFields

/**
 * The size of the filter that a client may send. In the constructor of `KendoFilterAdapter` a limit holds for every call
 * of that adapter, and in `deserialize()` it wins over the one of the constructor.
 */
export interface IDeserializationLimits {
  /** How many levels of groups the client's filter may have: 50 at most, which is also the default. */
  maxDepth?: number
  /**
   * How many values the client's filter may compare with: 2000 by default, and more or fewer with this option.
   * Each value of a list counts. A test without a value and an empty list count as one.
   */
  maxValues?: number
}

/** What a field holds, and so what a value of the client is read as. */
export type FieldType = 'text' | 'number' | 'integer' | 'bigint' | 'boolean' | 'date'

/**
 * The type of a field, under the name that the condition gets: `id` for `{ EntryId: 'id' }`.
 *
 * @example
 * { id: 'integer', price: 'number', paid: 'boolean', createdAt: 'date' }
 */
export type FieldTypes = Readonly<Record<string, FieldType>>

/**
 * For a field of text, the function that brings a text of the client into the form in which the column stores it.
 * The key is the name that the condition gets, as in `FieldTypes`.
 *
 * @example
 * { email: (value) => value.trim().toLowerCase() }
 */
export type FieldNormalizers = Readonly<Record<string, (value: string) => string>>

/**
 * Options for deserialization
 */
export interface IDeserializationOptions extends IDeserializationLimits {
  /** The names that this client may filter by. A filter with any other field throws. */
  fields: AllowedFields
  /**
   * What the column of a field really holds. A value of the client that does not fit the type throws.
   * - `'number'` and `'boolean'` put a number or a boolean into the condition, also for a text such as `'15'` or `'true'`.
   * - `'integer'` does so for a whole number that fits into 32 bits, the range of an `integer` or `int` column.
   * - `'bigint'` puts a text of digits into the condition, for a whole number that fits into a `bigint` column.
   * - `'date'` leaves a day such as `'2026-03-01'` a text, and makes a `Date` of a moment with its time zone.
   * - `'text'` makes a number and a boolean of the client a text: `true` becomes `'true'`.
   *
   * Without a type they become text too, but `true` becomes `'1'` and `false` becomes `'0'`. The database converts the text
   * to the type of the column.
   *
   * Never give `'number'`, `'integer'`, `'boolean'` or `'date'` to a column of text. That takes the protection away from
   * this field: on some databases the query then fails because of rows that the caller may not see, and so tells the
   * caller about them.
   */
  types?: FieldTypes
  /**
   * Brings a value into the form in which its column stores it, such as an e-mail address in lower case.
   * The function gets the text that the condition would hold, and returns the text that it holds. It runs for `eq`, `neq`
   * and each value of `in`, and not for `null`. No other operator runs it: a part of a value, as `contains` takes it, has
   * no stored form. Only a field without a type, or with the type `'text'`, takes a function.
   */
  normalize?: FieldNormalizers
}

export interface IConditionSerializer<TOutput> {
  serialize(condition: Condition, options?: ISerializationOptions): TOutput
}

export interface IConditionDeserializer<TInput> {
  deserialize(input: TInput, options: IDeserializationOptions): ConditionBuilder
}

export interface IConditionAdapter<TFormat> extends IConditionSerializer<TFormat>, IConditionDeserializer<TFormat> {}
