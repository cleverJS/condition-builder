import { describe, expect, it } from 'vitest'

import {
  AllowedFields,
  anyCase,
  Condition,
  ConditionBuilder,
  ConditionInputError,
  EKendoOperator,
  FieldType,
  FieldTypes,
  IDeserializationOptions,
  KendoFilter,
  KendoFilterAdapter,
  resolveField,
  resolveValue,
} from '../src'

const DATE = new Date('2026-03-01T10:30:00Z')
const TOO_LONG = '1'.repeat(400)

/** The same with the type 'text' and without a type. */
const AS_TEXT: Array<[sent: unknown, inCondition: unknown]> = [
  [15, '15'],
  [1.5, '1.5'],
  [-3, '-3'],
  [0, '0'],
  [-0, '0'],
  [1234567.891, '1234567.891'],
  [0.000001, '0.000001'],
  [0.0000005, '0.0000005'],
  [-0.00000015, '-0.00000015'],
  [0.1 + 0.2 - 0.3, '0.00000000000000005551115123125783'],
  [123456789012345680000, '123456789012345680000'],
  [1e21, '1000000000000000000000'],
  [-1.2345e21, '-1234500000000000000000'],
  [Number.MAX_VALUE, `17976931348623157${'0'.repeat(292)}`],
  [Number.MIN_VALUE, `0.${'0'.repeat(323)}5`],
  ['1e21', '1e21'],
  ['15', '15'],
  [' 15 ', ' 15 '],
  ['true', 'true'],
  ['', ''],
  ['Infinity', 'Infinity'],
  [DATE, DATE],
]

/** What a value of the client becomes in the condition. */
const TAKEN: Array<[type: FieldType | undefined, sent: unknown, inCondition: unknown]> = [
  ...AS_TEXT.map(([sent, inCondition]): [undefined, unknown, unknown] => [undefined, sent, inCondition]),
  ...AS_TEXT.map(([sent, inCondition]): [FieldType, unknown, unknown] => ['text', sent, inCondition]),
  // A flag column reads '1' and '0'. The type 'text' says that the column holds words
  [undefined, true, '1'],
  [undefined, false, '0'],
  ['text', true, 'true'],
  ['text', false, 'false'],
  ['number', 15, 15],
  ['number', 1.5, 1.5],
  ['number', 0, 0],
  ['number', Number.MAX_VALUE, Number.MAX_VALUE],
  ['number', '15', 15],
  ['number', '1.5', 1.5],
  ['number', '1.50', 1.5],
  ['number', '-1.5', -1.5],
  ['number', '-0', -0],
  ['number', '007', 7],
  ['number', '9007199254740991', 9007199254740991],
  ['number', '-9007199254740991', -9007199254740991],
  ['integer', 15, 15],
  ['integer', '15', 15],
  ['integer', '-3', -3],
  ['integer', '15.0', 15],
  ['integer', 2147483647, 2147483647],
  ['integer', '2147483647', 2147483647],
  ['integer', -2147483648, -2147483648],
  ['integer', '-2147483648', -2147483648],
  // A text also for a small number: a column has one type
  ['bigint', 15, '15'],
  ['bigint', '15', '15'],
  ['bigint', -3, '-3'],
  ['bigint', '007', '7'],
  ['bigint', -0, '0'],
  ['bigint', '-0', '0'],
  ['bigint', 3000000000, '3000000000'],
  ['bigint', Number.MAX_SAFE_INTEGER, '9007199254740991'],
  ['bigint', Number.MIN_SAFE_INTEGER, '-9007199254740991'],
  ['bigint', '9007199254740993', '9007199254740993'],
  ['bigint', '9223372036854775807', '9223372036854775807'],
  ['bigint', '-9223372036854775808', '-9223372036854775808'],
  ['boolean', true, true],
  ['boolean', false, false],
  ['boolean', 'true', true],
  ['boolean', 'false', false],
  // A day stays a text, and a moment becomes a Date
  ...['2026-03-01', '2024-02-29', '1753-01-01', '9999-12-31', DATE].map((date): [FieldType, unknown, unknown] => ['date', date, date]),
  ...[
    ['2026-03-01T10:30:00.123Z', '2026-03-01T10:30:00.123Z'],
    ['2026-03-01T10:30Z', '2026-03-01T10:30:00.000Z'],
    ['2026-03-01T00:00:00+05:30', '2026-02-28T18:30:00.000Z'],
    ['2026-03-01T10:30:00+23:59', '2026-02-28T10:31:00.000Z'],
    ['2026-03-01T23:59:59.999999999-08:00', '2026-03-02T07:59:59.999Z'],
    ['2026-02-28T24:00:00Z', '2026-03-01T00:00:00.000Z'],
    ['1753-01-01T00:00:00Z', '1753-01-01T00:00:00.000Z'],
    ['9999-12-31T23:59:59Z', '9999-12-31T23:59:59.000Z'],
  ].map(([sent, moment]): [FieldType, unknown, unknown] => ['date', sent, new Date(moment)]),
]

