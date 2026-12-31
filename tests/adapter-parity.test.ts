import type { SqlEntityManager } from '@mikro-orm/postgresql'
import type { Knex } from 'knex'
import type { Kysely } from 'kysely'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import {
  Condition,
  ConditionBuilder,
  ConditionItem,
  EKendoOperator,
  FieldNameMapping,
  isConditionGroup,
  KendoFilterAdapter,
  KendoOperator,
  SqlDialect,
} from '../src'
import { KNOWN_OPERATORS } from '../src/utils'

import { forKnex, forKysely, forMikroOrm } from './support/adapters'
import { day, IRow, ROWS, selects } from './support/condition-model'
import { DATABASES, ILiveDatabase } from './support/databases'
import { IMikroOrm, MikroVersion, openMikroOrm } from './support/mikro-orm'

/**
 * The promise of the library: one condition selects the same rows through every adapter on every
 * database. A new operator, value type or input class needs a row in ITEMS or KENDO.
 */

const TABLE = 'cb_adapter_parity'
const ALL_IDS = ROWS.map((row) => row.id)

const item = (field: string, op: string, value?: unknown): ConditionItem =>
  (value === undefined ? { field, op } : { field, op, value }) as ConditionItem

const PATTERNS: Array<[string, string]> = [
  ['wildcards', 'a_b%'],
  ['escaped _', '%a\\_b%'],
  ['escaped %', '%100\\%%'],
  ['escaped [', '%\\[a]%'],
  ['escaped class', '%\\[^a-z]%'],
  ['escaped backslash', '%\\\\%'],
  ['escaped backslash at the end', '%\\\\'],
  ['escaped backslash before LF', '%\\\\\n%'],
  ['escaped backslash before CR LF', '%\\\\\r\n%'],
  ['unfinished escape at the end', '%\\'],
  ['unfinished escape after an escaped backslash', '%s\\\\\\'],
  ['escaped non-Latin', '%имя\\_%'],
]

const ITEMS: Array<[string, ConditionItem]> = [
  ['$eq text', item('code', '$eq', 'aa')],
  ['$eq empty text', item('name', '$eq', '')],
  ['$eq text with ? : $', item('name', '$eq', "it's ? :x $1")],
  ['$eq non-Latin text', item('name', '$eq', 'имя_файла')],
  ['$eq zero', item('qty', '$eq', 0)],
  ['$eq true', item('active', '$eq', true)],
  ['$eq false', item('active', '$eq', false)],
  ['$eq Date', item('created', '$eq', day(2))],
  ['$eq null', item('name', '$eq', null)],
  ['$ne text', item('code', '$ne', 'aa')],
  ['$ne true', item('active', '$ne', true)],
  ['$ne null', item('qty', '$ne', null)],
  ['$gt number', item('qty', '$gt', 5)],
  ['$gt text', item('code', '$gt', 'cc')],
  ['$gte number', item('qty', '$gte', 5)],
  ['$gte Date', item('created', '$gte', day(9))],
  ['$lt number', item('qty', '$lt', 5)],
  ['$lte number', item('qty', '$lte', 5)],
  ['$in text', item('code', '$in', ['aa', 'bb'])],
  ['$in numbers', item('qty', '$in', [0, 10])],
  ['$in empty', item('code', '$in', [])],
  ['$notin text', item('code', '$notin', ['aa'])],
  ['$notin empty', item('code', '$notin', [])],
  ['$nin numbers', item('qty', '$nin', [10])],
  ['$nin empty', item('qty', '$nin', [])],
  ['$between numbers', item('qty', '$between', [0, 5])],
  ['$between Dates', item('created', '$between', [day(2), day(4)])],
  ['$notbetween numbers', item('qty', '$notbetween', [0, 5])],
  ['$isnull', item('qty', '$isnull')],
  ['$notnull', item('created', '$notnull')],
  ...['$like', '$notlike', '$ilike', '$notilike'].flatMap((op) =>
    PATTERNS.map(([name, pattern]): [string, ConditionItem] => [`${op} ${name}`, item('name', op, pattern)])
  ),
]

