import Database from 'better-sqlite3'
import knex from 'knex'
import { Kysely, SqliteDialect } from 'kysely'
import { describe, expect, it } from 'vitest'

import {
  Condition,
  ConditionBuilder,
  ConditionInputError,
  ConditionItem,
  isConditionGroup,
  KendoFilter,
  KendoFilterAdapter,
  validateCondition,
  validateConditionItem,
} from '../src'
import { KNOWN_OPERATORS } from '../src/utils'

import { forKnex, forKysely, forMikroOrm } from './support/adapters'

const JAN_2 = new Date(Date.UTC(2026, 0, 2))
const INVALID_DATE = new Date(NaN)

const raw = (op: string, value?: unknown): ConditionItem => (value === undefined ? { field: 'f', op } : { field: 'f', op, value }) as ConditionItem

interface IWay {
  op: string
  method: string
  args: unknown[]
  value?: unknown
}

const WAYS: IWay[] = [
  { op: '$eq', method: 'eq', args: ['x'], value: 'x' },
  { op: '$eq', method: 'eq', args: [JAN_2], value: JAN_2 },
  { op: '$ne', method: 'ne', args: [1], value: 1 },
  { op: '$gt', method: 'gt', args: [1], value: 1 },
  { op: '$gte', method: 'gte', args: [1], value: 1 },
  { op: '$lt', method: 'lt', args: [1], value: 1 },
  { op: '$lte', method: 'lte', args: [1], value: 1 },
  { op: '$like', method: 'like', args: ['a%'], value: 'a%' },
  { op: '$notlike', method: 'notLike', args: ['a%'], value: 'a%' },
  { op: '$ilike', method: 'ilike', args: ['a%'], value: 'a%' },
  { op: '$notilike', method: 'notIlike', args: ['a%'], value: 'a%' },
  { op: '$in', method: 'in', args: [[1, 2]], value: [1, 2] },
  { op: '$notin', method: 'notIn', args: [[1, 2]], value: [1, 2] },
  { op: '$nin', method: 'notIn', args: [[1, 2]], value: [1, 2] },
  { op: '$between', method: 'between', args: [1, 2], value: [1, 2] },
  { op: '$notbetween', method: 'notBetween', args: [1, 2], value: [1, 2] },
  { op: '$isnull', method: 'isNull', args: [] },
  { op: '$notnull', method: 'isNotNull', args: [] },
]

describe('every way of writing a condition gives the same item', () => {
  it.each(WAYS)('$op as .$method($args)', ({ op, method, args, value }) => {
    const create = (): any => ConditionBuilder.create()
    const built = (builder: ConditionBuilder): Condition => builder.build()
    const field = create().where('f')

    // The builder writes $nin as $notin; raw JSON keeps it
    const fluent = raw(op === '$nin' ? '$notin' : op, value)
    expect(built(field[method](...args)), 'method').toEqual(fluent)
    expect(built(create().where('f', op, value)), 'where(field, op, value)').toEqual(fluent)
    expect(built(create().where('f', op.slice(1).toUpperCase(), value)), 'where() with another case and no $').toEqual(fluent)
    expect(built(ConditionBuilder.create('f', op as never, value as never)), 'create(field, op, value)').toEqual(fluent)
    expect(built(create().where({ f: { op, value } })), '{ op, value }').toEqual(fluent)
    expect(built(create().where({ f: { [op]: value ?? true } })), '{ [op]: value }').toEqual(fluent)

    const item = raw(op, value)
    const shouted = raw(op.slice(1).toUpperCase(), value)
    expect(built(ConditionBuilder.from(shouted)), 'from()').toEqual(item)
    expect(built(create().addCondition(shouted)), 'addCondition()').toEqual(item)
    expect(built(ConditionBuilder.from({ $or: [shouted, { $and: [shouted, shouted] }] })), 'from() with groups').toEqual({
      $or: [item, { $and: [item, item] }],
    })
  })

  it('a Date as the value of a descriptor means equality', () => {
    expect(ConditionBuilder.create({ f: JAN_2 }).build()).toEqual({ field: 'f', op: '$eq', value: JAN_2 })
  })
})

type Entrance = [name: string, enter: (condition: Condition) => unknown]

// Knex and Kysely refuse in serialize(), before there is a query
const SERIALIZERS: Entrance[] = [
  ['Knex', (condition) => forKnex('sqlite', condition)],
  ['Kysely', (condition) => forKysely('sqlite', condition)],
  ['MikroORM', (condition) => forMikroOrm('postgres', condition)],
]
const ENTRANCES: Entrance[] = [
  ['from()', (condition) => ConditionBuilder.from(condition)],
  ['validateCondition()', (condition) => validateCondition(condition)],
  ...SERIALIZERS,
]

const VALUES: Record<string, unknown> = {
  'no value': undefined,
  null: null,
  text: 'x',
  'a number': 1,
  'a boolean': true,
  'a Date': JAN_2,
  'an object': { $ne: null },
  'an empty array': [],
  'one number': [1],
  'two numbers': [1, 2],
  'three numbers': [1, 2, 3],
  'a number and null': [1, null],
  'a number and undefined': [1, undefined],
  'two numbers and a hole': [1, , 2],
  'two objects': [{}, {}],
  'two booleans': [true, false],
  'two Dates': [JAN_2, JAN_2],
  'a bigint': 10n,
  'two bigints': [1n, 2n],
  'a Buffer': Buffer.from('a'),
  'a RegExp': /^a/,
  zero: 0,
  'minus zero': -0,
  'the largest number': Number.MAX_VALUE,
  'the oldest Date': new Date(-8.64e15),
  'the smallest and the largest number': [-Number.MAX_VALUE, Number.MAX_VALUE],
  NaN,
  Infinity,
  '-Infinity': -Infinity,
  'an invalid Date': INVALID_DATE,
  'a number and NaN': [1, NaN],
  'an infinity and a number': [-Infinity, 1],
  'a Date and an invalid one': [JAN_2, INVALID_DATE],
}

