import knex from 'knex'
import { describe, expect, it } from 'vitest'

import {
  Condition,
  ConditionAdapterRegistry,
  ConditionBuilder,
  ConditionInputError,
  ConditionItem,
  KendoFilter,
  KendoFilterAdapter,
  KnexConditionAdapter,
  pruneEmptyGroups,
  resolveField,
  validateCondition,
  validateConditionItem,
} from '../src'

import { forKnex, forKysely, forMikroOrm } from './support/adapters'

const ITEM: Condition = { field: 'f', op: '$eq', value: 1 }
const LEAF: KendoFilter = { field: 'f', operator: 'eq', value: 1 }
const FIELDS = { fields: ['f'] }

const create = (...args: unknown[]): unknown => (ConditionBuilder.create as (...given: unknown[]) => unknown)(...args)
const where = (...args: unknown[]): unknown =>
  (ConditionBuilder.create().where as (...given: unknown[]) => unknown).apply(ConditionBuilder.create(), args)
const from = (condition: unknown): unknown => ConditionBuilder.from(condition as Condition)
const add = (item: unknown): unknown => ConditionBuilder.create().addCondition(item as ConditionItem)
const kendo = (filter: unknown, options: unknown = FIELDS): unknown =>
  new KendoFilterAdapter().deserialize(filter as KendoFilter, options as typeof FIELDS)
const pattern = (value: string): Condition => ({ field: 'f', op: '$like', value })

const nested = (levels: number, build: (inner: unknown) => unknown, inner: unknown): unknown => {
  let made = inner
  for (let level = 0; level < levels; level++) made = build(made)
  return made
}
const TOO_DEEP = nested(51, (condition) => ({ $and: [condition] }), ITEM)
const DEEP_VALUE = nested(100_000, (value) => [value], 1)
const PROXY = new Proxy([1], {})
/** Gives the applier a condition that was right in serialize(). */
const changedLater = (serialize: (condition: Condition) => (query: any) => unknown): unknown => {
  const group: Condition = { $and: [ITEM] }
  const apply = serialize(group)
  group.$and!.push({ ...ITEM, value: undefined } as never)
  return apply(knex({ client: 'pg' })('t'))
}
const nestGroups = (method: 'andGroup' | 'orGroup'): unknown => {
  const nest = (builder: ConditionBuilder, groups: number): ConditionBuilder =>
    groups === 0 ? builder.where('f').eq(1) : builder[method]((group) => nest(group, groups - 1))
  return nest(ConditionBuilder.create(), 50)
}

type Case = [name: string, run: () => unknown]

