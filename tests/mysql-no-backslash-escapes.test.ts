import knex, { Knex } from 'knex'
import { Kysely, MysqlDialect, sql } from 'kysely'
import { createPool } from 'mysql2'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { Condition, ConditionItem } from '../src'

import { forKnex, forKysely } from './support/adapters'
import { DATABASES, ILiveDatabase } from './support/databases'

/**
 * docs/library-workarounds.md: in the SQL mode NO_BACKSLASH_ESCAPES a backslash in a quoted text is
 * an ordinary character. The driver has to know that, because it writes the values into the SQL.
 */

const TABLE = 'cb_mysql_mode'
const ROWS = Object.entries({ 1: "O'Brien", 2: '50% off', 3: '500 off', 4: 'C:\\Temp', 5: 'C:/Temp', 6: 'plain', 7: 'Computer\\' }).map(
  ([id, name]) => ({ id: Number(id), name })
)

const ITEMS: Array<[string, ConditionItem, number[]]> = [
  ['a text with an apostrophe', { field: 'name', op: '$eq', value: "O'Brien" }, [1]],
  ['a text that tries to leave its quotes', { field: 'name', op: '$eq', value: "' or 1=1 -- " }, []],
  ['a text with a backslash', { field: 'name', op: '$eq', value: 'C:\\Temp' }, [4]],
  ['a pattern with an apostrophe', { field: 'name', op: '$like', value: "%O'B%" }, [1]],
  ['a pattern with an escaped %', { field: 'name', op: '$like', value: '%50\\%%' }, [2]],
  ['a pattern with an escaped backslash', { field: 'name', op: '$like', value: '%:\\\\T%' }, [4]],
  ['a pattern with an unfinished escape', { field: 'name', op: '$like', value: '%r\\' }, [7]],
  ['a negated pattern', { field: 'name', op: '$notlike', value: '%50\\%%' }, [1, 3, 4, 5, 6, 7]],
]

const { create, skipReason } = DATABASES.find(({ dialect }) => dialect === 'mysql')!

describe.skipIf(skipReason !== null)('MySQL in the mode NO_BACKSLASH_ESCAPES', () => {
  // Only for the connections of kn and ky: other tests use the same server
  const SET_MODE = "set session sql_mode = concat(@@sql_mode, ',NO_BACKSLASH_ESCAPES')"
  let db: ILiveDatabase
  let kn: Knex
  let ky: Kysely<any>

  beforeAll(async () => {
    // The rows go in through a connection without the mode. So a driver that quotes them wrong fails the tests below
    db = await create()
    await db.knex.schema.dropTableIfExists(TABLE)
    await db.knex.schema.createTable(TABLE, (t) => {
      t.integer('id').primary()
      t.string('name', 50)
    })
    await db.knex(TABLE).insert(ROWS)

    const url = process.env.CB_TEST_MYSQL_URL!
    kn = knex({
      client: 'mysql2',
      connection: url,
      pool: { min: 0, max: 2, afterCreate: (connection: any, done: (error?: Error) => void) => connection.query(SET_MODE, done) },
    })
    const pool = createPool({ uri: url, connectionLimit: 2 })
    pool.on('connection', (connection) => connection.query(SET_MODE))
    ky = new Kysely<any>({ dialect: new MysqlDialect({ pool }) })
  }, 60_000)

  afterAll(async () => {
    await kn?.destroy()
    await ky?.destroy()
    await db?.knex.schema.dropTableIfExists(TABLE)
    await db?.destroy()
  })

  const ADAPTERS: Array<[string, () => Promise<unknown>, (condition: Condition) => Promise<Array<{ id: number }>>]> = [
    ['Knex', async () => (await kn.select(kn.raw('@@sql_mode as mode')))[0], (c) => kn(TABLE).select('id').orderBy('id').modify(forKnex('mysql', c))],
    [
      'Kysely',
      async () => (await sql`select @@sql_mode as mode`.execute(ky)).rows[0],
      (c) => forKysely('mysql', c)(ky.selectFrom(TABLE).select('id').orderBy('id')).execute() as Promise<Array<{ id: number }>>,
    ],
  ]

  describe.each(ADAPTERS)('%s', (_name, session, find) => {
    it('the connection is in this mode', async () => {
      expect(await session()).toEqual({ mode: expect.stringContaining('NO_BACKSLASH_ESCAPES') })
    })

    it.each(ITEMS)('%s', async (_case, condition, ids) => {
      expect((await find(condition)).map(({ id }) => id)).toEqual(ids)
    })
  })
})