// docs/building-conditions.md
const COMPARABLE = ['text', 'a number', 'a Date', 'zero', 'minus zero', 'the largest number', 'the oldest Date']
const LISTS = ['an empty array', 'one number', 'two numbers', 'three numbers', 'the smallest and the largest number']
const RANGES = ['two numbers', 'two Dates', 'the smallest and the largest number']
const ACCEPTS: Record<string, string[]> = {
  $eq: [...COMPARABLE, 'a boolean', 'null'],
  $ne: [...COMPARABLE, 'a boolean', 'null'],
  $gt: COMPARABLE,
  $gte: COMPARABLE,
  $lt: COMPARABLE,
  $lte: COMPARABLE,
  $like: ['text'],
  $notlike: ['text'],
  $ilike: ['text'],
  $notilike: ['text'],
  $in: LISTS,
  $notin: LISTS,
  $nin: LISTS,
  $between: RANGES,
  $notbetween: RANGES,
  $isnull: ['no value'],
  $notnull: ['no value'],
}

it('every operator is in WAYS and in ACCEPTS', () => {
  expect(new Set(WAYS.map(({ op }) => op))).toEqual(KNOWN_OPERATORS)
  expect(new Set(Object.keys(ACCEPTS))).toEqual(KNOWN_OPERATORS)
})

describe.each(ENTRANCES)('%s takes a value only when the operator can use it', (_entrance, enter) => {
  describe.each(Object.entries(ACCEPTS))('%s', (op, accepted) => {
    it.each(Object.entries(VALUES))('%s', (name, value) => {
      const given = (): unknown => enter({ $and: [raw(op, value)] })
      if (accepted.includes(name)) expect(given).not.toThrow()
      else expect(given).toThrow(/^condition\.\$and\[0\] \(field 'f'\): /)
    })
  })

  it.each([
    ['an unknown operator', raw('$bogus', 1), /^condition \(field 'f'\): unknown operator '\$bogus'/],
    ['a blank field', { field: '  ', op: '$eq', value: 1 }, /^condition: 'field' must be a non-empty string/],
    ['an empty object', {}, /^condition: 'field' must be a non-empty string/],
    ['an array', [], /^condition: .* must be an object, got an array/],
    ['a hole in a group', { $and: [raw('$eq', 1), , raw('$eq', 2)] }, /^condition\.\$and\[1\]: a condition must be an object, got 'undefined'/],
    [
      'a list that was never filled in a group',
      { $and: [raw('$eq', 1), { $or: new Array(1) }] },
      /^condition\.\$and\[1\]\.\$or\[0\]: a condition must be an object/,
    ],
    ['undefined in a group', { $and: [undefined] }, /^condition\.\$and\[0\]: a condition must be an object, got 'undefined'/],
    ['a list that was never filled', { $or: new Array(1) }, /^condition\.\$or\[0\]: a condition must be an object, got 'undefined'/],
    ['null in a group', { $and: [null] }, /^condition\.\$and\[0\]: a condition must be an object, got null/],
    ['a group that is an object', { $or: raw('$eq', 1) }, /^condition\.\$or must be an array, got an object/],
    ['a group that is null', { $and: null }, /^condition\.\$and must be an array, got null/],
    ['a forgotten $and', { $and: undefined }, /^condition: 'field' must be a non-empty string/],
    ['a forgotten $or', { $or: undefined }, /^condition: 'field' must be a non-empty string/],
    ['a forgotten group in a group', { $and: [raw('$eq', 1), { $or: undefined }] }, /^condition\.\$and\[1\]: 'field' must be a non-empty string/],
    ['$and and $or in one group', { $and: [raw('$eq', 1)], $or: [raw('$eq', 2)] }, /^condition: .* either '\$and' or '\$or', not both/],
  ])('refuses %s', (_name, condition, message) => {
    expect(() => enter(condition as unknown as Condition)).toThrow(message)
  })
})

it.each(SERIALIZERS)('%s does not normalize an operator, as from() does', (_adapter, enter) => {
  expect(() => enter(raw('$EQ', 1))).toThrow("condition (field 'f'): unknown operator '$EQ' (string)")
})

it.each(['$isnull', '$notnull'])('{ %s: flag } takes only a boolean, and a forgotten flag does not count as true', (op) => {
  const refusal = new Error(`condition (field 'f'): ${op} accepts only a boolean or no value`)
  for (const flag of ['x', 0, null]) {
    expect(() => ConditionBuilder.create({ f: { [op]: flag } } as never)).toThrow(refusal)
  }
  const forgotten = new Error(`condition (field 'f'): value is required for operator ${op}`)
  expect(() => ConditionBuilder.create({ f: { [op]: undefined } })).toThrow(forgotten)
  const second = { $ne: 1, [op.slice(1).toUpperCase()]: undefined }
  expect(() => ConditionBuilder.create().orGroup((group) => group.where({ f: second }))).toThrow(forgotten)
})

describe('{ op, value } with one more key', () => {
  it.each(['$lte', 'lte', 'LTE', '$isnull', '$ltee', '$or'])('refuses %s, because it would be lost', (key) => {
    const refusal = new Error(
      `condition (field 'f'): '${key}' must not stand beside 'op'. Write each operator as a key, such as { $gte: 18, $lte: 65 }`
    )
    expect(() => ConditionBuilder.create({ f: { op: '$gte', value: 18, [key]: 65 } } as never)).toThrow(refusal)
    expect(() => ConditionBuilder.create().where({ f: { [key]: undefined, op: '$isnull' } } as never)).toThrow(refusal)
  })

  it('takes a whole item, also with a note of its own', () => {
    const item = { field: 'f', op: '$gte' as const, value: 18, note: 'adults' }
    expect(ConditionBuilder.create({ [item.field]: item }).build()).toEqual({ field: 'f', op: '$gte', value: 18 })
  })
})

