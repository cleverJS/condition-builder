import knex from 'knex'
import { describe, expect, it } from 'vitest'

import {
  anyCase,
  Condition,
  ConditionAdapterRegistry,
  ConditionBuilder,
  ConditionInputError,
  ConditionItem,
  IDeserializationOptions,
  KendoFilter,
  KendoFilterAdapter,
  KnexConditionAdapter,
  pruneEmptyGroups,
  resolveField,
  resolveValue,
  validateCondition,
  validateConditionItem,
} from '../src'

import { forKnex, forKysely, forMikroOrm } from './support/adapters'

const ITEM: Condition = { field: 'f', op: '$eq', value: 1 }
const LEAF: KendoFilter = { field: 'f', operator: 'eq', value: 1 }
const FIELDS = { fields: ['f'] }
const TYPED: IDeserializationOptions = { fields: ['f'], types: { f: 'number' } }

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
  ['from(): a number that is not finite', () => from({ ...ITEM, value: NaN })],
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
  ['resolveField(): a name that is in no letter case in the list', () => resolveField('g', anyCase(['f']))],
  ['resolveField(): no name, for a list in any letter case', () => resolveField(undefined as never, anyCase(['f']))],
  ['Kendo: a name that is in no letter case in the list', () => kendo({ ...LEAF, field: 'G' }, { fields: anyCase(['f']) })],
  ['resolveValue(): a name that is not in the list', () => resolveValue('g', 1, FIELDS)],
  ['resolveValue(): a value of another type', () => resolveValue('f', 'x', TYPED)],
  ['resolveValue(): an object', () => resolveValue('f', { $eq: 1 }, FIELDS)],
  ['resolveValue(): NUL', () => resolveValue('f', 'a\0', FIELDS)],
  ['Kendo: NUL', () => kendo({ ...LEAF, value: 'a\0' })],
  ['Kendo: NUL for a text operator', () => kendo({ ...LEAF, operator: 'contains', value: 'a\0' })],
  ['Kendo: a moment in a list', () => kendo({ ...LEAF, operator: 'in', value: ['2026-03-01T10:30Z'] }, { ...FIELDS, types: { f: 'date' } })],
  ['Kendo: a value of another type', () => kendo({ ...LEAF, value: 'x' }, TYPED)],
  ['Kendo: a value of another type in a list', () => kendo({ ...LEAF, operator: 'in', value: [1, 'x'] }, TYPED)],
  ['Kendo: a text operator for a number', () => kendo({ ...LEAF, operator: 'contains' }, TYPED)],
  ['Kendo: a boolean for an operator that takes none', () => kendo({ ...LEAF, operator: 'gt', value: true })],
  ['Kendo: a name that is not in the list', () => kendo({ ...LEAF, field: 'g' })],
  ['Kendo: a refused name', () => kendo({ ...LEAF, field: 'f??' }, { fields: '*' })],
  ['Kendo: no filter', () => kendo(null)],
  ['Kendo: null in a group', () => kendo({ logic: 'and', filters: [null] })],
  ['Kendo: a hole in a group', () => kendo({ logic: 'and', filters: [LEAF, , LEAF] })],
  ['Kendo: no field', () => kendo({ operator: 'eq', value: 1 })],
  ['Kendo: no operator', () => kendo({ field: 'f', value: 1 })],
  ['Kendo: an unknown operator', () => kendo({ ...LEAF, operator: 'near' })],
  ['Kendo: a text operator without a text', () => kendo({ ...LEAF, operator: 'contains', value: null })],
  ['Kendo: a text operator with a number that is not finite', () => kendo({ ...LEAF, operator: 'contains', value: JSON.parse('1e999') })],
  ['Kendo: in without a list', () => kendo({ ...LEAF, operator: 'in' })],
  ['Kendo: a value that the condition refuses', () => kendo({ ...LEAF, value: {} })],
  ['Kendo: a number that JSON.parse() turns into Infinity', () => kendo({ ...LEAF, value: JSON.parse('1e999') })],
  ['Kendo: filters is no array', () => kendo({ logic: 'and', filters: {} })],
  ['Kendo: an unknown logic', () => kendo({ logic: 'xor', filters: [] })],
  ['Kendo: a logic that has no text', () => kendo({ logic: { toString: 1 }, filters: [] })],
  ['Kendo: a filter and a group', () => kendo({ ...LEAF, logic: 'and', filters: [] })],
  ['Kendo: a filter with only the logic of a group', () => kendo({ ...LEAF, logic: 'and' })],
  ['Kendo: too deep', () => kendo({ logic: 'and', filters: [{ logic: 'or', filters: [LEAF] }] }, { ...FIELDS, maxDepth: 1 })],
  ['Kendo: too many values', () => kendo({ ...LEAF, operator: 'in', value: [1, 2] }, { ...FIELDS, maxValues: 1 })],
  [
    'Kendo: too many values for the adapter',
    () => new KendoFilterAdapter({ maxValues: 1 }).deserialize({ ...LEAF, operator: 'in', value: [1, 2] }, FIELDS),
  ],
]

