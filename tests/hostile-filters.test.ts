import { inspect } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  AllowedFields,
  anyCase,
  ConditionBuilder,
  ConditionInputError,
  EKendoOperator,
  FieldNormalizers,
  KendoFilter,
  KendoFilterAdapter,
} from '../src'

import { DATABASES, ILiveDatabase } from './support/databases'
import { IRun, runsOn } from './support/runs'

/**
 * Whatever a client sends is refused with a ConditionInputError, or it finds only rows that the server's own condition
 * allows. The lists hold the cases, and a new case is one more entry. What each rule accepts is tested in the other files.
 */

const TABLE = 'cb_hostile_filters'

/** Wildcards, escapes, quotes, comments and the placeholders of every driver. All of them are ordinary text. */
const TEXTS = [
  ...['a', 'ab', 'a_b', '', '%', '_', '[', '\\', '50%', '[a-z]', '[^a]', '\\%', "o'k", "''", '"q"', '`', '?', '\\?', "'?'", ':name', '$1', '@p0'],
  ...['--', '/*', ';', "' or 1=1 -- ", "') or 1=1 -- "],
]
/** Text of JSON, as in the body of a request: 1e999 becomes Infinity, and `__proto__` an ordinary key. */
const ODD_VALUES = [
  ...['null', 'true', '-0', '1e999', '9007199254740993', '"0x10"', '"\\u0000"', '"\\ud800"', '[]', '[null]', '[[1]]', '[{}]', '[1e999]', '{}'],
  ...['{"$ne":null}', '{"length":1,"0":"a"}', '{"toString":1}', '{"toJSON":1}', '{"__proto__":{"x":1}}', '{"constructor":{"prototype":{"x":1}}}'],
]
/** The first ones are SQL that is true for every row, when they stand in a query without quotes or can close the quote. */
const ODD_NAMES = [
  ...['1=1 or name', '1=1 --', ...['"', '`', ']'].map((quote) => `name${quote} is null or 1=1 --`)],
  ...['shared', 'other.name', 'name.x', 'NAME', 'name ', 'name\0', '*', 'name?', '$or', '$exists', '__proto__', 'constructor', 'toString'],
  ...['name"', 'name`', 'name]', "name'", 'name--', 'name as x', 'name->x', ''],
]
const ODD_OPERATORS = ['EQ', 'notin', 'constructor', '__proto__', '$or', '', null, 0, ['eq'], { toLowerCase: 'eq' }]

const TESTS_WITH_ODD_VALUES: any[] = [
  ...[...ODD_VALUES, ...TEXTS.map((text) => JSON.stringify(text))].flatMap((value) =>
    ['eq', 'in', 'contains', 'startswith'].map((operator) => ({ field: 'name', operator, value: JSON.parse(value) }))
  ),
  ...TEXTS.map((text) => ({ field: 'name', operator: 'in', value: [text] })),
]
const ODD_TESTS: any[] = [
  ...ODD_NAMES.flatMap((field) =>
    ['isnull', 'eq', 'in', 'contains'].map((operator) => ({ field, operator, value: operator === 'in' ? ['a'] : 'a' }))
  ),
  ...TESTS_WITH_ODD_VALUES,
  ...ODD_OPERATORS.map((operator) => ({ field: 'name', operator, value: 'a' })),
  // A member that does not belong in a filter
  ...['"constructor":{"prototype":{"x":1}}', '"__proto__":{"x":1}'].map((member) => JSON.parse(`{"field":"name","operator":"isnull",${member}}`)),
]
/** The client tests the column that the server's own condition tests too. */
const TESTS_ON_THE_SERVERS_COLUMN = Object.values(EKendoOperator).flatMap((operator) =>
  (operator === 'in' ? [[], ['7'], ['8'], ['7', '8'], ['8', '7']] : ['7', '8']).map((value) => ({ field: 'tenant', operator, value }))
)
const EVERY = { field: 'name', operator: 'isnotnull' }
/** Each test stands alone, in an `and` as a grid sends it, in an `or`, and nested beside an empty group. */
const PLACES: Array<(test: object) => object> = [
  (test) => test,
  (test) => ({ logic: 'and', filters: [test] }),
  (test) => ({ logic: 'or', filters: [EVERY, test] }),
  (test) => ({ logic: 'or', filters: [{ logic: 'and', filters: [] }, { logic: 'and', filters: [test, EVERY] }, test] }),
]
const WRONG_SHAPES = [
  { ...EVERY, logic: 'or', filters: [] },
  { operator: 'eq', logic: 'or', filters: [EVERY] },
  ...['xor', 'OR', '$or', null, ['or'], {}].map((logic) => ({ logic, filters: [EVERY] })),
  ...['x', {}, [null], [[]], ['name'], { 0: EVERY, length: 1 }].map((filters) => ({ logic: 'or', filters })),
]