/** Data may hold these values, but a call may not. */
const NOT_IN_A_CALL: Record<string, Record<string, string>> = {
  $in: { 'an empty array': '$in requires a non-empty array' },
  $notin: { 'an empty array': '$notin requires a non-empty array' },
  $nin: { 'an empty array': '$notin requires a non-empty array' },
  $eq: { null: '$eq does not accept null. For IS NULL use isNull(), or { $isnull: true } in the object form' },
  $ne: { null: '$ne does not accept null. For IS NOT NULL use isNotNull(), or { $notnull: true } in the object form' },
}

describe('the builder takes the same values, but no empty list and no null, and its error names the field', () => {
  const NEED_A_VALUE = Object.entries(ACCEPTS).filter(([, accepted]) => !accepted.includes('no value'))

  describe.each(NEED_A_VALUE)('%s', (op, accepted) => {
    it.each(Object.entries(VALUES))('%s', (name, value) => {
      const refusal = `condition (field 'f'): `
      const ways = [
        () => ConditionBuilder.create().where('f', op as never, value as never),
        () => ConditionBuilder.create('f', op as never, value as never),
        () => ConditionBuilder.create({ f: { [op]: value } } as never),
      ]
      for (const way of ways) {
        const notInACall = NOT_IN_A_CALL[op]?.[name]
        if (notInACall !== undefined) {
          expect(way).toThrow(new Error(refusal + notInACall))
        } else if (accepted.includes(name)) {
          expect(way).not.toThrow()
        } else {
          expect(way).toThrow(expect.objectContaining({ name: 'Error', message: expect.stringContaining(refusal) }))
        }
      }
    })
  })

  it('also in the short object form', () => {
    expect(() => ConditionBuilder.create({ EntryId: undefined })).toThrow(
      new Error("condition (field 'EntryId'): value is required for operator $eq")
    )
  })
})

describe('the error for a number that is not finite and for an invalid Date says what is wrong', () => {
  const refusal = (op: string, got: string): string => `condition (field 'f'): ${op} requires finite numbers and valid dates, got ${got}`

  describe.each<[op: string, value: unknown, got: string]>([
    ['$eq', NaN, 'NaN'],
    ['$ne', Infinity, 'Infinity'],
    ['$gt', -Infinity, '-Infinity'],
    ['$lte', INVALID_DATE, 'Invalid Date'],
    ['$in', [1, NaN], 'NaN'],
    ['$notin', [Infinity, 1], 'Infinity'],
    ['$between', [1, Infinity], 'Infinity'],
    ['$notbetween', [INVALID_DATE, JAN_2], 'Invalid Date'],
  ])('%s with %s', (op, value, got) => {
    it.each<Entrance>([
      ...ENTRANCES,
      ['the constructor', (condition) => new ConditionBuilder(condition)],
      ['addCondition()', (condition) => ConditionBuilder.create().addCondition(condition as ConditionItem)],
      ['validateConditionItem()', (condition) => validateConditionItem(condition)],
    ])('in data: %s', (_entrance, enter) => {
      expect(() => enter(raw(op, value))).toThrow(new ConditionInputError(refusal(op, got)))
    })

    it.each<[string, () => unknown]>([
      ['where(field, op, value)', () => ConditionBuilder.create().where('f', op as never, value as never)],
      ['create(field, op, value)', () => ConditionBuilder.create('f', op as never, value as never)],
      ['{ field: { $eq: value } }', () => ConditionBuilder.create({ f: { [op]: value } } as never)],
      ['{ field: { op, value } }', () => ConditionBuilder.create({ f: { op, value } } as never)],
    ])('in a call: %s', (_name, call) => {
      expect(call).toThrow(new Error(refusal(op, got)))
    })
  })

  it.each<[string, string, () => unknown]>([
    ['{ field: value }', refusal('$eq', 'NaN'), () => ConditionBuilder.create({ f: NaN })],
    ['{ field: [value] }', refusal('$in', 'Infinity'), () => ConditionBuilder.create({ f: [1, Infinity] })],
    ['where(field).eq()', refusal('$eq', 'Invalid Date'), () => ConditionBuilder.create().where('f').eq(INVALID_DATE)],
    ['where(field).between()', refusal('$between', 'NaN'), () => ConditionBuilder.create().where('f').between(NaN, 1)],
  ])('in a call: %s', (_name, text, call) => {
    expect(call).toThrow(new Error(text))
  })
})

