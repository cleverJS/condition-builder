import Database from 'better-sqlite3'
import { Kysely, SqliteDialect } from 'kysely'
import { describe, expect, it } from 'vitest'

import { Condition, SqlDialect } from '../src'

import { forKysely } from './support/adapters'

// Which rows each operator selects is in adapter-parity.test.ts

describe('KyselyConditionAdapter', () => {
  const db = new Kysely<any>({ dialect: new SqliteDialect({ database: new Database(':memory:') }) })
  const users = db.selectFrom('users').selectAll()

  it('names are quoted and mapped, values are bound', () => {
    const condition: Condition = {
      $and: [
        { field: 'userName', op: '$eq', value: 'John' },
        // Not mapped: the mapping must not be read through Object.prototype
        { field: 'constructor', op: '$ne', value: 'x' },
        {
          $or: [
            { field: 'age', op: '$gte', value: 18 },
            {
              $and: [
                { field: 'email', op: '$like', value: '%@example.com' },
                { field: 'deletedAt', op: '$isnull' },
              ],
            },
            { field: 'role', op: '$notin', value: ['guest', 'bot'] },
            { field: 'score', op: '$between', value: [1, 5] },
          ],
        },
      ],
    }
    const { sql, parameters } = forKysely('sqlite', condition, { userName: 'user_name' })(users).compile()

    expect(sql).toBe(
      'select * from "users" where ("user_name" = ? and "constructor" <> ? and ' +
        '("age" >= ? or ("email" like ? escape ? and "deletedAt" is null) or "role" not in (?, ?) or ("score" >= ? and "score" <= ?)))'
    )
    expect(parameters).toEqual(['John', 'x', 18, '%@example.com', '\\', 'guest', 'bot', 1, 5])
  })

  it('writes ilike only for postgres', () => {
    const sqlFor = (dialect: SqlDialect, op: '$ilike' | '$notilike'): string =>
      forKysely(dialect, { field: 'name', op, value: 'a%' })(users).compile().sql

    expect(sqlFor('postgres', '$ilike')).toContain('"name" ilike ? escape ?')
    expect(sqlFor('postgres', '$notilike')).toContain('"name" not ilike ? escape ?')
    for (const dialect of ['mysql', 'sqlite', 'mssql'] as const) {
      expect(sqlFor(dialect, '$ilike')).toContain('"name" like ? escape ?')
      expect(sqlFor(dialect, '$notilike')).toContain('"name" not like ? escape ?')
    }
  })

  it('throws on unsupported operator', () => {
    const applier = forKysely('sqlite', { field: 'name', op: '$bogus', value: 'x' } as unknown as Condition)
    expect(() => applier(users)).toThrow(/Unsupported operator/)
  })
})