/** Picks from a list, and picks the same on every machine (mulberry32). */
function randomFrom(seed: number): <T>(list: readonly T[]) => T {
  let state = seed
  return (list) => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return list[Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * list.length)]
  }
}
/** A filter that an ordinary client could send. */
function randomFilter(pick: ReturnType<typeof randomFrom>, depth = 0): object {
  if (depth < 4 && pick([true, false])) {
    return { logic: pick(['and', 'or']), filters: Array.from({ length: pick([0, 1, 2, 3, 4]) }, () => randomFilter(pick, depth + 1)) }
  }
  const operator = pick(Object.values(EKendoOperator))
  const value = operator === 'in' ? pick([[], [pick(TEXTS)], [pick(TEXTS), '7', '8']]) : pick([...TEXTS, '7', '8'])
  return { field: pick(['name', 'note', 'tenant']), operator, value }
}

const COLUMNS = ['tenant', 'shared', 'name', 'note']
const ROWS = ['7', '8', '9'].flatMap((tenant) =>
  [...TEXTS, null].map((name, index) => {
    return { id: Number(tenant) * 100 + index, tenant, shared: index % 5 === 0 ? 'yes' : 'no', name, note: TEXTS[(index * 7) % TEXTS.length] }
  })
)
const ENTITY = {
  name: 'HostileFilterRow',
  tableName: TABLE,
  properties: { id: { type: 'number', primary: true }, ...Object.fromEntries(COLUMNS.map((name) => [name, { type: 'string', nullable: true }])) },
}

type Server = { own: string; add: (builder: ConditionBuilder) => ConditionBuilder; sees: (row: (typeof ROWS)[number]) => boolean }
/** What a service adds to the filter of a client. */
const SERVERS: Server[] = [
  { own: 'tenant = 7', add: (builder) => builder.where('tenant').eq('7'), sees: ({ tenant }) => tenant === '7' },
  {
    own: 'tenant = 7 or shared = yes',
    add: (builder) => builder.orGroup((group) => group.where('tenant').eq('7').where('shared').eq('yes')),
    sees: ({ tenant, shared }) => tenant === '7' || shared === 'yes',
  },
  { own: 'tenant in (7, 9)', add: (builder) => builder.where('tenant').in(['7', '9']), sees: ({ tenant }) => tenant !== '8' },
  { own: 'where({ tenant: 7 })', add: (builder) => builder.where({ tenant: '7' }), sees: ({ tenant }) => tenant === '7' },
  {
    own: 'andGroup() with tenant = 7',
    add: (builder) => builder.andGroup((group) => group.where('tenant').eq('7')),
    sees: ({ tenant }) => tenant === '7',
  },
]

/** How a database says that it could not read a query. Then a part of the filter came in as SQL. */
const BROKEN_QUERY = /syntax error|SQL syntax|Incorrect syntax|Unclosed quotation|unterminated|unrecognized token|incomplete input/i
/** Names that break a query although they came in as names: a NUL through Knex and Kysely, and an alias through Knex. */
const breaksAsName = (library: string, name: unknown): boolean =>
  typeof name === 'string' && ((/^(Knex|Kysely)$/.test(library) && name.includes('\0')) || (library === 'Knex' && name.includes(' as ')))
/** SQL Server can report several errors for one query. Kysely then rejects with a list of them, Knex with an AggregateError. */
const textOf = (reason: any): string => [reason, ...(reason.errors ?? [])].flat().map(String).join(' ')

/** A function of a service for a column of text. It is written for text, and throws a TypeError for anything else. */
const STORED: FieldNormalizers = { name: (value) => value.trim().toLowerCase(), tenant: (value) => value.trim() }

function conditionOf(filter: object, fields: AllowedFields, server = SERVERS[0], normalize?: FieldNormalizers) {
  const client = new KendoFilterAdapter().deserialize(Object.freeze(filter) as KendoFilter, { fields, normalize })
  return server.add(client as ConditionBuilder).build()
}

/** The same filter with every field name in capitals, as a client can write it for a list that anyCase() made. */
function inCapitals(filter: any): object {
  if (Array.isArray(filter.filters)) return { ...filter, filters: filter.filters.map(inCapitals) }
  return { ...filter, field: filter.field.toUpperCase() }
}

/** Checks every filter, and shows the shortest one that fails. */
async function checkAll(filters: object[], check: (filter: object, index: number) => Promise<void>): Promise<void> {
  const failing: Array<{ text: string; error: Error }> = []
  for (const [index, filter] of filters.entries()) {
    const text = inspect(filter, { depth: null, breakLength: Infinity })
    await check(filter, index).catch((error: Error) => failing.push({ text, error }))
  }
  const [shortest] = failing.sort((a, b) => a.text.length - b.text.length)
  if (shortest) throw new Error(`${failing.length} of ${filters.length} filters fail, the shortest is ${shortest.text}\n  ${shortest.error.message}`)
}

it.each(ODD_NAMES)('the name %j is refused when the list does not hold it', (field) => {
  expect(() => conditionOf({ field, operator: 'isnull' }, ['name', 'tenant'])).toThrow(ConditionInputError)
})

it.each(ODD_NAMES)('the name %j is refused when a list in any letter case does not hold it', (field) => {
  const read = (): unknown => conditionOf({ field, operator: 'isnull' }, anyCase(['name', 'tenant']))
  if (field === 'NAME') expect(read()).toEqual({ $and: [{ field: 'name', op: '$isnull' }, expect.anything()] })
  else expect(read).toThrow(ConditionInputError)
})