const READS_DATA: Case[] = [
  ['from(): no item', () => from({})],
  ['from(): no condition', () => from([])],
  ['from(): a forgotten condition', () => from(undefined)],
  ['from() without an argument', () => (ConditionBuilder.from as () => unknown)()],
  ['from(): a hole in a group', () => from({ $or: [ITEM, , ITEM] })],
  ['from(): an unknown operator', () => from({ ...ITEM, op: '$bogus' })],
  ['from(): a refused name', () => from({ ...ITEM, field: 'users.*' })],
  ['from(): a wrong value', () => from({ ...ITEM, value: {} })],
  ['from(): a value beside $isnull', () => from({ ...ITEM, op: '$isnull' })],
  ['from(): no value', () => from({ field: 'f', op: '$eq' })],
  ['from(): a value that cannot be cloned', () => from({ ...ITEM, value: () => 1 })],
  ['from(): a value nested too deep to be cloned', () => from({ ...ITEM, value: DEEP_VALUE })],
  ['from(): a group that is no array', () => from({ $and: {} })],
  ['from(): $and and $or', () => from({ $and: [ITEM], $or: [ITEM] })],
  ['from(): an item and a group', () => from({ ...ITEM, $or: [ITEM] })],
  ['from(): too deep', () => from(TOO_DEEP)],
  ['the constructor', () => new ConditionBuilder({} as Condition)],
  ['the constructor: a forgotten condition', () => new ConditionBuilder(undefined as never)],
  ['addCondition(): a wrong value', () => add({ ...ITEM, value: undefined })],
  ['addCondition(): a refused name', () => add({ ...ITEM, field: '$exists' })],
  ['addCondition(): a value that cannot be cloned', () => add({ ...ITEM, value: () => 1 })],
  ['validateCondition()', () => validateCondition(null)],
  ['validateConditionItem()', () => validateConditionItem([])],
  ['pruneEmptyGroups()', () => pruneEmptyGroups({ $and: [], $or: [] })],
  ['serialize() for Knex', () => forKnex('postgres', {} as Condition)],
  ['serialize() for Kysely', () => forKysely('postgres', {} as Condition)],
  ['serialize() for MikroORM', () => forMikroOrm('postgres', {} as Condition)],
  ['the applier of Knex', () => changedLater((condition) => forKnex('postgres', condition))],
  ['the applier of Kysely', () => changedLater((condition) => forKysely('postgres', condition))],
  ['resolveField(): a name that is not in the list', () => resolveField('g', ['f'])],
  ['resolveField(): no name', () => resolveField(undefined as never, ['f'])],
  ['Kendo: a name that is not in the list', () => kendo({ ...LEAF, field: 'g' })],
  ['Kendo: a refused name', () => kendo({ ...LEAF, field: 'f??' }, { fields: '*' })],
  ['Kendo: no filter', () => kendo(null)],
  ['Kendo: null in a group', () => kendo({ logic: 'and', filters: [null] })],
  ['Kendo: a hole in a group', () => kendo({ logic: 'and', filters: [LEAF, , LEAF] })],
  ['Kendo: no field', () => kendo({ operator: 'eq', value: 1 })],
  ['Kendo: no operator', () => kendo({ field: 'f', value: 1 })],
  ['Kendo: an unknown operator', () => kendo({ ...LEAF, operator: 'near' })],
  ['Kendo: a text operator without a text', () => kendo({ ...LEAF, operator: 'contains', value: null })],
  ['Kendo: in without a list', () => kendo({ ...LEAF, operator: 'in' })],
  ['Kendo: a value that the condition refuses', () => kendo({ ...LEAF, value: {} })],
  ['Kendo: filters is no array', () => kendo({ logic: 'and', filters: {} })],
  ['Kendo: an unknown logic', () => kendo({ logic: 'xor', filters: [] })],
  ['Kendo: a logic that has no text', () => kendo({ logic: { toString: 1 }, filters: [] })],
  ['Kendo: a filter and a group', () => kendo({ ...LEAF, logic: 'and', filters: [] })],
  ['Kendo: too deep', () => kendo({ logic: 'and', filters: [{ logic: 'or', filters: [LEAF] }] }, { ...FIELDS, maxDepth: 1 })],
  ['Kendo: too many values', () => kendo({ ...LEAF, operator: 'in', value: [1, 2] }, { ...FIELDS, maxValues: 1 })],
]

