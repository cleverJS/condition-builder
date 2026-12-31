export type SqlDialect = 'postgres' | 'mysql' | 'sqlite' | 'mssql'

export const SQL_DIALECTS: ReadonlySet<string> = new Set<SqlDialect>(['postgres', 'mysql', 'sqlite', 'mssql'])

export function checkDialect(dialect: SqlDialect | undefined): SqlDialect | undefined {
  if (dialect !== undefined && !SQL_DIALECTS.has(dialect)) {
    throw new Error(`Unknown dialect '${String(dialect)}'. Supported: ${[...SQL_DIALECTS].join(', ')}`)
  }
  return dialect
}
