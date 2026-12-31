import { Condition, ConditionBuilder } from '../../builder'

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
 *
 * @example
 * ['name', 'status', { EntryId: 'id' }]
 */
export type AllowedFields = '*' | ReadonlyArray<string | FieldNameMapping> | ReadonlySet<string> | FieldNameMapping

/**
 * Options for deserialization
 */
export interface IDeserializationOptions {
  /** The names that this client may filter by. A filter with any other field throws. */
  fields: AllowedFields
  /** How many levels of groups the client's filter may have: 50 at most, which is also the default. */
  maxDepth?: number
  /**
   * How many values the client's filter may compare with. There is no limit without this option.
   * Each value of a list counts. A test without a value and an empty list count as one.
   */
  maxValues?: number
}

export interface IConditionSerializer<TOutput> {
  serialize(condition: Condition, options?: ISerializationOptions): TOutput
}

export interface IConditionDeserializer<TInput> {
  deserialize(input: TInput, options: IDeserializationOptions): ConditionBuilder
}

export interface IConditionAdapter<TFormat> extends IConditionSerializer<TFormat>, IConditionDeserializer<TFormat> {}
