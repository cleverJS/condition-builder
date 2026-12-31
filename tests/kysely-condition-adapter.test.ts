import Database from 'better-sqlite3'
import { Kysely, SqliteDialect } from 'kysely'
import { describe, expect, it } from 'vitest'

import { Condition, KyselyConditionAdapter, SqlDialect } from '../src'

import { forKysely } from './support/adapters'

// Which rows each operator selects is in adapter-parity.test.ts

describe('KyselyConditionAdapter', () => {
  const db = new Kysely<any>({ dialect: new SqliteDialect({ database: new Database(':memory:') }) })
  const users = db.selectFrom('users').selectAll()
  const adapter = new KyselyConditionAdapter()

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

  it('converts ilike pattern (passed through as ilike operator)', () => {
    const { sql, parameters } = adapter.serialize({ field: 'name', op: '$ilike', value: '%Alice%' })(users).compile()

    expect(sql).toMatch(/"name"\s+ilike\s+\?\s+escape\s+\?/i)
    expect(parameters).toEqual(['%Alice%', '\\'])
  })

  it('uses ilike only without a dialect or for postgres', () => {
    const sqlFor = (op: '$ilike' | '$notilike', dialect?: SqlDialect): string =>
      adapter.serialize({ field: 'name', op, value: 'a%' }, { dialect })(users).compile().sql

    for (const dialect of [undefined, 'postgres'] as const) {
      expect(sqlFor('$ilike', dialect)).toContain('"name" ilike ? escape ?')
      expect(sqlFor('$notilike', dialect)).toContain('"name" not ilike ? escape ?')
    }
    for (const dialect of ['mysql', 'sqlite', 'mssql'] as const) {
      expect(sqlFor('$ilike', dialect)).toContain('"name" like ? escape ?')
      expect(sqlFor('$notilike', dialect)).toContain('"name" not like ? escape ?')
    }
  })

  it('rejects an unknown dialect at serialize(), also for conditions without a pattern', () => {
    const options = { dialect: 'postgresql' as SqlDialect }
    expect(() => adapter.serialize({ field: 'id', op: '$eq', value: 1 }, options)).toThrow(/Unknown dialect 'postgresql'/)
  })

  it('throws on unsupported operator', () => {
    const applier = adapter.serialize({ field: 'name', op: '$bogus', value: 'x' } as unknown as Condition)
    expect(() => applier(users)).toThrow(/Unsupported operator/)
  })
})