/** The rest of a call where(field, ...rest) in which the field was forgotten. */
const AFTER_THE_FIELD: unknown[][] = [['$eq', 1], ['$between', [1, 2]], ['$between', [1]], ['$isnull'], ['$isnull', 'x'], ['$bogus', 1], [undefined]]
const FORGOTTEN_FIELD: Case[] = [undefined, null, '', ' '].flatMap((field) =>
  AFTER_THE_FIELD.map((rest): Case => {
    const shown = [field, ...rest].map((part) => JSON.stringify(part) ?? 'undefined')
    return [`where(${shown.join(', ')})`, () => where(field, ...rest)]
  })
)

const WRITTEN_IN_CODE: Case[] = [
  ...FORGOTTEN_FIELD,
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
  ['where(field).eq(): a number that is not finite', () => ConditionBuilder.create().where('f').eq(NaN)],
  ['where(field, op, value): a range to an infinity', () => where('f', '$between', [1, Infinity])],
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
  ['where(field, op, value): an operator that has no text', () => where('f', { toString: 1 }, 1)],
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
  ['anyCase() without a list', () => anyCase(undefined as never)],
  ['anyCase(): a refused name', () => anyCase(['users.*'])],
  ['anyCase(): two targets for one name', () => anyCase(['f', { f: 'g' }])],
  ['anyCase(): two targets for two spellings of one name', () => anyCase(['f', { F: 'g' }])],
  ['anyCase(): a list that is marked already', () => anyCase(anyCase(['f']) as never)],
  ['fields with a marked list in it', () => kendo(LEAF, { fields: ['f', anyCase(['g'])] })],
  ["types with the name of the client in another letter case, beside '*'", () => kendo(LEAF, { fields: anyCase(['*', { f: 'g' }]), types: { F: 'number' } })],
  ['types that are no map', () => kendo(LEAF, { ...FIELDS, types: ['f'] })],
  ['types with a word that is no type', () => kendo(LEAF, { ...FIELDS, types: { f: 'int' } })],
  ['types with a name that fields does not hold', () => kendo(LEAF, { ...FIELDS, types: { g: 'number' } })],
  ['types with the name of the client', () => kendo(LEAF, { fields: { f: 'g' }, types: { f: 'number' } })],
  ["types with the name of the client beside '*'", () => kendo(LEAF, { fields: ['*', { f: 'g' }], types: { f: 'number' } })],
  ['normalize that is no map', () => kendo(LEAF, { ...FIELDS, normalize: [String] })],
  ['normalize with an entry that is no function', () => kendo(LEAF, { ...FIELDS, normalize: { f: 'trim' } })],
  ['normalize with a name that fields does not hold', () => kendo(LEAF, { ...FIELDS, normalize: { g: String } })],
  ['normalize with the name of the client', () => kendo(LEAF, { fields: { f: 'g' }, normalize: { f: String } })],
  ['normalize for a field that holds no text', () => kendo(LEAF, { ...TYPED, normalize: { f: String } })],
  ['normalize with a function that returns no text', () => kendo(LEAF, { ...FIELDS, normalize: { f: Number } })],
  ['normalize with a function that returns a Promise', () => kendo(LEAF, { ...FIELDS, normalize: { f: (value: string) => Promise.resolve(value) } })],
  ['resolveValue(): normalize with a name that fields does not hold', () => resolveValue('f', 1, { ...FIELDS, normalize: { g: String } })],
  ...[0, 51, -1, 1.5, NaN, '5', null].flatMap((maxDepth): Case[] => [
    [`maxDepth: ${String(maxDepth)}`, () => kendo(LEAF, { ...FIELDS, maxDepth })],
    [`maxDepth: ${String(maxDepth)} in the constructor`, () => new KendoFilterAdapter({ maxDepth } as never)],
  ]),
  ...[0, -1, 1.5, NaN, Infinity, '500', null].flatMap((maxValues): Case[] => [
    [`maxValues: ${String(maxValues)}`, () => kendo(LEAF, { ...FIELDS, maxValues })],
    [`maxValues: ${String(maxValues)} in the constructor`, () => new KendoFilterAdapter({ maxValues } as never)],
  ]),
  ['resolveField() without a list', () => resolveField('f', undefined as never)],
  ['resolveValue() without options', () => resolveValue('f', 1, undefined as never)],
  ['resolveValue(): types with a word that is no type', () => resolveValue('f', 1, { ...FIELDS, types: { f: 'int' as never } })],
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

  it.each(FORGOTTEN_FIELD)('the error says that the field is missing: %s', (_name, run) => {
    expect(run).toThrow(new Error('Field name must be a non-empty string'))
  })

  it('the two sides have the same base, so a check on Error still works', () => {
    expect(new ConditionInputError('text')).toBeInstanceOf(Error)
    expect(String(new ConditionInputError('text'))).toBe('ConditionInputError: text')
  })
})