describe('null for $eq and $ne', () => {
  const create = (): any => ConditionBuilder.create()

  describe.each([
    ['$eq', 'eq'],
    ['$ne', 'ne'],
  ])('%s', (op, method) => {
    const refusal = new Error(`condition (field 'f'): ${NOT_IN_A_CALL[op].null}`)

    it.each<[string, () => unknown]>([
      ['where(field).eq()', () => create().where('f')[method](null)],
      ['where(field, op, value)', () => create().where('f', op, null)],
      ['where(field, op, value) with another case and no $', () => create().where('f', method.toUpperCase(), null)],
      ['create(field, op, value)', () => ConditionBuilder.create('f', op as never, null as never)],
      ['{ field: { $eq: null } }', () => create().where({ f: { [op]: null } })],
      ['{ field: { op, value: null } }', () => create().where({ f: { op, value: null } })],
      ['{ field: { op, value: null } } in create()', () => ConditionBuilder.create({ f: { op, value: null } } as never)],
      ['a second operator of a field', () => create().where({ f: { $gt: 1, [op]: null } })],
      ['andGroup()', () => create().andGroup((group: any) => group.where('f')[method](null))],
      ['orGroup() with the object form', () => create().orGroup((group: any) => group.where({ f: { $gt: 1, [op]: null } }))],
    ])('is an error in a call: %s', (_name, call) => {
      expect(call).toThrow(refusal)
    })

    it.each<[string, (item: ConditionItem) => ConditionBuilder]>([
      ['from()', (item) => ConditionBuilder.from(item)],
      ['the constructor', (item) => new ConditionBuilder(item)],
      ['addCondition()', (item) => ConditionBuilder.create().addCondition(item)],
      ['addCondition() in a group', (item) => ConditionBuilder.create().orGroup((group) => group.addCondition(item))],
    ])('stays as it is in data: %s', (_name, read) => {
      expect(read(raw(op, null)).build()).toEqual({ field: 'f', op, value: null })
    })
  })

  it.each<[string, () => unknown]>([
    ['create()', () => ConditionBuilder.create({ f: null } as never)],
    ['where()', () => create().where({ g: 1, f: null })],
    ['a group', () => create().orGroup((group: any) => group.where({ f: null }))],
  ])('{ field: null } is an error in %s', (_name, call) => {
    expect(call).toThrow(new Error(`condition (field 'f'): ${NOT_IN_A_CALL.$eq.null}`))
  })

  interface IUser {
    tenantId: string
    deletedAt: Date | null
  }
  const users = ConditionBuilder.create<IUser>
  const tenantId = null as string | null

  it('is refused by the compiler, also as a variable that can be null', () => {
    const calls = [
      // @ts-expect-error
      () => users().where('tenantId').eq(tenantId),
      // @ts-expect-error
      () => users().where('tenantId').ne(tenantId),
      // @ts-expect-error
      () => users().where('tenantId', '$eq', tenantId),
      // @ts-expect-error
      () => users('tenantId', '$ne', tenantId),
      // @ts-expect-error
      () => users({ tenantId }),
      // @ts-expect-error
      () => users().where({ tenantId }),
      // @ts-expect-error
      () => users({ tenantId: { $eq: tenantId } }),
      // @ts-expect-error
      () => users({ tenantId: { $ne: tenantId } }),
      // @ts-expect-error
      () => users({ tenantId: { op: '$eq', value: tenantId } }),
      // @ts-expect-error -- the column can be NULL, but the call still has to say so
      () => users({ deletedAt: null }),
      // @ts-expect-error -- without a schema
      () => ConditionBuilder.create({ tenantId }),
      // @ts-expect-error -- without a schema
      () => ConditionBuilder.create().where({ tenantId }),
    ]
    for (const call of calls) {
      expect(call).toThrow('does not accept null')
    }
  })

  it('passes the compiler as `any` and in an item, and only the call is an error', () => {
    const untyped: any = null
    expect(() => users({ tenantId: untyped })).toThrow('does not accept null')
    expect(() => users().where('tenantId').eq(untyped)).toThrow('does not accept null')

    const item: ConditionItem = { field: 'tenantId', op: '$eq', value: tenantId }
    expect(users().addCondition(item).build()).toEqual(item)
  })

  it('a field that can be NULL takes a value of its other type', () => {
    expect(users({ deletedAt: JAN_2 }).build()).toEqual({ field: 'deletedAt', op: '$eq', value: JAN_2 })
  })
})

const ITEM = raw('$eq', 1)
const OTHER: ConditionItem = { field: 'g', op: '$eq', value: 2 }

describe('an object that is an item and a group at once', () => {
  const BOTH = Object.entries<unknown>({
    '$or beside the item': { ...ITEM, $or: [OTHER] },
    '$and beside the item': { ...ITEM, $and: [OTHER] },
    '$and and $or beside the item': { ...ITEM, $and: [OTHER], $or: [OTHER] },
    'an empty group beside the item': { ...ITEM, $or: [] },
    'null as the group': { ...ITEM, $or: null },
    'a field beside the group': { field: 'f', $or: [OTHER] },
    'an operator beside the group': { op: '$eq', $or: [OTHER] },
  }) as Array<[string, ConditionItem]>
  const refusal = (place: string, both: ConditionItem): Error =>
    new ConditionInputError(`${place}${'field' in both ? " (field 'f')" : ''}: a condition item must not contain '$and' or '$or'`)

  describe.each([
    ...ENTRANCES,
    ['validateConditionItem()', (item: Condition) => validateConditionItem(item)],
    ['addCondition()', (item: Condition) => ConditionBuilder.create().addCondition(item as ConditionItem)],
  ])('is refused by %s', (_entrance, enter) => {
    it.each(BOTH)('%s', (_name, both) => {
      expect(() => enter(both)).toThrow(refusal('condition', both))
    })
  })

  describe.each(ENTRANCES)('is refused by %s inside a group', (_entrance, enter) => {
    it.each(BOTH)('%s', (_name, both) => {
      const nested = (): unknown => enter({ $or: [ITEM, { $and: [ITEM, both] }] })
      expect(nested).toThrow(refusal('condition.$or[1].$and[1]', both))
    })
  })
})

