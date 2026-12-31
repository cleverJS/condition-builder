/**
 * Escape a value for literal use inside a LIKE pattern, with `\` as the escape character.
 * The Knex and Kysely adapters emit the matching `ESCAPE '\'` clause.
 *
 * Escaped: `%` and `_` (wildcards everywhere), `\` (the escape character itself), and `[`.
 * SQL Server reads `[...]` as a character class (`[a]` matches "a", `[a-z]` any letter), so an
 * unescaped `[` from user input changes what a "contains" filter matches there. Escaping `[`
 * is enough: without an opening bracket `]`, `^` and `-` are ordinary characters.
 *
 * The result is literal only with `ESCAPE '\'` in the query, or where `\` is the default escape
 * character (PostgreSQL, MySQL). Without it, SQLite and SQL Server read `\[` as a backslash
 * followed by `[`. MikroORM writes no ESCAPE clause. The MikroORM adapter therefore rewrites the
 * escapes for `dialect: 'mssql'`, and refuses escaped patterns for `dialect: 'sqlite'`.
 */
export function escapeLikeValue(value: string): string {
  return value.replace(/[%_\\[]/g, '\\$&')
}

/**
 * Double a last `\` that escapes nothing, so that it means a backslash. As it is, PostgreSQL refuses such a
 * pattern, and SQL Server and SQLite find no row. A pattern that is finished comes back unchanged.
 */
export function completeLikePattern(pattern: string): string {
  return pattern.replace(/\\[\s\S]?/g, (escape) => (escape === '\\' ? '\\\\' : escape))
}

/**
 * Never throws for the output of escapeLikeValue(): every `[` in it is escaped, so it has no character class.
 * Outside a class, a last `\` that escapes nothing stays: without an ESCAPE clause, SQL Server reads it as a backslash.
 * Inside a class, also one that is never closed, the function throws for every `\`.
 */
export function toMssqlLikePattern(pattern: string): string {
  return pattern.replace(/\\([\s\S])|\[(?:\\[\s\S]?|[^\]\\])*/g, (match, char?: string) => {
    if (char !== undefined) {
      return '%_['.includes(char) ? `[${char}]` : char
    }
    if (match.includes('\\')) {
      throw new Error("A backslash escape inside a character class '[...]' is not supported for SQL Server without an ESCAPE clause")
    }
    return match
  })
}