const REFUSED: Record<Exclude<FieldType, 'text'>, unknown[]> = {
  number: [
    ...['abc', '', ' ', ' 15 ', '15\n', '1e3', '0x10', '+5', '.5', '5.', '1,5', '1_000', '--5', '٣', 'NaN', 'Infinity', 'true'],
    ...['9007199254740992', '-9007199254740992', '9007199254740993.0', TOO_LONG],
    ...[true, false, NaN, Infinity, -Infinity, DATE, {}, [15]],
  ],
  integer: [
    ...[1.5, '1.5', 0.1, 2147483648, '2147483648', -2147483649, '-2147483649', 99999999999, 1e20, '9007199254740993', TOO_LONG],
    ...['abc', '', ' 15', '1e3', '0x10', 'true', true, false, NaN, Infinity, DATE, {}, [15]],
  ],
  bigint: [
    ...['9223372036854775808', '-9223372036854775809', '9999999999999999999', TOO_LONG],
    // JSON.parse() has rounded these numbers
    ...[9007199254740992, -9007199254740992, JSON.parse('9007199254740993'), 1e20],
    ...[1.5, '1.5', '15.0', 'abc', '', ' ', ' 15', '15\n', '+5', '1e3', '0x10', '15n', '٣', 'true', true, false, NaN, Infinity, 5n, DATE, {}, [15]],
  ],
  boolean: [1, 0, '1', '0', 'TRUE', ' true', 'yes', '', NaN, DATE, {}, [true]],
  date: [
    ...['', 'abc', '2026', '2026-3-1', '20260301', '01.03.2026', '03/01/2026', ' 2026-03-01', '2026-03-01 10:30', '+002026-03-01'],
    ...['2026-02-29', '2026-02-31', '2026-04-31', '2026-13-01', '2026-00-10', '2026-03-00', '2026-02-31T10:30:00Z'],
    ...[
      '2026-03-01T',
      '2026-03-01Z',
      '2026-03-01T10',
      '2026-03-01T1:2',
      '2026-03-01T10:30:00.',
      '2026-03-01T10:30:00.0123456789',
      '2026-03-01t10:30z',
    ],
    // Nobody knows which moment a time without a zone means
    ...['2026-03-01T10:30', '2026-03-01T10:30:00', '2026-03-01T10:30:00.123'],
    ...['2026-03-01T24:01Z', '2026-03-01T25:00Z', '2026-03-01T10:60Z', '2026-03-01T10:30:60Z', '2026-03-01T10:30+24:00', '2026-03-01T10:30+0530'],
    ...['0000-01-01', '1752-12-31', '1752-12-31T23:59:59Z', '1753-01-01T00:00:00+05:30', '9999-12-31T23:59:59-10:00'],
    ...[new Date('1752-12-31T23:59:59Z'), new Date('+010000-01-01T00:00:00Z')],
    ...[5, 0, 1772361000000, true, NaN, new Date(NaN), {}, ['2026-03-01']],
  ],
}
const WANTED = {
  number: "a finite number, also as text such as '15' or '-1.5', up to 9007199254740991",
  integer: "a whole number from -2147483648 to 2147483647, also as text such as '15'",
  bigint: 'a whole number from -9223372036854775808 to 9223372036854775807, and as text where it is beyond 9007199254740991',
  boolean: 'true or false, also as text',
  date: "a day such as '2026-03-01', or a moment with its time zone such as '2026-03-01T10:30:00Z', from 1753 to 9999",
}
const EACH_TYPE = [undefined, 'text', 'number', 'integer', 'bigint', 'boolean', 'date'] as const