describe('a missing condition is not an empty one, which selects every row', () => {
  const THE_CONSTRUCTOR: Entrance = ['the constructor', (condition) => new ConditionBuilder(condition)]

  describe.each([...ENTRANCES, THE_CONSTRUCTOR])('%s', (_entrance, enter) => {
    it.each<[unknown, string]>([
      [undefined, "'undefined' (undefined)"],
      [null, 'null'],
      ['', "'' (string)"],
      [0, "'0' (number)"],
      [false, "'false' (boolean)"],
    ])('refuses %j', (missing, got) => {
      expect(() => enter(missing as never)).toThrow(new ConditionInputError(`condition: a condition must be an object, got ${got}`))
    })
  })

  it('from() does not start an empty builder, as create() does', () => {
    expect(ConditionBuilder.from as () => unknown).toThrow(
      new ConditionInputError("condition: a condition must be an object, got 'undefined' (undefined)")
    )
  })

  it.each<[string, unknown[], string]>([
    ['create(undefined)', [undefined], "'undefined' (undefined)"],
    ["create(undefined, '$eq', 1)", [undefined, '$eq', 1], "'undefined' (undefined)"],
    ['create(null)', [null], 'null'],
    ["create('f')", ['f'], "'f' (string)"],
  ])('%s is an error, and says what it got', (_name, args, got) => {
    expect(() => (ConditionBuilder.create as (...given: unknown[]) => unknown)(...args)).toThrow(
      new Error(
        `Invalid arguments for ConditionBuilder.create(): expected no arguments, a descriptor object, or (field, operator, value), got ${got}`
      )
    )
  })

  it.each<[string, unknown[]]>([
    ['undefined', [undefined, 1]],
    ['undefined', [undefined, undefined]],
    ['undefined', [undefined]],
    ['null', [null, 1]],
    ['5', [5, 1]],
    ['an array', [['$eq'], 1]],
    ['an object', [{ toString: 1 }, 1]],
  ])('a forgotten operator does not lose the condition: %s in (field, %j)', (shown, rest) => {
    const refusal = new Error(`Unknown operator: ${shown} (field 'f')`)
    const where = (builder: ConditionBuilder): unknown => (builder.where as (...given: unknown[]) => unknown).call(builder, 'f', ...rest)
    expect(() => where(ConditionBuilder.create())).toThrow(refusal)
    expect(() => ConditionBuilder.create().orGroup(where)).toThrow(refusal)
    expect(() => (ConditionBuilder.create as (...given: unknown[]) => unknown)('f', ...rest)).toThrow(refusal)
  })

  it.each<[string, () => ConditionBuilder]>([
    ['create()', () => ConditionBuilder.create()],
    ['create({})', () => ConditionBuilder.create({})],
    ['new ConditionBuilder()', () => new ConditionBuilder()],
  ])('%s starts an empty builder', (_name, start) => {
    expect(start().build()).toEqual({ $and: [] })
    expect(start().addCondition(ITEM).build()).toEqual(ITEM)
  })

  describe('a delete with a typing error in the name', () => {
    const OPS: Record<string, '$eq' | '$ne'> = { is: '$eq', not: '$ne' }
    const body: any = { operator: 'is', condition: { field: 'id', op: '$eq', value: 2 }, where: { id: 2 }, field: 'id' }

    const idsAfterDelete = async (build: () => ConditionBuilder): Promise<unknown[]> => {
      const users = new Database(':memory:')
      users.exec('create table users (id integer); insert into users values (1), (2), (3)')
      const db = new Kysely<any>({ dialect: new SqliteDialect({ database: users }) })
      try {
        await forKysely('sqlite', build().build())(db.deleteFrom('users')).execute()
      } catch {
        // The kind of error is tested above. Here only the rows count
      }
      return users.prepare('select id from users').pluck().all()
    }

    it.each<[string, () => ConditionBuilder]>([
      ['from(body.conditon)', () => ConditionBuilder.from(body.conditon)],
      ['new ConditionBuilder(body.conditon)', () => new ConditionBuilder(body.conditon)],
      ['create(body.were)', () => ConditionBuilder.create(body.were)],
      ["create(body.feild, '$eq', 2)", () => ConditionBuilder.create(body.feild, '$eq', 2)],
      ['from() with a list that was never filled', () => ConditionBuilder.from({ $or: new Array(1) })],
      [
        'where(field, OPS[body.oprator], 2)',
        () => {
          const builder = ConditionBuilder.create()
          builder.where('id', OPS[body.oprator], 2)
          return builder
        },
      ],
    ])('%s deletes nothing', async (_name, build) => {
      expect(await idsAfterDelete(build)).toEqual([1, 2, 3])
    })

    it.each<[string, () => ConditionBuilder]>([
      ['from(body.condition)', () => ConditionBuilder.from(body.condition)],
      ['new ConditionBuilder(body.condition)', () => new ConditionBuilder(body.condition)],
      ['create(body.where)', () => ConditionBuilder.create(body.where)],
      ["create(body.field, '$eq', 2)", () => ConditionBuilder.create(body.field, '$eq', 2)],
      ['where(field, OPS[body.operator], 2)', () => ConditionBuilder.create().where('id', OPS[body.operator], 2)],
    ])('and with the right name, %s deletes one row', async (_name, build) => {
      expect(await idsAfterDelete(build)).toEqual([1, 3])
    })
  })

  it('the compiler refuses a variable that can be undefined', () => {
    const stored = undefined as Condition | undefined
    const where = undefined as { id: number } | undefined
    const field = undefined as string | undefined
    const op = undefined as '$eq' | undefined
    const calls = [
      // @ts-expect-error
      () => ConditionBuilder.create().where('id', op, 1),
      // @ts-expect-error
      () => ConditionBuilder.from(stored),
      // @ts-expect-error
      () => new ConditionBuilder(stored),
      // @ts-expect-error
      () => ConditionBuilder.create(where),
      // @ts-expect-error
      () => ConditionBuilder.create(field, '$eq', 1),
    ]
    for (const call of calls) {
      expect(call).toThrow()
    }
  })

  it('the compiler refuses a flag that can be undefined, but an item without a value passes at run time', () => {
    const flag = undefined as boolean | undefined
    // @ts-expect-error
    expect(ConditionBuilder.create('f', '$isnull', flag).build()).toEqual(raw('$isnull'))
    // @ts-expect-error
    expect(ConditionBuilder.create().where('f', '$notnull', flag).build()).toEqual(raw('$notnull'))
    expect(ConditionBuilder.create('f', '$isnull', false).where('f', '$isnull').build()).toEqual({ $and: [raw('$notnull'), raw('$isnull')] })
  })
})

