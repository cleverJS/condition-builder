import Database from 'better-sqlite3'
import knex from 'knex'
import { Kysely, SqliteDialect } from 'kysely'
import { describe, expect, it } from 'vitest'

import { Condition, KnexConditionAdapter, KyselyConditionAdapter, MikroOrmConditionAdapter } from '../src'

const ADAPTERS: Array<[string, new (options: any) => unknown]> = [
  ['KnexConditionAdapter', KnexConditionAdapter],
  ['KyselyConditionAdapter', KyselyConditionAdapter],
  ['MikroOrmConditionAdapter', MikroOrmConditionAdapter],
]

describe.each(ADAPTERS)('new %s()', (name, Adapter) => {
  it.each(['postgres', 'mysql', 'sqlite', 'mssql'])('accepts %s', (dialect) => {
    expect(new Adapter({ dialect })).toBeInstanceOf(Adapter)
  })

  it.each([
    [undefined, 'undefined'],
    [null, 'undefined'],
    [{}, 'undefined'],
    [{ dialect: null }, 'null'],
    [{ dialect: '' }, ''],
    [{ dialect: 'postgresql' }, 'postgresql'],
    [{ dialect: 'constructor' }, 'constructor'],
    [{ dialect: ['mysql'] }, 'mysql'],
  ])('refuses %j and names the adapter and the allowed values', (options, got) => {
    const message = `${name} needs the option 'dialect' (postgres | mysql | sqlite | mssql), got ${got}`
    expect(() => new Adapter(options)).toThrow(new Error(message))
  })
})

it('the compiler refuses a missing and an unknown dialect', () => {
  const calls = [
    // @ts-expect-error
    () => new KnexConditionAdapter(),
    // @ts-expect-error
    () => new KnexConditionAdapter({}),
    // @ts-expect-error
    () => new KnexConditionAdapter({ dialect: 'postgresql' }),
    // @ts-expect-error
    () => new KyselyConditionAdapter(),
    // @ts-expect-error
    () => new KyselyConditionAdapter({}),
    // @ts-expect-error
    () => new KyselyConditionAdapter({ dialect: 'postgresql' }),
    // @ts-expect-error
    () => new MikroOrmConditionAdapter(),
    // @ts-expect-error
    () => new MikroOrmConditionAdapter({}),
    // @ts-expect-error
    () => new MikroOrmConditionAdapter({ dialect: 'postgresql' }),
  ]
  for (const call of calls) {
    expect(call).toThrow("needs the option 'dialect'")
  }
})

it('the compiler refuses a dialect in serialize(), and at run time it changes nothing', () => {
  const condition: Condition = { field: 'name', op: '$ilike', value: 'a%' }
  const knexQuery = knex({ client: 'pg' })('t')
  const kyselyQuery = new Kysely<any>({ dialect: new SqliteDialect({ database: new Database(':memory:') }) }).selectFrom('t')

  // @ts-expect-error
  const applyKnex = new KnexConditionAdapter({ dialect: 'postgres' }).serialize(condition, { dialect: 'mysql' })
  // @ts-expect-error
  const applyKysely = new KyselyConditionAdapter({ dialect: 'postgres' }).serialize(condition, { dialect: 'mysql' })
  // @ts-expect-error
  const filter = new MikroOrmConditionAdapter({ dialect: 'postgres' }).serialize(condition, { dialect: 'mysql' })

  expect(applyKnex(knexQuery).toSQL().sql).toContain(' ilike ')
  expect(applyKysely(kyselyQuery).compile().sql).toContain(' ilike ')
  expect(filter).toEqual({ name: { $ilike: 'a%' } })
})
