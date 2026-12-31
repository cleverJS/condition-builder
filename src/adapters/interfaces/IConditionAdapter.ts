import { Condition, ConditionBuilder } from '../../builder'
import type { SqlDialect } from '../../utils/dialect'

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

  /**
   * The database the query runs on: 'postgres' | 'mysql' | 'sqlite' | 'mssql'.
   * On SQL Server, always pass 'mssql' to the Kysely and MikroORM adapters.
   *
   * - Knex detects the database from the query builder's client and does not read this option.
   * - Kysely cannot see the database of a query builder. `$ilike`/`$notilike` become LIKE for every
   *   dialect except 'postgres'. Without the option they stay ILIKE, which needs a
   *   PostgreSQL-family database.
   * - MikroORM: the same rule for `$ilike`/`$notilike`. With 'mssql', backslash escapes in patterns
   *   are also rewritten to a form SQL Server reads; an escape inside a character class `[...]`
   *   throws. With 'sqlite', a backslash in a pattern throws. Without the option, it throws for
   *   `$notlike`/`$notilike`, and `$like` with an escaped character selects the wrong rows on SQL
   *   Server and SQLite. The option does not change how MikroORM sends text: on SQL Server columns
   *   sent as `varchar`, a filter with text can match too few or too many rows (README, "MikroORM
   *   Adapter").
   *
   * An unknown value always throws in Kysely and MikroORM.
   */
  dialect?: SqlDialect
}

/**
 * Options for deserialization
 */
export interface IDeserializationOptions {
  /**
   * Maps external field names to internal field names
   * Used during deserialization to transform field names
   */
  fieldMapping?: FieldNameMapping
}

export interface IConditionSerializer<TOutput> {
  serialize(condition: Condition, options?: ISerializationOptions): TOutput
}

export interface IConditionDeserializer<TInput> {
  deserialize(input: TInput, options?: IDeserializationOptions): ConditionBuilder
}

export interface IConditionAdapter<TFormat> extends IConditionSerializer<TFormat>, IConditionDeserializer<TFormat> {}
