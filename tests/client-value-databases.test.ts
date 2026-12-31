import type { Knex } from 'knex'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { Condition, FieldTypes, IDeserializationOptions, KendoFilter, KendoFilterAdapter, KendoOperator, SqlDialect } from '../src'

import { forKnex, forKysely, forMikroOrm } from './support/adapters'
import { DATABASES, ILiveDatabase } from './support/databases'
import { IMikroOrm, openMikroOrm } from './support/mikro-orm'

/**
 * What a value of a client does in a real query, with and without the option `types`. The server adds its own condition to
 * every filter: the caller may see only the rows of its own tenants, not those of tenant 8.
 */

const TABLE = 'cb_client_value'
/** Three, so that SQL Server and MySQL test the title first. With fewer they test the tenant first, and nothing fails. */
const TENANTS = [7, 9, 11]

/**
 * Every title of tenant 7 is a number, so a comparison that fails did so because of the row of tenant 8.
 * `rate` and `ratio` hold numbers that JavaScript writes with an exponent, and `word` holds a flag as a word.
 */
const ROWS = [
  { id: 1, tenant: 7, title: '5', qty: 5, price: 1.5, score: 0.25, paid: true, made: '2026-01-01', rate: 5e-7, ratio: 5e-7, word: 'true' },
  { id: 2, tenant: 7, title: '15', qty: 15, price: 10, score: 2.5, paid: false, made: '2026-01-02', rate: 1.5e-9, ratio: 1.5e-9, word: 'false' },
  { id: 3, tenant: 7, title: '1', qty: 100, price: 10.01, score: 1000, paid: true, made: '2026-01-03', rate: 2, ratio: 2, word: '1' },
  { id: 4, tenant: 8, title: 'no number', qty: 5, price: 1.5, score: 0.25, paid: true, made: '2026-01-02', rate: 5e-7, ratio: 5e-7, word: 'true' },
]

const FIELDS = ['title', 'qty', 'price', 'score', 'paid', 'made', 'rate', 'ratio', 'word', { EntryId: 'id' }]
const NUMBERS = { id: 'number', qty: 'number', price: 'number', score: 'number', rate: 'number', ratio: 'number' } as const
const TYPES: FieldTypes = { ...NUMBERS, paid: 'boolean', made: 'date', word: 'text' }
const WITHOUT: IDeserializationOptions = { fields: FIELDS }
const WITH: IDeserializationOptions = { fields: FIELDS, types: TYPES }

type Filter = [field: string, operator: KendoOperator, value: unknown, ids: number[]]

const ORDINARY: Filter[] = [
  ['title', 'eq', '15', [2]],
  ['title', 'contains', '5', [1, 2]],
  ['EntryId', 'eq', 2, [2]],
  ['EntryId', 'in', [1, 3], [1, 3]],
  ['qty', 'eq', 15, [2]],
  ['qty', 'eq', '15', [2]],
  ['qty', 'neq', 5, [2, 3]],
  // As text, 100 comes before 15
  ['qty', 'gt', 15, [3]],
  ['qty', 'in', [5, 100], [1, 3]],
  ['price', 'eq', 1.5, [1]],
  ['price', 'lte', 10, [1, 2]],
  ['price', 'in', [1.5, 10.01], [1, 3]],
  ['score', 'eq', 0.25, [1]],
  ['score', 'gte', 2.5, [2, 3]],
  ['rate', 'eq', 5e-7, [1]],
  ['rate', 'lt', 5e-7, [2]],
  ['rate', 'in', [5e-7, 1.5e-9], [1, 2]],
  ['ratio', 'eq', 5e-7, [1]],
  ['ratio', 'lt', 5e-7, [2]],
  ['ratio', 'in', [5e-7, 1.5e-9], [1, 2]],
  ['paid', 'eq', true, [1, 3]],
  ['paid', 'neq', true, [2]],
  ['paid', 'eq', false, [2]],
  ['made', 'eq', '2026-01-02', [2]],
  ['made', 'lt', '2026-01-02', [1]],
  ['made', 'gte', '2026-01-02', [2, 3]],
]

/** A value of a type that the column of text does not have. */
const FOR_TEXT: Filter[] = [
  ['title', 'eq', 5, [1]],
  ['title', 'eq', true, [3]],
  ['title', 'in', [5, 15], [1, 2]],
]