const EQUALITIES = { eq: '$eq', neq: '$ne' } as const
const COMPARISONS = { gt: '$gt', gte: '$gte', lt: '$lt', lte: '$lte' } as const

const adapter = new KendoFilterAdapter()
/** The client says `Sent`, and the condition `column`. */
const optionsFor = (type?: FieldType): IDeserializationOptions => ({ fields: [{ Sent: 'column' }], types: type && { column: type } })
const read = (operator: string, value: unknown, options: IDeserializationOptions): Condition =>
  adapter.deserialize({ field: 'Sent', operator, value } as KendoFilter, options).build()

const shown = (value: unknown): string =>
  typeof value === 'string' && value.length > 50 ? `a text of ${value.length}` : `${typeof value} ${String(value)}`
const isScalar = (value: unknown): boolean => typeof value === 'string' || typeof value === 'number'

describe('the value of a client becomes the type that the server names', () => {
  it.each(TAKEN.map(([type, sent, inCondition]) => [type ?? 'no type', shown(sent), type, sent, inCondition] as const))(
    '%s takes %s',
    (_type, _sent, type, sent, inCondition) => {
      const options = optionsFor(type)
      expect(resolveValue('Sent', sent, options)).toEqual(inCondition)
      expect(resolveValue('Sent', [sent, sent], options)).toEqual([inCondition, inCondition])
      for (const [operator, op] of Object.entries(EQUALITIES)) {
        expect(read(operator, sent, options), operator).toEqual({ field: 'column', op, value: inCondition })
      }
      for (const [operator, op] of Object.entries(COMPARISONS)) {
        if (typeof sent === 'boolean' || typeof inCondition === 'boolean') {
          expect(() => read(operator, sent, options), operator).toThrow(/^condition \(field 'Sent'\): \$\w+ requires a comparable value/)
        } else {
          expect(read(operator, sent, options), operator).toEqual({ field: 'column', op, value: inCondition })
        }
      }
      if (isScalar(sent) && isScalar(inCondition)) {
        expect(read('in', [sent, sent], options)).toEqual({ field: 'column', op: '$in', value: [inCondition, inCondition] })
      } else if (isScalar(sent) && inCondition instanceof Date) {
        expect(() => read('in', ['2026-03-01', sent], options)).toThrow(
          new ConditionInputError(
            "Kendo 'in' filter for field 'Sent' takes days such as '2026-03-01' and no moments: a condition holds no Date in a list"
          )
        )
      } else {
        expect(() => read('in', [sent], options)).toThrow(/^(condition \(field 'Sent'\): \$in|Kendo 'in' filter for field 'Sent') requires an array/)
      }
    }
  )

  it('a number is written out with the digits of String(), and is the same number again', () => {
    const digitsOf = (text: string): string => text.replace(/e.*|[-.]/g, '').replace(/^0+|0+$/g, '')
    for (let exponent = -323; exponent <= 308; exponent++) {
      for (const sent of [Number(`1.7976931348623157e${exponent}`), Number(`-3.5e${exponent - 1}`)]) {
        const text = resolveValue('Sent', sent, optionsFor()) as string
        expect(text).toMatch(/^-?\d+(\.\d+)?$/)
        expect(Number(text)).toBe(sent === 0 ? 0 : sent)
        expect(digitsOf(text)).toBe(digitsOf(String(sent)))
      }
    }
  })

  it('a text operator writes a number out too', () => {
    expect(read('contains', 0.0000005, optionsFor())).toEqual({ field: 'column', op: '$ilike', value: '%0.0000005%' })
    expect(read('startswith', 1e21, optionsFor('text'))).toEqual({ field: 'column', op: '$ilike', value: '1000000000000000000000%' })
  })

  const refused = Object.entries(REFUSED).flatMap(([type, values]) =>
    values.map((value) => [type as keyof typeof REFUSED, shown(value), value] as const)
  )

  it.each(refused)('%s refuses %s', (type, _shown, value) => {
    const options = optionsFor(type)
    const refusal = (place: string): unknown =>
      expect.objectContaining({ name: 'ConditionInputError', message: expect.stringContaining(`${place} requires ${WANTED[type]}, got `) })
    for (const operator of Object.keys({ ...EQUALITIES, ...COMPARISONS })) {
      // A boolean never gets as far as the type with these
      const ofOperator = typeof value === 'boolean' && operator in COMPARISONS
      expect(() => read(operator, value, options), operator).toThrow(
        ofOperator ? /requires a comparable value/ : (refusal(`Kendo '${operator}' filter for field 'Sent'`) as Error)
      )
    }
    if (isScalar(value)) {
      expect(() => read('in', [value], options)).toThrow(refusal("Kendo 'in' filter for field 'Sent'") as Error)
    }
    if (!Array.isArray(value)) {
      expect(() => resolveValue('Sent', value, options)).toThrow(refusal("Field 'Sent'") as Error)
      expect(() => resolveValue('Sent', [value], options)).toThrow(refusal("Field 'Sent'") as Error)
    }
  })

  it('one wrong value in a list is enough', () => {
    expect(() => read('in', [1, '2', 'x'], optionsFor('number'))).toThrow(
      new ConditionInputError(`Kendo 'in' filter for field 'Sent' requires ${WANTED.number}, got 'x' (string)`)
    )
  })

  it.each([undefined, 'text'] as const)('without a type (%s) a value that no condition takes is refused, and not made into text', (type) => {
    for (const value of [NaN, Infinity, -Infinity, {}, { $ne: null }, [], [1], new Date(NaN), undefined, 5n, Symbol('s'), () => 1]) {
      for (const operator of Object.keys({ ...EQUALITIES, ...COMPARISONS })) {
        expect(() => read(operator, value, optionsFor(type)), `${operator} ${String(value)}`).toThrow(ConditionInputError)
      }
    }
    for (const value of [[NaN], [1, Infinity], [true], [null], [{}], [[1]], [1, , 2], 'a', 5, undefined, null]) {
      expect(() => read('in', value, optionsFor(type)), JSON.stringify(value)).toThrow(ConditionInputError)
    }
  })

  it.each([undefined, 'text'] as const)('a text with the character NUL is refused with every operator. The type of the field: %s', (type) => {
    const refusal = (place: string): Error => new ConditionInputError(`${place} takes no text with the character NUL`)
    const options = optionsFor(type)
    const withoutText = ['in', 'isnull', 'isnotnull', 'isempty', 'isnotempty', 'isnullorempty', 'isnotnullorempty']
    const withText = Object.values(EKendoOperator).filter((operator) => !withoutText.includes(operator))
    expect(withText).toHaveLength(12)
    for (const sent of ['\0', 'a\0b', 'a\0']) {
      for (const operator of withText) {
        expect(() => read(operator, sent, options), operator).toThrow(refusal(`Kendo '${operator}' filter for field 'Sent'`))
      }
      expect(() => read('in', ['a', sent], options)).toThrow(refusal("Kendo 'in' filter for field 'Sent'"))
      expect(() => resolveValue('Sent', sent, options)).toThrow(refusal("Field 'Sent'"))
      expect(() => resolveValue('Sent', ['a', sent], options)).toThrow(refusal("Field 'Sent'"))
    }
    expect(read('eq', 'a\\0b', options)).toEqual({ field: 'column', op: '$eq', value: 'a\\0b' })
  })

  it('NUL in a condition of the server stays', () => {
    const condition: Condition = { field: 'column', op: '$eq', value: 'a\0b' }
    expect(ConditionBuilder.from(condition).build()).toEqual(condition)
    expect(new ConditionBuilder().where('column').eq('a\0b').build()).toEqual(condition)
  })

  it('an empty list stays a list', () => {
    for (const type of EACH_TYPE) {
      expect(read('in', [], optionsFor(type))).toEqual({ field: 'column', op: '$in', value: [] })
      expect(resolveValue('Sent', [], optionsFor(type))).toEqual([])
    }
  })
})

