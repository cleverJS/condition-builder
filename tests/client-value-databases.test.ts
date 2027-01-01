import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import {
  Condition,
  ConditionInputError,
  FieldTypes,
  IDeserializationOptions,
  KendoFilter,
  KendoFilterAdapter,
  KendoOperator,
  SqlDialect,
} from '../src'

import { DATABASES, ILiveDatabase } from './support/databases'
import { DATE_COLUMN, IRun, runsOn } from './support/runs'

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
 * `email` holds each address in its stored form: trimmed and in lower case.
 */
const ROWS = [
  { id: 1, tenant: 7, title: '5', qty: 5, price: 1.5, score: 0.25, paid: true, made: '2026-01-01', rate: 5e-7, ratio: 5e-7, word: 'true' },
  { id: 2, tenant: 7, title: '15', qty: 15, price: 10, score: 2.5, paid: false, made: '2026-01-02', rate: 1.5e-9, ratio: 1.5e-9, word: 'false' },
  { id: 3, tenant: 7, title: '1', qty: 100, price: 10.01, score: 1000, paid: true, made: '2026-01-03', rate: 2, ratio: 2, word: '1' },
  { id: 4, tenant: 8, title: 'no number', qty: 5, price: 1.5, score: 0.25, paid: true, made: '2026-01-02', rate: 5e-7, ratio: 5e-7, word: 'true' },
].map((row, index) => ({ ...row, email: ['ann@example.com', 'bob@example.com', 'cy@example.com', 'ann@example.com'][index] }))

const FIELDS = ['title', 'qty', 'price', 'score', 'paid', 'made', 'rate', 'ratio', 'word', 'email', { EntryId: 'id' }]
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
    email: { type: 'string' },
  },
}

const BIGINT_TABLE = 'cb_client_bigint'
/** The third and the fourth are one number in JavaScript. */
const BIGINTS = ['15', '3000000000', '9007199254740992', '9007199254740993', '9223372036854775807', '-9223372036854775808']
const BIGINT_FILTERS: Array<[operator: KendoOperator, value: unknown, ids: number[]]> = [
  ['eq', 15, [1]],
  ['eq', '15', [1]],
  ['eq', 3000000000, [2]],
  ['eq', '9007199254740993', [4]],
  ['neq', '9007199254740993', [1, 2, 3, 5, 6]],
  ['eq', '9223372036854775807', [5]],
  ['eq', '-9223372036854775808', [6]],
  ['gt', 3000000000, [3, 4, 5]],
  ['gt', '9007199254740992', [4, 5]],
  ['lt', '9223372036854775807', [1, 2, 3, 4, 6]],
  ['in', [15, '3000000000'], [1, 2]],
  ['in', ['9007199254740993'], [4]],
  ['in', ['9007199254740993', '9223372036854775807'], [4, 5]],
]

const BIGINT_ENTITY = {
  name: 'ClientBigintRow',
  tableName: BIGINT_TABLE,
  properties: { wide: { type: 'bigint', primary: true }, id: { type: 'number' } },
}

const DATES_TABLE = 'cb_client_dates'
const DAY = '2026-03-01'
/** In the time zone of this process it is the next day. The milliseconds are no multiple of 1/300 of a second. */
const MOMENT = '2026-03-01T22:30:00.123Z'
/** The moment, an hour before, an hour after, and the first moment of the next day. */
const MOMENTS = [MOMENT, '2026-03-01T21:30:00.123Z', '2026-03-01T23:30:00.123Z', '2026-03-02T00:00:00.000Z']
const END_OF_DAY = '2026-03-01T23:59:59.999Z'
/** One moment as clients can write it. The last one has an offset that no database takes as text. */
const FORMS = [MOMENT, '2026-03-01T22:30:00.1230000Z', '2026-03-02T00:30:00.123+02:00', '2026-03-02T22:29:00.123+23:59']
/** The columns for a moment. The table has one more, for a day. */
const MOMENT_COLUMNS: Record<SqlDialect, string[]> = {
  postgres: ['timestamptz(3)', 'timestamp(3)'],
  mssql: ['datetimeoffset(3)', 'datetime2(3)', 'datetime'],
  mysql: ['timestamp(3)', 'datetime(3)'],
  sqlite: ['datetime'],
}