const WRITTEN_IN_CODE: Case[] = [
  [
    'where(field).eq(undefined)',
    () =>
      ConditionBuilder.create()
        .where('f')
        .eq(undefined as never),
  ],
  [
    'where(field).eq(null)',
    () =>
      ConditionBuilder.create()
        .where('f')
        .eq(null as never),
  ],
  [
    'where(field).gt(null)',
    () =>
      ConditionBuilder.create()
        .where('f')
        .gt(null as never),
  ],
  ['where(field).in([])', () => ConditionBuilder.create().where('f').in([])],
  [
    'where(field).eq(): a Date that cannot be cloned',
    () =>
      ConditionBuilder.create()
        .where('f')
        .eq(new Proxy(new Date(0), {})),
  ],
  [
    'where(field).eq(): an object that is a Date only until it is cloned',
    () => ConditionBuilder.create().where('f').eq(Object.create(Date.prototype)),
  ],
  ['where(field).in(): a list that cannot be cloned', () => ConditionBuilder.create().where('f').in(PROXY)],
  [
    'where(field).between(): one value',
    () =>
      ConditionBuilder.create()
        .where('f')
        .between(1, undefined as never),
  ],
  ['where(field).eq(): a refused name', () => ConditionBuilder.create().where('users.*').eq(1)],
  ['where(field).isNull(): a refused name', () => ConditionBuilder.create().where('__proto__').isNull()],
  ['where() without a name', () => where('')],
  ['where() with a built condition', () => where({ $or: [ITEM] })],
  ['where(field, op, value): no value', () => where('f', '$eq', undefined)],
  ['where(field, op, value): an unknown operator', () => where('f', '$bogus', 1)],
  ['where(field, op, value): a forgotten operator', () => where('f', undefined, 1)],
  ['where(field, op, value): no range', () => where('f', '$between', [1])],
  ['where(field, op, value): no boolean', () => where('f', '$isnull', 'x')],
  ['where(field, op, value): a value that cannot be cloned', () => where('f', '$in', PROXY)],
  ['create() with a forgotten object', () => create(undefined)],
  ['create() with a forgotten field', () => create(undefined, '$eq', 1)],
  ['create() with a field only', () => create('f')],
  ['create() with a built condition', () => create(ITEM)],
  ['create(field, op, value): a value nested too deep to be cloned', () => create('f', '$eq', DEEP_VALUE)],
  ['the object form: a wrong value', () => create({ f: undefined })],
  ['the object form: null', () => create({ f: null })],
  ['the object form: a refused name', () => create({ $exists: 1 })],
  ['the object form: a value that cannot be cloned', () => create({ f: () => 1 })],
  ['the object form of where(): a value that cannot be cloned', () => where({ f: () => 1 })],
  ['the object form: an empty object', () => create({ f: {} })],
  ['the object form: an unknown key', () => create({ f: { bogus: 1 } })],
  ['the object form: `op` is no text', () => create({ f: { op: 1 } })],
  ['the object form: a forgotten flag', () => create({ f: { $isnull: undefined } })],
  ['the object form: an operator key beside `op`', () => create({ f: { op: '$gte', value: 1, $lte: 2 } })],
  ['the object form: `op` without a value', () => create({ f: { op: '$eq' } })],
  ['andGroup(): too deep', () => nestGroups('andGroup')],
  ['orGroup(): too deep', () => nestGroups('orGroup')],
  ['deserialize() without options', () => new KendoFilterAdapter().deserialize(LEAF, undefined as never)],
  ['deserialize() without fields', () => kendo(LEAF, {})],
  ['deserialize() with fieldMapping', () => kendo(LEAF, { fieldMapping: { f: 'g' } })],
  ['fields with something else in it', () => kendo(LEAF, { fields: [1] })],
  ['fields with a refused name', () => kendo(LEAF, { fields: { f: 'users.*' } })],
  ['fields with an empty name', () => kendo(LEAF, { fields: [''] })],
  ['fields with two targets for one name', () => kendo(LEAF, { fields: ['f', { f: 'g' }] })],
  ...[0, 51, -1, 1.5, NaN, '5', null].map((maxDepth): Case => [`maxDepth: ${String(maxDepth)}`, () => kendo(LEAF, { ...FIELDS, maxDepth })]),
  ...[0, -1, 1.5, NaN, Infinity, '500', null].map((maxValues): Case => [
    `maxValues: ${String(maxValues)}`,
    () => kendo(LEAF, { ...FIELDS, maxValues }),
  ]),
  ['resolveField() without a list', () => resolveField('f', undefined as never)],
  ['an adapter without a dialect', () => new KnexConditionAdapter({} as never)],
  ['a dialect that is not the one of the query', () => forKnex('postgres', ITEM)(knex({ client: 'mysql2' })('t'))],
  ['an adapter that is not registered', () => new ConditionAdapterRegistry().getSerializer('knex')],
  ['a deserializer that is not registered', () => new ConditionAdapterRegistry().getDeserializer('kendo')],
  ['a pattern that MikroORM cannot write for SQLite', () => forMikroOrm('sqlite', pattern('100\\%'))],
  ['a pattern that MikroORM cannot write for SQL Server', () => forMikroOrm('mssql', pattern('[\\_x]'))],
]

describe('what is thrown', () => {
  it.each(READS_DATA)('a ConditionInputError when data is wrong: %s', (_name, run) => {
    expect(run).toThrow(ConditionInputError)
    expect(run).toThrow(expect.objectContaining({ name: 'ConditionInputError' }))
  })

  it.each(WRITTEN_IN_CODE)('a plain Error when a call is wrong: %s', (_name, run) => {
    expect(run).toThrow(expect.objectContaining({ name: 'Error', constructor: Error }))
  })

  it('the two sides have the same base, so a check on Error still works', () => {
    expect(new ConditionInputError('text')).toBeInstanceOf(Error)
    expect(String(new ConditionInputError('text'))).toBe('ConditionInputError: text')
  })
})