describe.each(EACH_TYPE)('the operators for the type %s', (type) => {
  const options = optionsFor(type)

  it('null means IS NULL and IS NOT NULL, and nothing else', () => {
    expect(read('eq', null, options)).toEqual({ field: 'column', op: '$isnull' })
    expect(read('neq', null, options)).toEqual({ field: 'column', op: '$notnull' })
    expect(read('isnull', undefined, options)).toEqual({ field: 'column', op: '$isnull' })
    expect(read('isnotnull', undefined, options)).toEqual({ field: 'column', op: '$notnull' })
    for (const operator of [...Object.keys(COMPARISONS), 'in']) {
      expect(() => read(operator, null, options), operator).toThrow(ConditionInputError)
    }
    expect(resolveValue('Sent', null, options)).toBeNull()
  })

  it('a missing value is refused', () => {
    for (const operator of [...Object.keys({ ...EQUALITIES, ...COMPARISONS }), 'in']) {
      expect(() => read(operator, undefined, options), operator).toThrow(ConditionInputError)
    }
  })

  it('an operator for text is refused where the field holds something else', () => {
    const others = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'isnull', 'isnotnull']
    const forText = Object.values(EKendoOperator).filter((operator) => !others.includes(operator))
    expect(forText).toHaveLength(10)
    for (const operator of forText) {
      const run = (): Condition => read(operator, '5', options)
      if (type === undefined || type === 'text') expect(run, operator).not.toThrow()
      else {
        expect(run, operator).toThrow(
          new ConditionInputError(`Kendo '${operator}' filter for field 'Sent' is for text, and the field has the type '${type}'`)
        )
      }
    }
  })
})

