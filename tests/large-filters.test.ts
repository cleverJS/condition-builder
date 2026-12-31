import knex from 'knex'
import { DummyDriver, Kysely, MssqlAdapter, MssqlIntrospector, MssqlQueryCompiler } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { Condition, EKendoOperator, KendoFilter, KendoFilterAdapter } from '../src'

import { forKnex, forKysely } from './support/adapters'
import { DATABASES, ILiveDatabase } from './support/databases'
import { IRun, runsOn } from './support/runs'

/**
 * docs/client-filters.md, "Limit the size of a filter": a filter at the default limit also runs on PostgreSQL, MySQL and
 * SQL Server. SQLite runs a long list, and text filters at the limit that the page advises. SQL Server counts the
 * parameters of a query, and SQLite the depth of its expression.
 */

describe('a value of a filter costs one parameter at most on SQL Server', () => {
  const db = knex({ client: 'mssql' })
  const kysely = new Kysely<any>({
    dialect: {
      createAdapter: () => new MssqlAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (instance) => new MssqlIntrospector(instance),
      createQueryCompiler: () => new MssqlQueryCompiler(),
    },
  })

  it.each(Object.values(EKendoOperator))('%s', (operator) => {
    const values = operator === 'in' ? ['a', 'b', 'c'] : ['a']
    const filter = { field: 'name', operator, value: operator === 'in' ? values : 'a' } as KendoFilter
    const condition = new KendoFilterAdapter({ maxValues: values.length }).deserialize(filter, { fields: ['name'] }).build()

    expect(forKnex('mssql', condition)(db('t')).toSQL().bindings.length).toBeLessThanOrEqual(values.length)
    expect(forKysely('mssql', condition)(kysely.selectFrom('t').selectAll()).compile().parameters.length).toBeLessThanOrEqual(values.length)
  })
})

const TABLE = 'cb_large_filters'
const ROWS = [
  { id: 1, tenant: 7, name: 'a word 5 b' },
  { id: 2, tenant: 7, name: 'id 3' },
  { id: 3, tenant: 7, name: 'other' },
  { id: 4, tenant: 8, name: 'word 5' },
]
const ENTITY = {
  name: 'LargeFilterRow',
  tableName: TABLE,
  properties: { id: { type: 'number', primary: true }, tenant: { type: 'number' }, name: { type: 'string' } },
}

const contains = (count: number): object[] =>
  Array.from({ length: count }, (_, index) => ({ field: 'name', operator: 'contains', value: `word ${index}` }))
const inList = (count: number): object => ({ field: 'name', operator: 'in', value: Array.from({ length: count }, (_, index) => `id ${index}`) })
const or = (...filters: object[]): object => ({ logic: 'or', filters })
/** The nested group stands first, so that its depth adds to that of every test after it. */
const nested = (levels: number, tests: number): object =>
  Array.from({ length: levels - 1 }).reduce<object>((inner) => or(inner, ...contains(Math.floor(tests / levels))), or(...contains(tests / levels)))

const AT_THE_DEFAULT_LIMIT: Array<[string, object, number[]]> = [
  ['2000 text filters in one group', or(...contains(2000)), [1]],
  ['1000 text filters and a list of 1000 values', or(...contains(1000), inList(1000)), [1, 2]],
  ['a list of 2000 values', inList(2000), [2]],
]
const FOR_SQLITE: Array<[string, object, number[]]> = [
  ['900 text filters in one group', or(...contains(900)), [1]],
  ['882 text filters in 49 levels', nested(49, 882), [1]],
  ['a list of 2000 values', inList(2000), [2]],
]

describe.each(DATABASES)('$label', ({ dialect, skipReason, create }) => {
  describe.skipIf(skipReason !== null)('a filter that the limits let through', () => {
    let db: ILiveDatabase

    beforeAll(async () => {
      db = await create()
      await db.knex.schema.dropTableIfExists(TABLE)
      await db.knex.schema.createTable(TABLE, (t) => {
        t.integer('id').primary()
        t.integer('tenant')
        t.string('name', 100)
      })
      await db.knex(TABLE).insert(ROWS)
    }, 60_000)

    afterAll(async () => {
      await db?.knex.schema.dropTableIfExists(TABLE)
      await db?.destroy()
    })

    describe.each(runsOn(dialect, () => db, ENTITY))('$name', ({ open }) => {
      let run: IRun

      beforeAll(async () => {
        run = await open()
      }, 60_000)

      afterAll(() => run?.close?.())

      it.each(dialect === 'sqlite' ? FOR_SQLITE : AT_THE_DEFAULT_LIMIT)('%s', { timeout: 60_000 }, async (_name, filter, ids) => {
        const ofTheServer = Array.from({ length: 97 }, (_, index) => index)
        const condition: Condition = new KendoFilterAdapter()
          .deserialize(filter as KendoFilter, { fields: ['name'] })
          .where('tenant')
          .eq(7)
          .where('id')
          .in(ofTheServer)
          .build()

        expect(await run.find(condition)).toEqual(ids)
      })
    })
  })
})
