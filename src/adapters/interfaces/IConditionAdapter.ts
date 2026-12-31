import { Condition, ConditionBuilder } from '../../builder'

/**
 * Field name mapping configuration
 * Maps internal field names to external field names and vice versa
 *
 * @example
 * const mapping: FieldNameMapping = {
 *   // internal -> external
 *   userId: 'user_id',
 *   createdAt: 'created_at'
 * }
 */
export type FieldNameMapping = Record<string, string>

/**
 * Options for serialization
 */
export interface ISerializationOptions {
  /**
   * Maps internal field names to external field names
   * Used during serialization to transform field names
   */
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
  fields: AllowedFields
  /** How many levels of groups the client's filter may have: 50 at most, which is also the default. */
  maxDepth?: number
  /** How many values the client's filter may compare with. Each value of a list counts. A test without a value and an empty list count as one. */
  maxValues?: number
}

export interface IConditionSerializer<TOutput> {
  serialize(condition: Condition, options?: ISerializationOptions): TOutput
}

export interface IConditionDeserializer<TInput> {
  deserialize(input: TInput, options: IDeserializationOptions): ConditionBuilder
}

export interface IConditionAdapter<TFormat> extends IConditionSerializer<TFormat>, IConditionDeserializer<TFormat> {}
