/** CockroachDB and Redshift are 'postgres', MariaDB is 'mysql'. */
export type SqlDialect = 'postgres' | 'mysql' | 'sqlite' | 'mssql'

export interface ISqlAdapterOptions {
  dialect: SqlDialect
}

const SQL_DIALECTS: ReadonlySet<string> = new Set<SqlDialect>(['postgres', 'mysql', 'sqlite', 'mssql'])

export function requireDialect(adapter: string, options: ISqlAdapterOptions | undefined): SqlDialect {
  const dialect = options?.dialect
  if (!dialect || !SQL_DIALECTS.has(dialect)) {
    throw new Error(`${adapter} needs the option 'dialect' (${[...SQL_DIALECTS].join(' | ')}), got ${String(dialect)}`)
  }
  return dialect
}

export function likeOperator(op: string, dialect: SqlDialect): { negated: boolean; like: 'like' | 'ilike' } {
  const insensitive = op === '$ilike' || op === '$notilike'
  return {
    negated: op === '$notlike' || op === '$notilike',
    like: insensitive && dialect === 'postgres' ? 'ilike' : 'like',
  }
}