type KendoCase = [operator: KendoOperator, field: keyof IRow, value: unknown, matches: (cell: any) => boolean]

const text =
  (matches: (cell: string) => boolean) =>
  (cell: string | null): boolean =>
    cell !== null && matches(cell.toLowerCase())

const KENDO: KendoCase[] = [
  ['eq', 'qty', 5, (cell) => cell === 5],
  ['eq', 'qty', null, (cell) => cell === null],
  ['neq', 'qty', 5, (cell) => cell !== null && cell !== 5],
  ['neq', 'qty', null, (cell) => cell !== null],
  ['lt', 'qty', 5, (cell) => cell !== null && cell < 5],
  ['lte', 'qty', 5, (cell) => cell !== null && cell <= 5],
  ['gt', 'qty', 5, (cell) => cell !== null && cell > 5],
  ['gte', 'qty', 5, (cell) => cell !== null && cell >= 5],
  ['in', 'qty', [5, 10], (cell) => cell === 5 || cell === 10],
  ['in', 'code', ['aa', 'bb'], (cell) => cell === 'aa' || cell === 'bb'],
  ['in', 'qty', [], () => false],
  ['isnull', 'name', undefined, (cell) => cell === null],
  ['isnotnull', 'name', undefined, (cell) => cell !== null],
  ['isempty', 'name', undefined, (cell) => cell === ''],
  ['isnotempty', 'name', undefined, (cell) => cell !== null && cell !== ''],
  ['isnullorempty', 'name', undefined, (cell) => cell === null || cell === ''],
  ['isnotnullorempty', 'name', undefined, (cell) => cell !== null && cell !== ''],
  ...['a_b', '100%', '[a]', '\\', '\\\n'].flatMap((value): KendoCase[] => {
    const typed = value.toUpperCase()
    return [
      ['contains', 'name', typed, text((cell) => cell.includes(value))],
      ['doesnotcontain', 'name', typed, text((cell) => !cell.includes(value))],
      ['startswith', 'name', typed, text((cell) => cell.startsWith(value))],
      ['doesnotstartwith', 'name', typed, text((cell) => !cell.startsWith(value))],
      ['endswith', 'name', typed, text((cell) => cell.endsWith(value))],
      ['doesnotendwith', 'name', typed, text((cell) => !cell.endsWith(value))],
    ]
  }),
]

interface ICase {
  name: string
  /** Called inside the test, so that a conversion that throws fails its own rows and not the whole file. */
  build: () => Condition
  matches: (row: IRow, dialect: SqlDialect) => boolean
  bindsBooleanOrDate?: boolean
}

const isBooleanOrDate = (value: unknown): boolean => typeof value === 'boolean' || value instanceof Date

const CASES: ICase[] = [
  ...ITEMS.map(([name, condition]): ICase => ({
    name,
    build: () => condition,
    matches: (row, dialect) => selects(row, condition, dialect),
    bindsBooleanOrDate: 'value' in condition && [condition.value].flat().some(isBooleanOrDate),
  })),
  ...KENDO.map(([operator, field, value, matches]): ICase => ({
    name: `Kendo ${operator} ${JSON.stringify(value) ?? ''}`.trim(),
    build: () => new KendoFilterAdapter().deserialize({ field, operator, value }, { fields: [field] }).build(),
    matches: (row) => matches(row[field]),
  })),
  {
    name: 'where() after from({ $or }) narrows the filter',
    build: () =>
      ConditionBuilder.from({ $or: [item('code', '$eq', 'aa'), item('code', '$eq', 'bb')] })
        .where('qty', '$gt', 4)
        .build(),
    matches: ({ code, qty }) => (code === 'aa' || code === 'bb') && qty !== null && qty > 4,
  },
  {
    name: '{ $gte, $lte } on one field inside orGroup() is a range',
    build: () =>
      ConditionBuilder.create()
        .orGroup((group) => group.where({ qty: { $gte: 3, $lte: 5 } }))
        .build(),
    matches: ({ qty }) => qty !== null && qty >= 3 && qty <= 5,
  },
]