describe('a tree has at most 50 levels of groups', () => {
  /** Every group has two members, because build() removes a group of one. */
  const tree = (levels: number, root: '$and' | '$or' = '$and'): Condition => {
    let condition: Condition = ITEM
    for (let level = levels; level > 0; level--) condition = { [level === 1 ? root : '$and']: [OTHER, condition] } as Condition
    return condition
  }
  const TOO_DEEP = new ConditionInputError('Maximum nesting depth of 50 exceeded')

  describe.each([...ENTRANCES, ['the constructor', (condition) => new ConditionBuilder(condition)] as Entrance])('%s', (_entrance, enter) => {
    it('accepts 50 levels and refuses 51', () => {
      expect(() => enter(tree(50))).not.toThrow()
      expect(() => enter(tree(51))).toThrow(TOO_DEEP)
      expect(() => enter({ $and: [OTHER, tree(50, '$or')] })).toThrow(TOO_DEEP)
    })

    it.each<[string, () => unknown]>([
      ['100000 levels', () => tree(100_000)],
      [
        'a group that contains itself',
        () => {
          const group: Condition = { $and: [ITEM] }
          group.$and!.push(group)
          return group
        },
      ],
      ['a deep $or beside an $and', () => ({ $and: [ITEM], $or: [tree(100_000)] })],
      ['a deep group in an item', () => ({ ...ITEM, $or: [tree(100_000)] })],
    ])('refuses %s without a stack overflow', (_name, make) => {
      expect(() => enter(make() as Condition)).toThrow(TOO_DEEP)
    })
  })

  it('from() counts the $and that it puts around an $or', () => {
    expect(() => ConditionBuilder.from(tree(49, '$or'))).not.toThrow()
    expect(() => ConditionBuilder.from(tree(50, '$or'))).toThrow(TOO_DEEP)
  })

  describe.each(ENTRANCES)('%s accepts the deepest tree that the builder makes', (_entrance, enter) => {
    const nest = (builder: ConditionBuilder, groups: number, method: 'andGroup' | 'orGroup'): ConditionBuilder =>
      groups === 0
        ? builder.where('f').eq(1).where('g').eq(2)
        : builder
            .where('f')
            .eq(1)
            [method]((group) => nest(group, groups - 1, method))

    it.each<[string, () => ConditionBuilder]>([
      ['with andGroup()', () => nest(ConditionBuilder.create(), 49, 'andGroup')],
      ['with orGroup()', () => nest(ConditionBuilder.create(), 49, 'orGroup')],
      ['from an $and', () => ConditionBuilder.from(tree(50)).where('h').eq(3)],
      ['from an $or', () => ConditionBuilder.from(tree(49, '$or')).where('h').eq(3)],
      ['from an $or, with groups', () => nest(ConditionBuilder.from(tree(49, '$or')), 49, 'orGroup')],
    ])('%s', (_name, build) => {
      expect(() => enter(build().build())).not.toThrow()
    })
  })
})

describe('a field name that a database library reads in its own way', () => {
  /** `place` is how the error names where the field stands: a filter of a client is no condition. */
  type NamedEntrance = [entrance: string, enter: (field: string) => unknown, place?: string]
  const DATA: NamedEntrance[] = [
    ...ENTRANCES.map(([name, enter]): NamedEntrance => [name, (field) => enter({ field, op: '$eq', value: 1 })]),
    ['the constructor', (field) => new ConditionBuilder({ field, op: '$eq', value: 1 })],
    ['validateConditionItem()', (field) => validateConditionItem({ field, op: '$eq', value: 1 })],
    ['addCondition()', (field) => ConditionBuilder.create().addCondition({ field, op: '$eq', value: 1 })],
    ['the Kendo adapter', (field) => new KendoFilterAdapter().deserialize({ field, operator: 'eq', value: 1 }, { fields: '*' }), 'filter'],
  ]
  const CALLS: NamedEntrance[] = [
    ['where(field).eq()', (field) => ConditionBuilder.create().where(field).eq(1)],
    ['where(field, op, value)', (field) => ConditionBuilder.create().where(field, '$eq', 1)],
    ['create(field, op, value)', (field) => ConditionBuilder.create(field, '$eq', 1)],
  ]
  const DESCRIPTORS: NamedEntrance[] = [
    ['{ field: value }', (field) => ConditionBuilder.create({ [field]: 1 })],
    ['{ field: { $gt: value } }', (field) => ConditionBuilder.create().where({ [field]: { $gt: 1 } })],
    ['{ field: { op, value } }', (field) => ConditionBuilder.create({ [field]: { op: '$eq', value: 1 } })],
  ]
  const REFUSED = ['*', 'users.*', '*.id', 'a*b', '?', 'name??', 'a?b', '__proto__', '$', '$exists', '$some', '$none', '$every', '$id']
  const GROUP_KEYS = ['$and', '$or']
  const TABLE = [
    ...DATA.map(([entrance, enter, place]) => ({ entrance, enter, place, refused: [...REFUSED, ...GROUP_KEYS], Kind: ConditionInputError })),
    ...CALLS.map(([entrance, enter, place]) => ({ entrance, enter, place, refused: [...REFUSED, ...GROUP_KEYS], Kind: Error })),
    ...DESCRIPTORS.map(([entrance, enter, place]) => ({ entrance, enter, place, refused: REFUSED, Kind: Error })),
  ]

  describe.each(TABLE)('$entrance', ({ enter, place = 'condition', refused, Kind }) => {
    it.each(refused)('refuses %s', (field) => {
      expect(() => enter(field)).toThrow(
        new Kind(`${place} (field '${field}'): a field name must not start with '$', contain '*' or '?', or be '__proto__'`)
      )
    })

    it.each(['users.id', 'price$', 'a$b', '_id', '_proto_', 'a.__proto__', '__PROTO__', 'constructor', 'toString'])('accepts %s', (field) => {
      expect(() => enter(field)).not.toThrow()
    })
  })

  it.each(GROUP_KEYS)('%s as a key of the object form is still a built condition in the wrong place', (key) => {
    expect(() => ConditionBuilder.create({ [key]: [ITEM] } as never)).toThrow(/looks like a built Condition/)
  })
})