describe('a long text in an error', () => {
  const ANY_FIELD = { fields: '*' }
  const REPEATED: Array<[what: string, run: (text: string) => unknown]> = [
    ['from(): the field of a wrong value', (field) => from({ field, op: '$eq', value: {} })],
    ['from(): a refused field', (text) => from({ ...ITEM, field: text.replace(/.$/, '*') })],
    ['from(): a blank field', (text) => from({ ...ITEM, field: text.replaceAll('x', '\t') })],
    ['from(): the field of an item that is a group too', (field) => from({ ...ITEM, field, $or: [] })],
    ['from(): the operator', (op) => from({ ...ITEM, op: `$${op.slice(1)}` })],
    ['from(): a text in place of a condition', (text) => from({ $and: [text] })],
    ['from(): a bigint in place of a condition', (text) => from({ $and: [BigInt(text.replaceAll('x', '7'))] })],
    ['resolveField()', (name) => resolveField(name, ['f'])],
    ['resolveValue(): the field', (field) => resolveValue(field, 'y', { fields: [field], types: { [field]: 'number' } })],
    ['resolveValue(): the value', (value) => resolveValue('f', value, TYPED)],
    ['resolveValue(): the field of an object', (field) => resolveValue(field, {}, ANY_FIELD as IDeserializationOptions)],
    ['resolveValue(): the field of NUL', (field) => resolveValue(field, '\0', ANY_FIELD as IDeserializationOptions)],
    ['Kendo: the field of NUL', (field) => kendo({ ...LEAF, field, value: '\0' }, ANY_FIELD)],
    ['Kendo: the field of NUL for a text operator', (field) => kendo({ field, operator: 'contains', value: '\0' }, ANY_FIELD)],
    [
      'Kendo: the field of a moment in a list',
      (field) => kendo({ field, operator: 'in', value: ['2026-03-01T10:30Z'] }, { fields: '*', types: { [field]: 'date' } }),
    ],
    ['Kendo: the field of a value of another type', (field) => kendo({ ...LEAF, field, value: 'y' }, { fields: '*', types: { [field]: 'number' } })],
    ['Kendo: a value of another type', (value) => kendo({ ...LEAF, value }, TYPED)],
    [
      'Kendo: the field of a text operator for a number',
      (field) => kendo({ field, operator: 'isempty' }, { fields: '*', types: { [field]: 'number' } }),
    ],
    ['Kendo: a field that is not in the list', (field) => kendo({ ...LEAF, field })],
    ['Kendo: the field of a wrong value', (field) => kendo({ ...LEAF, field, value: {} }, ANY_FIELD)],
    ['Kendo: the field of a missing value', (field) => kendo({ field, operator: 'eq' }, ANY_FIELD)],
    ['Kendo: a refused field', (text) => kendo({ ...LEAF, field: text.replace(/.$/, '*') }, ANY_FIELD)],
    ['Kendo: the field of a wrong text', (field) => kendo({ field, operator: 'contains' }, ANY_FIELD)],
    ['Kendo: the field of a text filter with NaN', (field) => kendo({ field, operator: 'contains', value: NaN }, ANY_FIELD)],
    ['Kendo: the field of a wrong list', (field) => kendo({ field, operator: 'in' }, ANY_FIELD)],
    ['Kendo: the field of a filter that is a group too', (field) => kendo({ ...LEAF, field, logic: 'and', filters: [] })],
    ['Kendo: the field without an operator', (field) => kendo({ field })],
    ['Kendo: the field of an unknown operator', (field) => kendo({ field, operator: 'near' })],
    ['Kendo: the field of too many values', (field) => kendo({ field, operator: 'in', value: [1, 2] }, { ...ANY_FIELD, maxValues: 1 })],
    ['Kendo: the operator', (operator) => kendo({ ...LEAF, operator })],
    ['Kendo: the logic', (logic) => kendo({ logic, filters: [] })],
    ['MikroORM: the field of a pattern for SQLite', (field) => forMikroOrm('sqlite', { field, op: '$like', value: '100\\%' })],
    ['where(field).eq()', (field) => ConditionBuilder.create().where(field).eq(NaN)],
    ['where(field, op, value): the field of a range', (field) => where(field, '$between', [1])],
    ['where(field, op, value): the field of a flag', (field) => where(field, '$isnull', 'x')],
    ['where(field, op, value): the field of an unknown operator', (field) => where(field, '$bogus', 1)],
    ['where(field, op, value): the operator', (op) => where('f', op, 1)],
    ['the object form: the field of an empty object', (field) => create({ [field]: {} })],
    ['the object form: the field of an unknown key', (field) => create({ [field]: { bogus: 1 } })],
    ['the object form: an unknown key', (key) => create({ f: { [key]: 1 } })],
    ['the object form: the field of a forgotten value', (field) => create({ [field]: { $eq: undefined } })],
    ['the object form: the field of an `op` that is no text', (field) => create({ [field]: { op: 1 } })],
    ['the object form: the field of an `op` without a value', (field) => create({ [field]: { op: '$eq' } })],
    ['the object form: the field of a key beside `op`', (field) => create({ [field]: { op: '$eq', value: 1, $ne: 2 } })],
    ['the object form: a key beside `op`', (key) => create({ f: { op: '$eq', value: 1, [`$${key.slice(1)}`]: 2 } })],
    ['create(): a text in place of an object', (text) => create(text)],
  ]
  const messageOf = (run: () => unknown): string => {
    try {
      run()
    } catch (error) {
      return (error as Error).message
    }
    return 'nothing was thrown'
  }

  it.each(REPEATED)('is cut after 1000 characters: %s', (_what, run) => {
    const whole = messageOf(() => run('x'.repeat(1000)))
    expect(whole).toMatch(/(^|[^'x$7*\t])('?)[x$7*\t]{1000}\2([^'x$7*\t…]|$)/)
    expect(whole).not.toContain('characters)')
    // The length stands behind the quotes, or behind the text where it has none
    expect(messageOf(() => run('x'.repeat(1001)))).toMatch(/(^|[^'x$7*\t])('?)[x$7*\t]{1000}…\2 \(1001 characters\)/)
    expect(messageOf(() => run('x'.repeat(100_000))).length).toBeLessThan(1500)
  })

  it('says how long it was', () => {
    const long = 'x'.repeat(300_000)
    const cut = 'x'.repeat(1000)
    expect(messageOf(() => resolveField(long, ['f']))).toBe(`Field '${cut}…' (300000 characters) is not allowed`)
    expect(messageOf(() => kendo({ ...LEAF, operator: long }))).toBe(`Unsupported Kendo operator: ${cut}… (300000 characters) (field 'f')`)
    expect(messageOf(() => from({ field: long, op: '$gt', value: null }))).toBe(
      `condition (field '${cut}…' (300000 characters)): $gt requires a comparable value (string|number|Date)`
    )
  })

  it('but the place in a deep condition stays whole', () => {
    const wrong = nested(40, (condition) => ({ $and: [condition] }), { ...ITEM, value: {} })
    expect(messageOf(() => from(wrong))).toContain(`condition${'.$and[0]'.repeat(40)} (field 'f'): $eq requires`)
  })
})