interface IPosition {
  name: string
  place: (condition: Condition) => Condition
  /** Whether a row is selected, given whether the condition alone selects it. */
  selected: (hit: boolean, id: number) => boolean
  fieldMapping?: FieldNameMapping
  /** The query already has the condition `id <= upTo`. */
  upTo?: number
  usesTableName?: true
}

const is = (id: number): ConditionItem => item('id', '$eq', id)
const isNot = (id: number): ConditionItem => item('id', '$ne', id)

function renamed(condition: Condition, name: (field: string) => string): Condition {
  if (!isConditionGroup(condition)) return { ...condition, field: name(condition.field) }
  const children = (condition.$and ?? condition.$or)!.map((child) => renamed(child, name))
  return condition.$and ? { $and: children } : { $or: children }
}
const API_NAMES = Object.fromEntries(Object.keys(ROWS[0]).map((field) => [`api_${field}`, field]))
const apiName = (field: string): string => (field === 'code' ? field : `api_${field}`)

const POSITIONS: IPosition[] = [
  { name: 'alone', place: (condition) => condition, selected: (hit) => hit },
  { name: 'second in $and', place: (condition) => ({ $and: [isNot(1), condition] }), selected: (hit, id) => id !== 1 && hit },
  { name: 'second in $or', place: (condition) => ({ $or: [is(1), condition] }), selected: (hit, id) => id === 1 || hit },
  {
    name: 'in a group that is second in $or',
    place: (condition) => ({ $or: [is(1), { $and: [isNot(2), condition] }] }),
    selected: (hit, id) => id === 1 || (id !== 2 && hit),
  },
  {
    name: 'beside empty groups',
    place: (condition) => ({ $and: [{ $or: [] }, { $and: [{ $or: [] }] }, { $or: [condition, { $and: [] }] }] }),
    selected: (hit) => hit,
  },
  {
    name: 'with every field renamed by fieldMapping',
    place: (condition) => renamed({ $and: [isNot(1), { $or: [is(2), { $and: [isNot(3), condition] }] }] }, apiName),
    selected: (hit, id) => id !== 1 && (id === 2 || (id !== 3 && hit)),
    // An empty name means "not mapped"
    fieldMapping: { ...API_NAMES, code: '' },
  },
  {
    name: 'with every field as table.column',
    place: (condition) => renamed({ $or: [is(1), condition] }, (field) => `${TABLE}.${field}`),
    selected: (hit, id) => id === 1 || hit,
    usesTableName: true,
  },
  {
    name: 'in $or on a query that already has a condition',
    place: (condition) => ({ $or: [condition, is(13)] }),
    selected: (hit, id) => id <= 6 && hit,
    upTo: 6,
  },
]

interface IAdapterRun {
  find(condition: Condition, position?: Pick<IPosition, 'fieldMapping' | 'upTo'>): Promise<number[]>
  setQty(condition: Condition, qty: number): Promise<number>
  remove(condition: Condition): Promise<number>
  close?(): Promise<void>
}

const ids = (rows: Array<{ id: number }>): number[] => rows.map((row) => Number(row.id))

interface IKnexQueries {
  select(): Knex.QueryBuilder
  update(qty: number): Knex.QueryBuilder
  remove(): Knex.QueryBuilder
}

function knexRun(dialect: SqlDialect, queries: IKnexQueries): IAdapterRun {
  return {
    async find(condition, { fieldMapping, upTo } = {}) {
      const query = queries.select().orderBy('id')
      if (upTo !== undefined) void query.where('id', '<=', upTo)
      return ids(await query.modify(forKnex(dialect, condition, fieldMapping)))
    },
    setQty: async (condition, qty) => queries.update(qty).modify(forKnex(dialect, condition)),
    remove: async (condition) => queries.remove().modify(forKnex(dialect, condition)),
  }
}

const plainKnex = ({ knex }: ILiveDatabase): IKnexQueries => ({
  select: () => knex(TABLE).select('id'),
  update: (qty) => knex(TABLE).update({ qty }),
  remove: () => knex(TABLE).delete(),
})