/** A flag for the column of words: the rows with the type 'text', and those without a type. */
const FOR_WORDS: Array<[filter: Filter, without: number[]]> = [
  [['word', 'eq', true, [1]], [3]],
  [
    ['word', 'neq', true, [2, 3]],
    [1, 2],
  ],
  [['word', 'eq', false, [2]], []],
]

const nameOf = ([field, operator, value]: Filter): string => `${field} ${operator} ${JSON.stringify(value)}`

function conditionOf([field, operator, value]: Filter, options: IDeserializationOptions): Condition {
  const filter: KendoFilter = { field, operator, value }
  return new KendoFilterAdapter().deserialize(filter, options).where('tenant').in(TENANTS).build()
}

interface IRun {
  find(condition: Condition): Promise<number[]>
  setQty(condition: Condition): Promise<unknown>
  remove(condition: Condition): Promise<unknown>
  close?(): Promise<void>
}

const ids = (rows: Array<{ id: number }>): number[] => rows.map(({ id }) => Number(id))

const ENTITY = {
  name: 'ClientValueRow',
  tableName: TABLE,
  properties: {
    id: { type: 'number', primary: true },
    tenant: { type: 'number' },
    title: { type: 'string' },
    qty: { type: 'number' },
    price: { type: 'decimal', precision: 18, scale: 2 },
    score: { type: 'double' },
    paid: { type: 'boolean' },
    made: { type: 'Date' },
    rate: { type: 'decimal', precision: 18, scale: 10 },
    ratio: { type: 'double' },
    word: { type: 'string' },
  },
}

function mikroOrmRun(dialect: SqlDialect, { orm, entity }: IMikroOrm): IRun {
  return {
    find: async (condition) =>
      ids((await orm.em.fork().find(entity, forMikroOrm(dialect, condition), { fields: ['id'], orderBy: { id: 'asc' } })) as Array<{ id: number }>),
    setQty: (condition) => orm.em.fork().nativeUpdate(entity, forMikroOrm(dialect, condition), { qty: 77 }),
    remove: (condition) => orm.em.fork().nativeDelete(entity, forMikroOrm(dialect, condition)),
    close: () => orm.close(),
  }
}

function runs(dialect: SqlDialect, db: () => ILiveDatabase): Array<{ name: string; open: () => Promise<IRun> | IRun }> {
  const query = (): Knex.QueryBuilder => db().knex(TABLE)
  const direct = [
    {
      name: 'Knex',
      open: (): IRun => ({
        find: async (condition) => ids(await query().select('id').orderBy('id').modify(forKnex(dialect, condition))),
        setQty: async (condition) => query().update({ qty: 77 }).modify(forKnex(dialect, condition)),
        remove: async (condition) => query().delete().modify(forKnex(dialect, condition)),
      }),
    },
    {
      name: 'Kysely',
      open: (): IRun => ({
        find: async (condition) =>
          ids((await forKysely(dialect, condition)(db().kysely.selectFrom(TABLE).select('id').orderBy('id')).execute()) as Array<{ id: number }>),
        setQty: (condition) => forKysely(dialect, condition)(db().kysely.updateTable(TABLE).set({ qty: 77 })).execute(),
        remove: (condition) => forKysely(dialect, condition)(db().kysely.deleteFrom(TABLE)).execute(),
      }),
    },
  ]
  if (dialect === 'sqlite') return direct
  return [
    ...direct,
    { name: 'MikroORM 6', open: async () => mikroOrmRun(dialect, await openMikroOrm(6, dialect, ENTITY)) },
    { name: 'MikroORM 7', open: async () => mikroOrmRun(dialect, await openMikroOrm(7, dialect, ENTITY)) },
  ]
}

const DATE_COLUMN: Record<SqlDialect, string> = { mssql: 'datetime2', mysql: 'datetime', postgres: 'timestamp', sqlite: 'date' }