describe('the option `types`', () => {
  const leaf = (field: string, value: unknown = 5): KendoFilter => ({ field, operator: 'eq', value })
  const valueOf = (field: string, options: IDeserializationOptions): unknown =>
    (adapter.deserialize(leaf(field), options).build() as { value?: unknown }).value

  it('gives only its own fields a type', () => {
    const options: IDeserializationOptions = {
      fields: ['title', 'price', { EntryId: 'id', constructor: 'ctor' }, 'toString'],
      types: { id: 'number' },
    }
    expect(['title', 'price', 'EntryId', 'constructor', 'toString'].map((name) => valueOf(name, options))).toEqual(['5', '5', 5, '5', '5'])
    const filter: KendoFilter = { field: 'toString', operator: 'contains', value: 5 }
    expect(adapter.deserialize(filter, options).build()).toEqual({ field: 'toString', op: '$ilike', value: '%5%' })
  })

  it('describes the field, so both names of one field have its type', () => {
    const options: IDeserializationOptions = { fields: ['id', { EntryId: 'id' }], types: { id: 'number' } }
    expect([valueOf('id', options), valueOf('EntryId', options)]).toEqual([5, 5])
  })

  it.each<[string, IDeserializationOptions]>([
    ["'*'", { fields: '*', types: { anything: 'number' } }],
    ["'*' in a list", { fields: ['*', { EntryId: 'id' }], types: { id: 'number', anything: 'number' } }],
    ['a Set', { fields: new Set(['anything']), types: { anything: 'number' } }],
    ['a map', { fields: { anything: 'column' }, types: { column: 'number' } }],
    ['a name of the prototype', { fields: ['anything', 'toString'], types: { anything: 'number', toString: 'date' } as never }],
    ['a list in any letter case', { fields: anyCase(['Anything']), types: { Anything: 'number' } }],
    ['a renamed field in any letter case', { fields: anyCase(['*', { ANYTHING: 'column' }]), types: { column: 'number' } }],
  ])('goes with the form of fields: %s', (_form, options) => {
    expect(valueOf('anything', options)).toBe(5)
    expect(resolveValue('anything', '5', options)).toBe(5)
  })

  it('an empty map and undefined are no types', () => {
    expect(valueOf('id', { fields: ['id'], types: {} })).toBe('5')
    expect(valueOf('id', { fields: ['id'], types: undefined })).toBe('5')
  })

  it('a name that the client may not send is refused as before, also when a field behind a map has that name', () => {
    const options: IDeserializationOptions = { fields: [{ EntryId: 'id' }], types: { id: 'number' } }
    for (const run of [() => adapter.deserialize(leaf('id', 'x'), options), () => resolveValue('id', 'x', options)]) {
      expect(run).toThrow(new ConditionInputError("Field 'id' is not allowed"))
    }
  })

  it('no error shows the name behind a map', () => {
    const options: IDeserializationOptions = { fields: [{ EntryId: 'internal_id' }], types: { internal_id: 'number' } }
    for (const operator of ['eq', 'gt', 'contains', 'isempty']) {
      expect(() => adapter.deserialize({ field: 'EntryId', operator, value: 'x' } as KendoFilter, options)).toThrow(/^(?!.*internal_id).*'EntryId'/)
    }
    expect(() => resolveValue('EntryId', 'x', options)).toThrow(/^(?!.*internal_id).*'EntryId'/)
    expect(() => resolveValue('EntryId', {}, { fields: options.fields })).toThrow(/^(?!.*internal_id).*'EntryId'/)
  })

  const NO_MAP = "'types' must be a map { name: type }, got"
  const ONE_OF = 'It must be one of text, number, integer, bigint, boolean, date'
  const MISTAKES: Array<[name: string, types: unknown, message: string]> = [
    ['null', null, `${NO_MAP} null`],
    ['a list', ['number'], `${NO_MAP} an array`],
    ['a word', 'number', `${NO_MAP} 'number' (string)`],
    ['a Map', new Map([['id', 'number']]), `${NO_MAP} an object`],
    ['a word that is no type', { id: 'int' }, `'types' gives 'id' the type 'int' (string). ${ONE_OF}`],
    ['a type in capitals', { id: 'Number' }, `'types' gives 'id' the type 'Number' (string). ${ONE_OF}`],
    ['a word of the prototype', { id: 'constructor' }, `'types' gives 'id' the type 'constructor' (string). ${ONE_OF}`],
    ['a constructor', { id: Number }, `'types' gives 'id' the type a function. ${ONE_OF}`],
    ['a forgotten type', { id: undefined }, `'types' gives 'id' the type 'undefined' (undefined). ${ONE_OF}`],
    ['a name that is not in fields', { id: 'number', titel: 'text' }, "'types' names 'titel', which 'fields' does not hold"],
    ['a name of the prototype', { toString: 'number' }, "'types' names 'toString', which 'fields' does not hold"],
    ['the name of the client', { EntryId: 'number' }, "'types' names 'EntryId', which the condition calls 'id'. Write the type for 'id'"],
  ]

  it.each(MISTAKES)('a mistake throws on every call, whatever the client sent: %s', (_name, types, message) => {
    const options = { fields: ['title', { EntryId: 'id' }], types } as IDeserializationOptions
    for (const filter of [{ logic: 'and', filters: [] } as KendoFilter, leaf('title'), leaf('EntryId'), leaf('other')]) {
      expect(() => adapter.deserialize(filter, options)).toThrow(new Error(message))
    }
    expect(() => resolveValue('title', 5, options)).toThrow(new Error(message))
  })

  it.each<[string, AllowedFields]>([
    ['alone', [{ EntryId: 'id' }]],
    ["beside '*'", ['*', { EntryId: 'id' }]],
    ["beside '*' and the name of the condition", ['*', 'id', { EntryId: 'id' }]],
  ])("the client's name of a renamed field is a mistake: %s", (_name, fields) => {
    const run = (): unknown => adapter.deserialize(leaf('EntryId'), { fields, types: { EntryId: 'number' } })
    expect(run).toThrow(new Error("'types' names 'EntryId', which the condition calls 'id'. Write the type for 'id'"))
  })

  it.each<[string, AllowedFields]>([
    ['alone', anyCase([{ EntryId: 'id' }])],
    ["beside '*'", anyCase(['*', { EntryId: 'id' }])],
  ])("in a list in any letter case, the client's name is a mistake in every letter case: %s", (_name, fields) => {
    for (const key of ['ENTRYID', 'entryid', 'EntryId']) {
      const run = (): unknown => adapter.deserialize(leaf('EntryId'), { fields, types: { [key]: 'number' } })
      expect(run).toThrow(new Error(`'types' names '${key}', which the condition calls 'id'. Write the type for 'id'`))
    }
  })

  it('in a list in any letter case, the key is still the exact name in the condition', () => {
    const fields = anyCase(['firstName', '*'])
    expect(valueOf('FIRSTNAME', { fields, types: { firstName: 'number' } })).toBe(5)
    const run = (): unknown => valueOf('FIRSTNAME', { fields, types: { FirstName: 'number' } })
    expect(run).toThrow(new Error("'types' names 'FirstName', which the condition calls 'firstName'. Write the type for 'firstName'"))
    // A name that the list does not hold keeps the letter case of the client, and so does its type
    expect([valueOf('Other', { fields, types: { Other: 'number' } }), valueOf('OTHER', { fields, types: { Other: 'number' } })]).toEqual([5, '5'])
  })

  it('a name that is both, for two fields, belongs to the condition', () => {
    const options: IDeserializationOptions = { fields: ['*', { a: 'b', b: 'c' }], types: { b: 'number' } }
    expect([valueOf('a', options), valueOf('b', options), valueOf('other', options)]).toEqual([5, '5', '5'])
  })

  it('a word that is no type does not compile', () => {
    // @ts-expect-error -- 'int' is no FieldType
    const types: FieldTypes = { id: 'int' }
    expect(() => valueOf('id', { fields: ['id'], types })).toThrow(ONE_OF)
  })
})