function mikroOrmKnex({ orm, entity }: IMikroOrm): IKnexQueries {
  const builder = () => (orm.em.fork() as unknown as SqlEntityManager).createQueryBuilder<IRow>(entity)
  // MikroORM 6 brings its own Knex. The types of two versions of Knex do not fit each other, the queries do
  const own = (query: unknown): Knex.QueryBuilder => query as Knex.QueryBuilder
  return {
    select: () => own(builder().select('id').getKnexQuery()),
    update: (qty) => own(builder().update({ qty }).getKnexQuery()),
    remove: () => own(builder().delete().getKnexQuery()),
  }
}

async function mikroOrmKysely({ orm }: IMikroOrm): Promise<Kysely<any>> {
  // MikroORM 7 connects on its first query. Before that, getKysely() throws on MySQL
  await orm.connect()
  return (orm.em as unknown as { getKysely(): Kysely<any> }).getKysely()
}

function kyselyRun(dialect: SqlDialect, kysely: Kysely<any>): IAdapterRun {
  return {
    async find(condition, { fieldMapping, upTo } = {}) {
      const query = kysely.selectFrom(TABLE).select('id').orderBy('id')
      return ids(await forKysely(dialect, condition, fieldMapping)(upTo === undefined ? query : query.where('id', '<=', upTo)).execute())
    },
    async setQty(condition, qty) {
      const result = await forKysely(dialect, condition)(kysely.updateTable(TABLE).set({ qty })).executeTakeFirstOrThrow()
      return Number(result.numUpdatedRows)
    },
    async remove(condition) {
      const result = await forKysely(dialect, condition)(kysely.deleteFrom(TABLE)).executeTakeFirstOrThrow()
      return Number(result.numDeletedRows)
    },
  }
}

const ENTITY = {
  name: 'ParityRow',
  tableName: TABLE,
  properties: {
    id: { type: 'number', primary: true },
    name: { type: 'string', nullable: true },
    code: { type: 'string', nullable: true },
    qty: { type: 'number', nullable: true },
    active: { type: 'boolean', nullable: true },
    created: { type: 'Date', nullable: true },
  },
}

function mikroOrmRun(dialect: SqlDialect, { orm, entity }: IMikroOrm): IAdapterRun {
  return {
    async find(condition, { fieldMapping, upTo } = {}) {
      const filter = forMikroOrm(dialect, condition, fieldMapping)
      const where = upTo === undefined ? filter : { $and: [{ id: { $lte: upTo } }, filter] }
      return ids((await orm.em.fork().find(entity, where, { fields: ['id'], orderBy: { id: 'asc' } })) as Array<{ id: number }>)
    },
    setQty: (condition, qty) => orm.em.fork().nativeUpdate(entity, forMikroOrm(dialect, condition), { qty }),
    remove: (condition) => orm.em.fork().nativeDelete(entity, forMikroOrm(dialect, condition)),
  }
}

interface IAdapter {
  name: string
  open(): Promise<IAdapterRun>
  /** MikroORM filters by property names, and its queries give the table an alias. */
  hidesTableName?: true
}

function adaptersOn(dialect: SqlDialect, db: () => ILiveDatabase): IAdapter[] {
  const direct: IAdapter[] = [
    { name: 'Knex', open: async () => knexRun(dialect, plainKnex(db())) },
    { name: 'Kysely', open: async () => kyselyRun(dialect, db().kysely) },
  ]
  if (dialect === 'sqlite') return direct

  const through = (version: MikroVersion, run: (mikro: IMikroOrm) => IAdapterRun | Promise<IAdapterRun>) => async () => {
    const mikro = await openMikroOrm(version, dialect, ENTITY)
    return { ...(await run(mikro)), close: () => mikro.orm.close() }
  }
  return [
    ...direct,
    { name: 'MikroORM 6', open: through(6, (mikro) => mikroOrmRun(dialect, mikro)), hidesTableName: true },
    { name: 'MikroORM 7', open: through(7, (mikro) => mikroOrmRun(dialect, mikro)), hidesTableName: true },
    { name: 'Knex on a MikroORM 6 query', open: through(6, (mikro) => knexRun(dialect, mikroOrmKnex(mikro))), hidesTableName: true },
    { name: 'Kysely from MikroORM 7', open: through(7, async (mikro) => kyselyRun(dialect, await mikroOrmKysely(mikro))) },
  ]
}