for (const { dialect, label, skipReason, create } of DATABASES) {
  describe.skipIf(skipReason !== null)(skipReason ? `${label} (skipped: ${skipReason})` : label, () => {
    let db: ILiveDatabase

    beforeAll(async () => {
      db = await create()
      await db.knex.schema.dropTableIfExists(TABLE)
      await db.knex.schema.createTable(TABLE, (t) => {
        t.integer('id').primary()
        t.integer('tenant')
        t.string('title', 100)
        t.integer('qty')
        t.decimal('price', 18, 2)
        t.double('score')
        t.boolean('paid')
        t.specificType('made', DATE_COLUMN[dialect])
        t.decimal('rate', 18, 10)
        t.double('ratio')
        t.string('word', 10)
      })
      await db.knex(TABLE).insert(ROWS)
    }, 60_000)

    afterAll(async () => {
      await db?.knex.schema.dropTableIfExists(TABLE)
      await db?.destroy()
    })

    describe.each(runs(dialect, () => db))('$name', ({ name: adapter, open }) => {
      let run: IRun

      beforeAll(async () => {
        run = await open()
      }, 60_000)

      afterAll(() => run?.close?.())

      /** Without a type the value is text, and nothing is wrong. */
      const isRefused = ([field]: Filter): boolean => adapter === 'Kysely' && dialect === 'sqlite' && field === 'paid'
      const named = (filters: Filter[]): Array<[string, Filter]> => filters.map((filter) => [nameOf(filter), filter])

      it.each(named(ORDINARY.filter((filter) => !isRefused(filter))))('%s finds the same rows without a type and with it', async (_name, filter) => {
        expect(await run.find(conditionOf(filter, WITHOUT)), 'without').toEqual(filter[3])
        expect(await run.find(conditionOf(filter, WITH)), 'with').toEqual(filter[3])
      })

      it.each(named(ORDINARY.filter(isRefused)))(
        '%s finds its rows only without a type (known defect: Kysely does not convert the value for better-sqlite3)',
        async (_name, filter) => {
          expect(await run.find(conditionOf(filter, WITHOUT)), 'without').toEqual(filter[3])
          await expect(run.find(conditionOf(filter, WITH)), 'with').rejects.toThrow(/SQLite3 can only bind/)
        }
      )

      it.each(FOR_WORDS.map(([filter, without]) => [nameOf(filter), filter, without] as const))(
        "%s finds the words with the type 'text', and '1' and '0' without a type",
        async (_name, filter, without) => {
          expect(await run.find(conditionOf(filter, WITH)), 'with').toEqual(filter[3])
          expect(await run.find(conditionOf(filter, WITHOUT)), 'without').toEqual(without)
        }
      )

      describe('a value of another type for a column of text gives the rows of the caller, whatever the other rows hold', () => {
        const others = (own: number[]): number[] => ROWS.map(({ id }) => id).filter((id) => !own.includes(id))

        afterEach(async () => {
          await db.knex(TABLE).delete()
          await db.knex(TABLE).insert(ROWS)
        })

        it.each(FOR_TEXT.map((filter) => [nameOf(filter), filter] as const))('%s', async (_name, filter) => {
          const condition = conditionOf(filter, WITH)
          expect(await run.find(condition)).toEqual(filter[3])

          await run.setQty(condition)
          expect(await db.knex(TABLE).where('qty', 77).orderBy('id').pluck('id'), 'update').toEqual(filter[3])

          await run.remove(condition)
          expect(await db.knex(TABLE).orderBy('id').pluck('id'), 'delete').toEqual(others(filter[3]))
        })
      })

      if (dialect !== 'mssql') return

      describe('known costs on SQL Server of a field without a type', () => {
        it('a text is rounded to the digits of a decimal column, so 1.499 finds 1.50', async () => {
          const filter: Filter = ['price', 'eq', 1.499, []]
          expect(await run.find(conditionOf(filter, WITHOUT))).toEqual([1])
          expect(await run.find(conditionOf(filter, WITH))).toEqual([])
        })

        it('a fraction for a column of whole numbers is an error of the database', async () => {
          const filter: Filter = ['qty', 'gt', 5.5, []]
          await expect(run.find(conditionOf(filter, WITHOUT))).rejects.toThrow(/Conversion failed when converting the n?varchar value '5\.5'/)
          expect(await run.find(conditionOf(filter, WITH))).toEqual([2, 3])
        })
      })
    })
  })
}