const knexDb = knex({ client: 'better-sqlite3', useNullAsDefault: true })
const kyselyDb = new Kysely<any>({ dialect: new SqliteDialect({ database: new Database(':memory:') }) })

/** Calls serialize(), and gives back a function that makes the query. */
const APPLIERS: Array<[name: string, prepare: (condition: Condition) => () => unknown]> = [
  [
    'Knex',
    (condition) => {
      const apply = forKnex('sqlite', condition)
      return () => {
        const { sql, bindings } = apply(knexDb('t')).toSQL()
        return { sql, bindings }
      }
    },
  ],
  [
    'Kysely',
    (condition) => {
      const apply = forKysely('sqlite', condition)
      return () => {
        const { sql, parameters } = apply(kyselyDb.selectFrom('t').selectAll()).compile()
        return { sql, parameters }
      }
    },
  ],
]

describe.each(APPLIERS)('%s reads the condition again when it makes the query', (_adapter, prepare) => {
  it.each<[string, Condition[]]>([
    ['an empty group', []],
    ['a group of one', [ITEM]],
  ])('an item added to %s after serialize() is in the query', (_name, items) => {
    const group = { $and: [...items] }
    const query = prepare(group)
    group.$and.push(OTHER)
    expect(query()).toEqual(prepare({ $and: [...items, OTHER] })())
  })

  it('an item added between two uses of one applier is in the second query', () => {
    const group = { $and: [ITEM] }
    const query = prepare(group)
    expect(query()).toEqual(prepare(ITEM)())
    group.$and.push(OTHER)
    expect(query()).toEqual(prepare({ $and: [ITEM, OTHER] })())
  })

  it('an item removed from a group after serialize() is not', () => {
    const group = { $and: [ITEM, OTHER] }
    const query = prepare(group)
    group.$and.shift()
    expect(query()).toEqual(prepare(OTHER)())
  })

  it.each([
    ['an object as its value', { value: { $ne: null } }, '$eq requires a simple value (string|number|Date|boolean|null)'],
    ['undefined as its value', { value: undefined }, 'value is required for operator $eq'],
    ['a group beside it', { $or: [OTHER] }, "a condition item must not contain '$and' or '$or'"],
  ])('an item that gets %s after serialize() is refused', (_name, change, message) => {
    const item = { ...ITEM }
    const query = prepare({ $and: [OTHER, item] })
    Object.assign(item, change)
    expect(query).toThrow(new ConditionInputError(`condition.$and[1] (field 'f'): ${message}`))
  })
})

describe('a key that holds undefined counts as absent', () => {
  const ADAPTERS: Entrance[] = [
    ...APPLIERS.map(([name, prepare]): Entrance => [name, (condition) => prepare(condition)()]),
    ['MikroORM', (condition) => forMikroOrm('postgres', condition)],
  ]
  const either = [ITEM, OTHER]
  const itemWithKeys = { ...ITEM, $and: undefined, $or: undefined } as unknown as ConditionItem

  const SAME = Object.entries<[given: unknown, plain: Condition]>({
    'an item': [itemWithKeys, ITEM],
    'an item in a group': [{ $or: [OTHER, itemWithKeys] }, { $or: [OTHER, ITEM] }],
    'an item without a value': [{ ...raw('$isnull'), value: undefined }, raw('$isnull')],
    'a group': [{ $and: undefined, $or: either }, { $or: either }],
    'a group with the fields of an item, unused': [{ field: undefined, op: null, value: null, $or: either }, { $or: either }],
  })
  class Node {
    public constructor(private readonly item: ConditionItem) {}
    public get field(): string {
      return this.item.field
    }
    public get op(): string {
      return this.item.op
    }
    public get value(): unknown {
      return 'value' in this.item ? this.item.value : undefined
    }
  }
  const SAME_IN_ADAPTERS: typeof SAME = [
    ['an unknown key in an item', [{ ...ITEM, note: 'x' }, ITEM]],
    ['an unknown key in a group', [{ $or: either, note: 'x' }, { $or: either }]],
    ['a class with getters', [new Node(ITEM), ITEM]],
  ]

  describe.each(ADAPTERS)('%s', (_adapter, write) => {
    it.each([...SAME, ...SAME_IN_ADAPTERS])('%s', (_name, [given, plain]) => {
      expect(write(given as Condition)).toEqual(write(plain))
    })
  })

  it.each(SAME)('from(): %s', (_name, [given, plain]) => {
    expect(ConditionBuilder.from(given as Condition).build()).toEqual(ConditionBuilder.from(plain).build())
  })

  it('what the builder adds afterwards narrows the condition', () => {
    const narrowed = (condition: unknown): Condition =>
      ConditionBuilder.from(condition as Condition)
        .where('h', '$eq', 3)
        .build()
    const added: Condition = { field: 'h', op: '$eq', value: 3 }
    expect(narrowed(itemWithKeys)).toEqual({ $and: [ITEM, added] })
    expect(narrowed({ $and: undefined, $or: either })).toEqual({ $and: [{ $or: either }, added] })
    expect(ConditionBuilder.create({ g: 2 }).addCondition(itemWithKeys).build()).toEqual({ $and: [OTHER, ITEM] })
  })

  it('isConditionGroup() needs a group key that is not undefined', () => {
    expect([itemWithKeys, ITEM, { $and: undefined }, { $or: undefined }].map(isConditionGroup)).toEqual([false, false, false, false])
    expect([{ $and: undefined, $or: either }, { $and: either }, { $or: [] }].map(isConditionGroup)).toEqual([true, true, true])
  })
})

