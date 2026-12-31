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

/**
 * The escape character `\` as SQL text, or undefined where it goes to the database as a parameter. SQL Server takes only
 * 2100 parameters in a query, and written out it leaves one for each pattern instead of two. Not `N'\'`: where a service
 * sends its text as varchar, one nvarchar beside it makes SQL Server compare as nvarchar, which selects other rows.
 * The others keep the parameter: how MySQL and PostgreSQL read `'\'` depends on their settings.
 */
export function likeEscape(dialect: SqlDialect): string | undefined {
  return dialect === 'mssql' ? "'\\'" : undefined
}