const datesEntity = (columns: string[]) => ({
  name: 'ClientDatesRow',
  tableName: DATES_TABLE,
  properties: {
    id: { type: 'number', primary: true },
    day: { type: 'date', nullable: true },
    ...Object.fromEntries(columns.map((columnType, index) => [`moment${index}`, { type: 'Date', columnType, nullable: true }])),
  },
})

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
        t.string('email', 100)
      })
      await db.knex(TABLE).insert(ROWS)
    }, 60_000)

    afterAll(async () => {
      await db?.knex.schema.dropTableIfExists(TABLE)
      await db?.destroy()
    })

    describe.each(runsOn(dialect, () => db, ENTITY))('$name', ({ name: adapter, open }) => {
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

      it("with the type 'integer' a number that the column cannot hold is refused, and another one finds its rows", async () => {
        const options: IDeserializationOptions = { fields: FIELDS, types: { qty: 'integer' } }
        for (const value of [1.5, 99999999999, 1e20]) {
          for (const operator of ['eq', 'gt'] as const) {
            expect(() => conditionOf(['qty', operator, value, []], options), `${operator} ${value}`).toThrow(ConditionInputError)
          }
        }
        for (const value of [15, '15']) {
          expect(await run.find(conditionOf(['qty', 'eq', value, []], options))).toEqual([2])
          expect(await run.find(conditionOf(['qty', 'gte', value, []], options))).toEqual([2, 3])
        }
      })

      it('with normalize, eq, neq and in find the rows that hold the stored form of the value', async () => {
        const options: IDeserializationOptions = { fields: FIELDS, normalize: { email: (value) => value.trim().toLowerCase() } }
        // The space in front is what no collation ignores: without the function no database finds a row
        const sent = ' Ann@Example.com '
        expect(await run.find(conditionOf(['email', 'eq', sent, []], WITHOUT)), 'eq without').toEqual([])
        expect(await run.find(conditionOf(['email', 'eq', sent, []], options)), 'eq').toEqual([1])
        expect(await run.find(conditionOf(['email', 'neq', sent, []], options)), 'neq').toEqual([2, 3])
        expect(await run.find(conditionOf(['email', 'in', [' BOB@example.com', 'Cy@Example.com\n'], []], options)), 'in').toEqual([2, 3])
      })

      describe('a value of another type for a column of text gives the rows of the caller, whatever the other rows hold', () => {
        const others = (own: number[]): number[] => ROWS.map(({ id }) => id).filter((id) => !own.includes(id))

        afterEach(async () => {
          await db.knex(TABLE).delete()
          await db.knex(TABLE).insert(ROWS)
        })

        it.each(FOR_TEXT.map((filter) => [nameOf(filter), filter] as const))('%s', async (_name, filter) => {
          const condition = conditionOf(filter, WITH)
          expect(await run.find(condition)).toEqual(filter[3])

          await run.update(condition, { qty: 77 })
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

    describe.each(runsOn(dialect, () => db, BIGINT_ENTITY))("$name, a primary key with the type 'bigint'", ({ open }) => {
      let run: IRun

      const conditionFor = (operator: KendoOperator, value: unknown): Condition =>
        new KendoFilterAdapter().deserialize({ field: 'wide', operator, value }, { fields: ['wide'], types: { wide: 'bigint' } }).build()

      beforeAll(async () => {
        run = await open()
        await db.knex.schema.dropTableIfExists(BIGINT_TABLE)
        await db.knex.schema.createTable(BIGINT_TABLE, (t) => {
          t.specificType('wide', 'bigint').primary()
          t.integer('id')
        })
        await db.knex(BIGINT_TABLE).insert(BIGINTS.map((wide, index) => ({ wide, id: index + 1 })))
      }, 60_000)

      afterAll(async () => {
        await run?.close?.()
        await db?.knex.schema.dropTableIfExists(BIGINT_TABLE)
      })

      it.each(BIGINT_FILTERS)('%s %j finds its rows', async (operator, value, ids) => {
        expect(await run.find(conditionFor(operator, value))).toEqual(ids)
      })

      it('a value that the column cannot hold is refused, and a number that JavaScript has rounded', () => {
        for (const value of [1.5, 'abc', '9223372036854775808', JSON.parse('9007199254740993')]) {
          expect(() => conditionFor('eq', value), String(value)).toThrow(ConditionInputError)
        }
      })
    })

    const columns = MOMENT_COLUMNS[dialect]
    const entity = datesEntity(columns)
    const withDefaults = runsOn(dialect, () => db, entity, {}).filter(({ name }) => name.startsWith('MikroORM'))
    const dateRuns = [...runsOn(dialect, () => db, entity), ...withDefaults.map((run) => ({ ...run, name: `${run.name} with its default settings` }))]

    describe.each(dateRuns)('$name, dates that the library itself wrote', ({ name: adapter, open }) => {
      const takesNoDate = adapter === 'Kysely' && dialect === 'sqlite'
      /** `datetime` of SQL Server keeps the same steps itself: a moment finds its row, and the end of a day is midnight for every library. */
      const isRounded = (type: string): boolean => dialect === 'mssql' && /^(Knex|Kysely)$/.test(adapter) && type !== 'datetime'
      let run: IRun

      type Test = [operator: KendoOperator, value: string | string[]]
      const find = (field: string, tests: Test[], types?: FieldTypes): Promise<number[]> => {
        const filter: KendoFilter = { logic: 'and', filters: tests.map(([operator, value]) => ({ field, operator, value })) }
        return run.find(new KendoFilterAdapter().deserialize(filter, { fields: [field], types }).build())
      }
      const search = (field: string, ...tests: Test[]): Promise<number[]> => find(field, tests, { [field]: 'date' })

      beforeAll(async () => {
        run = await open()
        await db.knex.schema.dropTableIfExists(DATES_TABLE)
        await db.knex.schema.createTable(DATES_TABLE, (t) => {
          t.integer('id').primary()
          t.specificType('day', 'date')
          columns.forEach((type, index) => t.specificType(`moment${index}`, type))
        })
        await db.knex(DATES_TABLE).insert(MOMENTS.map((_moment, index) => ({ id: index + 1 })))
        for (const [index, moment] of MOMENTS.entries()) {
          const moments = Object.fromEntries(columns.map((_type, column) => [`moment${column}`, new Date(moment)]))
          await run.update({ field: 'id', op: '$eq', value: index + 1 }, { day: index === 0 ? DAY : '2026-02-28', ...(takesNoDate ? {} : moments) })
        }
      }, 60_000)

      afterAll(async () => {
        await run?.close?.()
        await db?.knex.schema.dropTableIfExists(DATES_TABLE)
      })

      it('a day finds its row in a column of days', async () => {
        expect(await search('day', ['eq', DAY])).toEqual([1])
        expect(await search('day', ['gte', DAY])).toEqual([1])
        expect(await search('day', ['lt', DAY])).toEqual([2, 3, 4])
        expect(await search('day', ['in', [DAY, '2026-03-02']])).toEqual([1])
      })

      const named = columns.map((type, index) => [type, `moment${index}`])

      it.each(named.filter(() => takesNoDate))(
        'a moment for a column %s is an error (known defect: Kysely does not convert the value for better-sqlite3)',
        async (_type, field) => {
          await expect(search(field, ['eq', MOMENT])).rejects.toThrow(/SQLite3 can only bind/)
        }
      )

      it.each(named.filter(([type]) => !takesNoDate && !isRounded(type)))('a moment finds its row in a column %s', async (type, field) => {
        for (const form of FORMS) {
          expect(await search(field, ['eq', form]), form).toEqual([1])
          expect(await search(field, ['gte', form]), form).toEqual([1, 3, 4])
          expect(await search(field, ['lt', form]), form).toEqual([2])
        }
        const untilEndOfDay = dialect === 'mssql' && type === 'datetime' ? [1, 2, 3, 4] : [1, 2, 3]
        expect(await search(field, ['lte', END_OF_DAY])).toEqual(untilEndOfDay)
      })

      it.each(named.filter(([type]) => isRounded(type)))(
        'a moment is rounded for a column %s, and only its text is exact (known defect: the library sends a Date as datetime)',
        async (_type, field) => {
          for (const form of FORMS) {
            expect(await search(field, ['eq', form]), form).toEqual([])
            expect(await search(field, ['gte', form]), form).toEqual([3, 4])
            expect(await search(field, ['lt', form]), form).toEqual([1, 2])
          }
          expect(await search(field, ['lte', END_OF_DAY])).toEqual([1, 2, 3, 4])

          expect(await find(field, [['eq', MOMENT]]), 'as text').toEqual([1])
          expect(await find(field, [['gte', MOMENT]]), 'as text').toEqual([1, 3, 4])
          expect(await find(field, [['lte', END_OF_DAY]]), 'as text').toEqual([1, 2, 3])
        }
      )

      it.each(named.filter(() => !takesNoDate))('a range of whole seconds finds its rows in a column %s', async (_type, field) => {
        expect(await search(field, ['gte', '2026-03-01T22:00Z'], ['lt', '2026-03-01T23:00Z'])).toEqual([1])
        expect(await search(field, ['gte', '2026-03-01T00:00Z'], ['lt', '2026-03-02T00:00Z'])).toEqual([1, 2, 3])
        expect(await search(field, ['eq', '2026-03-02T00:00:00Z'])).toEqual([4])
      })
    })
  })
}
