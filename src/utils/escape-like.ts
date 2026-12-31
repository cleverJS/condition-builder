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
 * followed by `[`. MikroORM writes no ESCAPE clause. For SQL Server the MikroORM adapter therefore
 * rewrites the escapes with toMssqlLikePattern(), when it is given `dialect: 'mssql'`. That function
 * refuses an escape inside a character class; the output of escapeLikeValue() never has one, because
 * every `[` is escaped. With `dialect: 'sqlite'` the MikroORM adapter refuses escaped patterns.
 */
export function escapeLikeValue(value: string): string {
  return value.replace(/[%_\\[]/g, '\\$&')
}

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