it.each(WRONG_SHAPES)('%j is refused', (filter) => {
  expect(() => conditionOf(filter, '*')).toThrow(ConditionInputError)
})

/** What a library finds. No row and an error are two answers, so they stay apart. */
type Found = { library: string; ids: number[]; error?: string }

for (const { dialect, label, skipReason, create } of DATABASES) {
  describe.skipIf(skipReason !== null)(skipReason ? `${label} (skipped: ${skipReason})` : label, { timeout: 60_000 }, () => {
    let db: ILiveDatabase
    let runs: Array<IRun & { library: string }> = []

    beforeAll(async () => {
      db = await create()
      await db.knex.schema.dropTableIfExists(TABLE)
      await db.knex.schema.createTable(TABLE, (t) => {
        t.integer('id').primary()
        for (const column of COLUMNS) t.string(column, 100)
      })
      await db.knex(TABLE).insert(ROWS)
      runs = await Promise.all(runsOn(dialect, () => db, ENTITY).map(async ({ name, open }) => ({ library: name, ...(await open()) })))
    }, 60_000)

    afterAll(async () => {
      await Promise.all(runs.map((run) => run.close?.()))
      await db?.knex.schema.dropTableIfExists(TABLE)
      await db?.destroy()
    })

    /** Runs a filter through every library. Throws when one finds a row that the server excludes. */
    async function search(filter: object, fields: AllowedFields, server = SERVERS[0], normalize?: FieldNormalizers): Promise<Found[]> {
      const condition = conditionOf(filter, fields, server, normalize)
      const answers = runs.map(({ library, find }) =>
        find(condition).then(
          (ids): Found => ({ library, ids }),
          (reason): Found => ({ library, ids: [], error: textOf(reason) })
        )
      )
      const found = await Promise.all(answers)
      for (const { library, ids } of found) {
        const excluded = ROWS.filter((row) => ids.includes(row.id) && !server.sees(row)).map(({ id }) => id)
        if (excluded.length > 0) throw new Error(`${library} finds the rows ${String(excluded)}, which the server excludes`)
      }
      return found
    }

    it('an odd name, value or operator is refused, or it is no SQL and finds no row that the server excludes', async () => {
      const filters = PLACES.flatMap((place) => ODD_TESTS.map(place))
      await checkAll(filters, async (filter, index) => {
        const found = await search(filter, '*').catch((error) => {
          if (error instanceof ConditionInputError) return []
          throw error
        })
        for (const { library, ids, error = '' } of found) {
          const { field } = ODD_TESTS[index % ODD_TESTS.length]
          if (BROKEN_QUERY.test(error) && !breaksAsName(library, field)) throw new Error(`${library} gets a part of it as SQL: ${error}`)
          // None of these tests is true for every row of the tenant
          if ('field' in filter) expect(ids.length, `${library} finds every row, so the test was left out`).toBeLessThanOrEqual(TEXTS.length)
        }
      })
      expect(Object.keys(Object.prototype), 'the prototype was changed').toEqual([])
    })

    it('with a function of normalize, an odd value is refused or reaches the function as text, and finds no row that the server excludes', async () => {
      const filters = PLACES.flatMap((place) => [...TESTS_WITH_ODD_VALUES, ...TESTS_ON_THE_SERVERS_COLUMN].map(place))
      await checkAll(filters, async (filter) => {
        // An error of another class would be the function with a value that is no text
        const found = await search(filter, '*', SERVERS[0], STORED).catch((error) => {
          if (error instanceof ConditionInputError) return []
          throw error
        })
        for (const { library, error = '' } of found) {
          if (BROKEN_QUERY.test(error)) throw new Error(`${library} gets a part of it as SQL: ${error}`)
        }
      })
    })

    it('a name in capitals, for a list in any letter case, finds the rows of the name in the list, through every library', async () => {
      const pick = randomFrom(SERVERS.length)
      const filters = [...TESTS_ON_THE_SERVERS_COLUMN, ...Array.from({ length: 100 }, () => randomFilter(pick))]
      await checkAll(filters, async (filter) => {
        const expected = await search(filter, ['name', 'note', 'tenant'])
        expect(await search(inCapitals(filter), anyCase(['name', 'note', 'tenant']))).toEqual(expected)
      })
    })

    it.each(SERVERS)("beside $own: each test on the server's own column, and 100 random filters", async (server) => {
      const pick = randomFrom(SERVERS.indexOf(server))
      const filters = [...PLACES.flatMap((place) => TESTS_ON_THE_SERVERS_COLUMN.map(place)), ...Array.from({ length: 100 }, () => randomFilter(pick))]
      await checkAll(filters, async (filter) => {
        const found = await search(filter, ['name', 'note', 'tenant'], server)
        for (const { library, ids, error } of found) {
          if (error !== undefined) throw new Error(`${library} answers with an error: ${error}`)
          expect(ids, `${library} finds other rows than ${found[0].library}`).toEqual(found[0].ids)
        }
      })
    })
  })
}