const WRITES: Array<[string, Condition, number[]]> = [
  ['$like on escaped text', item('name', '$like', '%100\\%%'), [4]],
  ['$notlike on escaped text', item('name', '$notlike', '%100\\%%'), [1, 2, 3, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17]],
  ['$notlike on an unfinished escape', item('name', '$notlike', '%\\'), [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 15, 16, 17]],
  ['$ilike on a backslash before a line break', item('name', '$ilike', '%\\\\\n%'), [15]],
  ['a top-level $or', { $or: [item('qty', '$isnull'), item('code', '$eq', 'bb')] }, [2, 5, 8]],
]

it('every operator and every Kendo operator has a row', () => {
  expect(new Set(ITEMS.map(([, { op }]) => op))).toEqual(KNOWN_OPERATORS)
  expect(new Set(KENDO.map(([operator]) => operator))).toEqual(new Set(Object.values(EKendoOperator)))
})

for (const factory of DATABASES) {
  const { dialect, label, skipReason } = factory

  describe.skipIf(skipReason !== null)(skipReason ? `${label} (skipped: ${skipReason})` : label, () => {
    let db: ILiveDatabase

    beforeAll(async () => {
      db = await factory.create()
      await db.knex.schema.dropTableIfExists(TABLE)
      await db.knex.schema.createTable(TABLE, (t) => {
        t.integer('id').primary()
        t.string('name', 100)
        t.string('code', 100)
        t.integer('qty')
        t.boolean('active')
        t.datetime('created')
      })
      await db.knex(TABLE).insert(ROWS)
    }, 60_000)

    afterAll(async () => {
      await db?.knex.schema.dropTableIfExists(TABLE)
      await db?.destroy()
    })

    describe.each(adaptersOn(dialect, () => db))('$name', ({ name: adapter, open, hidesTableName }) => {
      const positions = POSITIONS.filter(({ usesTableName }) => !(usesTableName && hidesTableName))
      let run: IAdapterRun

      beforeAll(async () => {
        run = await open()
      }, 60_000)

      afterAll(() => run?.close?.())

      for (const { name, build, matches, bindsBooleanOrDate } of CASES) {
        const refused = adapter === 'Kysely' && dialect === 'sqlite' && bindsBooleanOrDate

        describe(refused ? `${name} (known defect: Kysely does not convert the value for better-sqlite3)` : name, () => {
          for (const { name: position, place, selected, ...query } of positions) {
            it(position, async () => {
              const found = run.find(place(build()), query)
              if (refused) return expect(found).rejects.toThrow(/SQLite3 can only bind/)
              expect(await found).toEqual(ROWS.filter((row) => selected(matches(row, dialect), row.id)).map((row) => row.id))
            })
          }
        })
      }

      it('empty groups alone select every row', async () => {
        for (const empty of [{ $and: [] }, { $or: [] }, { $and: [{ $or: [] }] }]) {
          expect(await run.find(empty), JSON.stringify(empty)).toEqual(ALL_IDS)
        }
      })

      describe('writes', () => {
        afterEach(async () => {
          await db.knex(TABLE).delete()
          await db.knex(TABLE).insert(ROWS)
        })

        it.each(WRITES)('update with %s changes exactly the matching rows', async (_name, condition, matching) => {
          expect(await run.setQty(condition, 77)).toBe(matching.length)
          expect(await db.knex(TABLE).where('qty', 77).orderBy('id').pluck('id')).toEqual(matching)
        })

        it.each(WRITES)('delete with %s leaves exactly the other rows', async (_name, condition, matching) => {
          expect(await run.remove(condition)).toBe(matching.length)
          expect(await db.knex(TABLE).orderBy('id').pluck('id')).toEqual(ALL_IDS.filter((id) => !matching.includes(id)))
        })
      })
    })
  })
}