describe('a condition does not change after it was added or built', () => {
  it('when the caller changes the item given to addCondition()', () => {
    const list = [1, 2]
    const builder = ConditionBuilder.create().addCondition(raw('$in', list))
    list.push(3)
    expect(builder.build()).toEqual(raw('$in', [1, 2]))
  })

  it('when the caller changes what build() returned', () => {
    const builder = ConditionBuilder.create().where('f').in([1, 2])
    ;(builder.build() as { value: number[] }).value.push(3)
    expect(builder.build()).toEqual(raw('$in', [1, 2]))
  })

  it('and a group callback that throws leaves the builder usable', () => {
    const builder = ConditionBuilder.create().where('f').eq(1)
    const stop = (): never => {
      throw new Error('stop')
    }
    expect(() => builder.orGroup(stop)).toThrow('stop')
    expect(builder.where('f').eq(2).where('f').eq(3).build()).toEqual({ $and: [raw('$eq', 1), raw('$eq', 2), raw('$eq', 3)] })
  })
})

it('49 nested groups are accepted and the 50th throws', () => {
  const nest = (builder: ConditionBuilder, groups: number): ConditionBuilder =>
    groups === 0 ? builder.where('f').eq(1) : builder.andGroup((group) => nest(group, groups - 1))

  expect(ConditionBuilder.MAX_NESTING_DEPTH).toBe(50)
  expect(nest(ConditionBuilder.create(), 49).build()).toEqual(raw('$eq', 1))
  expect(() => nest(ConditionBuilder.create(), 50)).toThrow('Maximum nesting depth of 50 exceeded')
})

describe('Kendo input', () => {
  const read = (filter: unknown): ConditionBuilder => new KendoFilterAdapter().deserialize(filter as KendoFilter, { fields: ['f', 'g'] })
  const parse = (filter: unknown) => (): unknown => read(filter)

  it.each(['lt', 'lte', 'gt', 'gte', 'in'])('%s refuses a missing and a null value', (operator) => {
    expect(parse({ field: 'f', operator })).toThrow(/field 'f'/)
    expect(parse({ field: 'f', operator, value: null })).toThrow(/field 'f'/)
  })

  it.each(['eq', 'neq'])('%s refuses a missing value, an object and an array', (operator) => {
    expect(parse({ field: 'f', operator })).toThrow(/field 'f'/)
    expect(parse({ field: 'f', operator, value: { $ne: null } })).toThrow(/field 'f'/)
    expect(parse({ field: 'f', operator, value: [1] })).toThrow(/field 'f'/)
  })

  it.each(['AND', 'xor', '', null, undefined, 1])('refuses the logic %j', (logic) => {
    const filters = [
      { field: 'a', operator: 'eq', value: 1 },
      { field: 'b', operator: 'eq', value: 2 },
    ]
    expect(parse({ logic, filters })).toThrow(/requires 'logic' to be 'and' or 'or'/)
  })

  const leaf = { field: 'f', operator: 'eq', value: 1 }
  const hidden = [{ field: 'g', operator: 'eq', value: 2 }]

  it.each([
    ['a group beside the filter', { ...leaf, logic: 'or', filters: hidden }],
    ['an empty group beside the filter', { ...leaf, logic: 'or', filters: [] }],
    ['a field beside the group', { logic: 'or', filters: hidden, field: 'f' }],
    ['an operator beside the group', { logic: 'or', filters: hidden, operator: 'eq' }],
    ['only a logic beside the filter', { ...leaf, logic: 'or' }],
    ['only filters beside the filter', { ...leaf, filters: hidden }],
    ['only empty filters beside the filter', { ...leaf, filters: [] }],
    ['filters and a logic that is null beside the filter', { ...leaf, logic: null, filters: hidden }],
    ['a logic and filters that are null beside the filter', { ...leaf, logic: 'or', filters: null }],
    ['only a field beside a logic', { field: 'f', logic: 'or' }],
    ['only an operator beside filters', { operator: 'eq', filters: hidden }],
  ])('refuses %s', (_name, both) => {
    const message = /^Kendo filter (for field 'f'|with 'field' or 'operator') must not contain 'logic' or 'filters'$/
    expect(parse(both)).toThrow(message)
    expect(parse({ logic: 'and', filters: [leaf, both] })).toThrow(message)
    expect(parse({ logic: 'and', filters: [leaf, { logic: 'or', filters: [both] }] })).toThrow(message)
  })

  it('a group without filters is refused', () => {
    expect(parse({ logic: 'and' })).toThrow("Kendo composite filter requires 'filters' to be an array")
  })

  describe.each([null, undefined])('a member that is %s counts as absent', (absent) => {
    it.each<[string, object, unknown]>([
      ['field and operator of a group', { field: absent, operator: absent }, { logic: 'or', filters: [leaf, ...hidden] }],
      ['filters of a filter', { filters: absent }, leaf],
      ['logic and filters of a filter', { logic: absent, filters: absent }, leaf],
    ])('%s', (_name, members, filter) => {
      expect(read({ ...(filter as object), ...members }).build()).toEqual(read(filter).build())
    })
  })
})