describe('resolveValue() in a deserializer of a service, as docs/custom-adapters.md shows one', () => {
  type Triples = Array<[field: string, operator: string, value: unknown]>
  const deserialize = (input: Triples, options: IDeserializationOptions): Condition => {
    const items = input.map(([field, operator, value]) => ({
      field: resolveField(field, options.fields),
      op: operator,
      value: resolveValue(field, value, options),
    }))
    return ConditionBuilder.from({ $and: items } as Condition).build()
  }
  const FIELDS = ['title', 'price', { Status: 'status' }]

  it('a number and a boolean become text, also in a list and in a range', () => {
    const filter: Triples = [
      ['Status', 'eq', 'active'],
      ['title', 'eq', 5],
      ['title', 'ne', true],
      ['title', 'in', [5, '6']],
      ['price', 'between', [1.5, 10]],
      ['price', 'eq', null],
    ]
    expect(deserialize(filter, { fields: FIELDS })).toEqual({
      $and: [
        { field: 'status', op: '$eq', value: 'active' },
        { field: 'title', op: '$eq', value: '5' },
        { field: 'title', op: '$ne', value: '1' },
        { field: 'title', op: '$in', value: ['5', '6'] },
        { field: 'price', op: '$between', value: ['1.5', '10'] },
        { field: 'price', op: '$eq', value: null },
      ],
    })
  })

  it('a type of the service holds here too', () => {
    const options: IDeserializationOptions = { fields: FIELDS, types: { price: 'number' } }
    expect(deserialize([['price', 'in', ['1.5', 10]]], options)).toEqual({ field: 'price', op: '$in', value: [1.5, 10] })
    expect(() => deserialize([['price', 'eq', 'cheap']], options)).toThrow(
      new ConditionInputError(`Field 'price' requires ${WANTED.number}, got 'cheap' (string)`)
    )
  })

  // The object form of the builder reads an object as operators, and `const { from, to } = …` takes a number out of it
  const NO_VALUES: Array<[value: unknown, got: string]> = [
    [{}, 'an object'],
    [{ $eq: 5 }, 'an object'],
    [{ from: 5, to: 10 }, 'an object'],
    [() => 1, 'a function'],
    [5n, "'5' (bigint)"],
    [Symbol('s'), "'Symbol(s)' (symbol)"],
    [NaN, "'NaN' (number)"],
    [Infinity, "'Infinity' (number)"],
    [-Infinity, "'-Infinity' (number)"],
    [new Date(NaN), 'an object'],
  ]
  const IN_A_LIST: typeof NO_VALUES = [...NO_VALUES, [[5], 'an array'], [[], 'an array']]

  it.each([undefined, 'text'] as const)('what is no value throws, also without from(). The type of the field: %s', (type) => {
    const options: IDeserializationOptions = { fields: ['title'], types: type && { title: type } }
    const refusal = (got: string): Error =>
      new ConditionInputError(`Field 'title' requires a text, a finite number, a boolean or a list of them, got ${got}`)
    for (const [value, got] of NO_VALUES) {
      expect(() => resolveValue('title', value, options), got).toThrow(refusal(got))
    }
    for (const [value, got] of IN_A_LIST) {
      expect(() => resolveValue('title', ['5', value], options), `in a list: ${got}`).toThrow(refusal(got))
    }
  })

  it('null and undefined come back, and from() decides', () => {
    for (const type of EACH_TYPE) {
      const options: IDeserializationOptions = { fields: ['title'], types: type && { title: type } }
      expect(resolveValue('title', undefined, options)).toBeUndefined()
      expect(resolveValue('title', [null, undefined], options)).toEqual([null, undefined])
      expect(() => deserialize([['title', 'eq', undefined]], options)).toThrow(ConditionInputError)
      expect(() => deserialize([['title', 'in', [null]]], options)).toThrow(ConditionInputError)
    }
  })
})
