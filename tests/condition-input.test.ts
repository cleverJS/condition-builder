import Database from 'better-sqlite3'
import knex from 'knex'
import { Kysely, SqliteDialect } from 'kysely'
import { describe, expect, it } from 'vitest'

import { Condition, ConditionBuilder, ConditionItem, KendoFilter, KendoFilterAdapter } from '../src'
import { KNOWN_OPERATORS } from '../src/utils'

import { forKnex, forKysely, forMikroOrm } from './support/adapters'

const JAN_2 = new Date(Date.UTC(2026, 0, 2))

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
  'two objects': [{}, {}],
  'two booleans': [true, false],
}

// README, "Operators"
const COMPARABLE = ['text', 'a number', 'a Date']
const LISTS = ['an empty array', 'one number', 'two numbers', 'three numbers']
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
  $between: ['two numbers'],
  $notbetween: ['two numbers'],
  $isnull: ['no value'],
  $notnull: ['no value'],
}

it('every operator is in WAYS and in ACCEPTS', () => {
  expect(new Set(WAYS.map(({ op }) => op))).toEqual(KNOWN_OPERATORS)
  expect(new Set(Object.keys(ACCEPTS))).toEqual(KNOWN_OPERATORS)
})

describe('from() takes a value only when the operator can use it', () => {
  describe.each(Object.entries(ACCEPTS))('%s', (op, accepted) => {
    it.each(Object.entries(VALUES))('%s', (name, value) => {
      const parse = (): unknown => ConditionBuilder.from({ $and: [raw(op, value)] })
      if (accepted.includes(name)) expect(parse).not.toThrow()
      else expect(parse).toThrow(/^condition\.\$and\[0\] \(field 'f'\): /)
    })
  })

  it.each([
    ['a blank field', { field: '  ', op: '$eq', value: 1 }, /'field' must be a non-empty string/],
    ['an array', [], /must be an object, got an array/],
    ['null in a group', { $and: [null] }, /\$and\[0\]: a condition must be an object, got null/],
    ['a group that is not an array', { $or: raw('$eq', 1) }, /\$or must be an array, got an object/],
  ])('refuses %s', (_name, condition, message) => {
    expect(() => ConditionBuilder.from(condition as unknown as Condition)).toThrow(message)
  })

  it.each(['$isnull', '$notnull'])('a descriptor takes only a boolean for %s', (op) => {
    expect(() => ConditionBuilder.create({ f: { [op]: 'x' } } as never)).toThrow(`${op} accepts only a boolean`)
    expect(() => ConditionBuilder.create({ f: { [op]: 0 } } as never)).toThrow(`${op} accepts only a boolean`)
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

describe('a raw condition that skipped from()', () => {
  const knexDb = knex({ client: 'better-sqlite3', useNullAsDefault: true })
  const kyselyDb = new Kysely<any>({ dialect: new SqliteDialect({ database: new Database(':memory:') }) })
  const toKnex = (condition: Condition): unknown => forKnex('sqlite', condition)(knexDb('t')).toSQL()
  const toKysely = (condition: Condition) => forKysely('sqlite', condition)(kyselyDb.selectFrom('t').selectAll()).compile()
  const toMikroOrm = (condition: Condition): unknown => forMikroOrm('postgres', condition)

  describe.each([
    ['Knex', toKnex],
    ['Kysely', toKysely],
    ['MikroORM', toMikroOrm],
  ])('%s', (_adapter, write) => {
    it('refuses an unknown operator', () => {
      expect(() => write(raw('$bogus', 1))).toThrow('Unsupported operator: $bogus')
    })

    it('refuses $and and $or in one group', () => {
      expect(() => write({ $and: [raw('$eq', 1)], $or: [raw('$eq', 2)] })).toThrow(/either '\$and' or '\$or', not both/)
    })
  })

  const UNDEFINED = Object.keys(ACCEPTS)
    .filter((op) => op !== '$isnull' && op !== '$notnull')
    .map((op): [string, Condition] => {
      const takesArray = /in$|between$/.test(op)
      return [op, { field: 'f', op, value: takesArray ? [1, undefined] : undefined } as unknown as Condition]
    })

  // MikroORM: mikro-orm-adapter.test.ts
  it.each(UNDEFINED)('Knex refuses undefined for %s', (_op, condition) => {
    expect(() => toKnex(condition)).toThrow(/Undefined binding/)
  })

  it.each(UNDEFINED)('known defect: Kysely binds undefined for %s instead of refusing it', (_op, condition) => {
    expect(toKysely(condition).parameters).toContain(undefined)
  })

  it.each([
    ['an object acts as an operator', { $ne: null }],
    ['an array acts as $in', [5, 10]],
  ])('known defect: as the value of $eq in MikroORM, %s instead of being refused', (_name, value) => {
    expect(toMikroOrm(raw('$eq', value))).toEqual({ f: value })
  })
})

describe('Kendo input', () => {
  const parse = (filter: unknown) => (): unknown => new KendoFilterAdapter().deserialize(filter as KendoFilter)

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
})
