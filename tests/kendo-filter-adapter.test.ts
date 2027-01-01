import { describe, expect, it, vi } from 'vitest'

import { anyCase, Condition, ConditionBuilder, ConditionInputError, IDeserializationLimits, resolveField } from '../src'
import {
  AdapterType,
  AllowedFields,
  ConditionAdapterRegistry,
  EKendoOperator,
  IConditionDeserializer,
  IDeserializationOptions,
  KendoFilter,
  KendoFilterAdapter,
  KendoOperator,
} from '../src/adapters'

const ANY: IDeserializationOptions = { fields: '*' }
const ANY_TYPED: IDeserializationOptions = {
  fields: '*',
  types: { age: 'number', price: 'number', isActive: 'boolean', premium: 'boolean', onSale: 'boolean', inStock: 'boolean' },
}

describe('KendoFilterAdapter', () => {
  const adapter = new KendoFilterAdapter()
  const TEXT_OPERATORS = ['contains', 'doesnotcontain', 'startswith', 'endswith', 'doesnotstartwith', 'doesnotendwith'] as const

  describe('docs/client-filters.md: the condition that each Kendo operator gives', () => {
    const field = 'f'
    const text = '50%_[a]\\'
    const escaped = '50\\%\\_\\[a]\\\\'
    const DOCUMENTED: Array<[KendoOperator, unknown, Condition]> = [
      ['eq', 'x', { field, op: '$eq', value: 'x' }],
      ['eq', null, { field, op: '$isnull' }],
      ['neq', 'x', { field, op: '$ne', value: 'x' }],
      ['neq', null, { field, op: '$notnull' }],
      ['eq', 1.5, { field, op: '$eq', value: '1.5' }],
      ['eq', true, { field, op: '$eq', value: '1' }],
      ['neq', false, { field, op: '$ne', value: '0' }],
      ['gt', 1, { field, op: '$gt', value: '1' }],
      ['gte', 1, { field, op: '$gte', value: '1' }],
      ['lt', 1, { field, op: '$lt', value: '1' }],
      ['lte', 1, { field, op: '$lte', value: '1' }],
      ['in', ['x', 1], { field, op: '$in', value: ['x', '1'] }],
      ['contains', text, { field, op: '$ilike', value: `%${escaped}%` }],
      ['doesnotcontain', text, { field, op: '$notilike', value: `%${escaped}%` }],
      ['startswith', text, { field, op: '$ilike', value: `${escaped}%` }],
      ['endswith', text, { field, op: '$ilike', value: `%${escaped}` }],
      ['doesnotstartwith', text, { field, op: '$notilike', value: `${escaped}%` }],
      ['doesnotendwith', text, { field, op: '$notilike', value: `%${escaped}` }],
      ['isnull', undefined, { field, op: '$isnull' }],
      ['isnotnull', undefined, { field, op: '$notnull' }],
      ['isempty', undefined, { field, op: '$eq', value: '' }],
      ['isnotempty', undefined, { field, op: '$ne', value: '' }],
      [
        'isnullorempty',
        undefined,
        {
          $or: [
            { field, op: '$isnull' },
            { field, op: '$eq', value: '' },
          ],
        },
      ],
      [
        'isnotnullorempty',
        undefined,
        {
          $and: [
            { field, op: '$notnull' },
            { field, op: '$ne', value: '' },
          ],
        },
      ],
    ]

    it.each(DOCUMENTED)('%s %j, in any letter case', (operator, value, condition) => {
      for (const written of [operator, operator.toUpperCase()]) {
        expect(adapter.deserialize({ field, operator: written as KendoOperator, value }, ANY).build(), written).toEqual(condition)
      }
    })

    it.each(DOCUMENTED.filter(([, value]) => value === undefined))(
      '%s ignores the null or the empty text that a grid sends',
      (operator, _, condition) => {
        for (const value of [null, '']) {
          expect(adapter.deserialize({ field, operator, value }, ANY).build(), JSON.stringify(value)).toEqual(condition)
        }
      }
    )

    it('has every operator', () => {
      expect(new Set(DOCUMENTED.map(([operator]) => operator))).toEqual(new Set(Object.values(EKendoOperator)))
    })
  })

  describe('Composite filters', () => {
    it('converts AND composite filter', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'name', operator: 'eq' as const, value: 'John' },
          { field: 'age', operator: 'gt' as const, value: 25 },
        ],
      }

      const result = adapter.deserialize(kendoFilter, ANY_TYPED).build()

      expect(result).toEqual({
        $and: [
          { field: 'name', op: '$eq', value: 'John' },
          { field: 'age', op: '$gt', value: 25 },
        ],
      })
    })

    it('converts OR composite filter', () => {
      const kendoFilter = {
        logic: 'or' as const,
        filters: [
          { field: 'status', operator: 'eq' as const, value: 'active' },
          { field: 'status', operator: 'eq' as const, value: 'pending' },
        ],
      }

      const result = adapter.deserialize(kendoFilter, ANY).build()

      expect(result).toEqual({
        $or: [
          { field: 'status', op: '$eq', value: 'active' },
          { field: 'status', op: '$eq', value: 'pending' },
        ],
      })
    })

    it('converts nested composite filters', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'category', operator: 'eq' as const, value: 'electronics' },
          {
            logic: 'or' as const,
            filters: [
              { field: 'price', operator: 'lt' as const, value: 100 },
              { field: 'onSale', operator: 'eq' as const, value: true },
            ],
          },
        ],
      }

      const result = adapter.deserialize(kendoFilter, ANY_TYPED).build()

      expect(result).toEqual({
        $and: [
          { field: 'category', op: '$eq', value: 'electronics' },
          {
            $or: [
              { field: 'price', op: '$lt', value: 100 },
              { field: 'onSale', op: '$eq', value: true },
            ],
          },
        ],
      })
    })

    it('converts deeply nested composite filters', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'isActive', operator: 'eq' as const, value: true },
          {
            logic: 'or' as const,
            filters: [
              {
                logic: 'and' as const,
                filters: [
                  { field: 'name', operator: 'startswith' as const, value: 'A' },
                  { field: 'age', operator: 'gte' as const, value: 18 },
                ],
              },
              { field: 'premium', operator: 'eq' as const, value: true },
            ],
          },
        ],
      }

      const result = adapter.deserialize(kendoFilter, ANY_TYPED).build()

      expect(result).toEqual({
        $and: [
          { field: 'isActive', op: '$eq', value: true },
          {
            $or: [
              {
                $and: [
                  { field: 'name', op: '$ilike', value: 'A%' },
                  { field: 'age', op: '$gte', value: 18 },
                ],
              },
              { field: 'premium', op: '$eq', value: true },
            ],
          },
        ],
      })
    })

    it('handles empty filter arrays', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [],
      }

      const result = adapter.deserialize(kendoFilter, ANY).build()

      expect(result).toEqual({
        $and: [],
      })
    })
  })

  describe('Complex real-world scenarios', () => {
    it('converts a complex e-commerce filter', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'category', operator: 'eq' as const, value: 'laptops' },
          { field: 'inStock', operator: 'eq' as const, value: true },
          {
            logic: 'or' as const,
            filters: [
              { field: 'brand', operator: 'eq' as const, value: 'Dell' },
              { field: 'brand', operator: 'eq' as const, value: 'HP' },
              { field: 'brand', operator: 'eq' as const, value: 'Lenovo' },
            ],
          },
          {
            logic: 'and' as const,
            filters: [
              { field: 'price', operator: 'gte' as const, value: 500 },
              { field: 'price', operator: 'lte' as const, value: 2000 },
            ],
          },
        ],
      }

      const result = adapter.deserialize(kendoFilter, ANY_TYPED).build()

      expect(result).toEqual({
        $and: [
          { field: 'category', op: '$eq', value: 'laptops' },
          { field: 'inStock', op: '$eq', value: true },
          {
            $or: [
              { field: 'brand', op: '$eq', value: 'Dell' },
              { field: 'brand', op: '$eq', value: 'HP' },
              { field: 'brand', op: '$eq', value: 'Lenovo' },
            ],
          },
          {
            $and: [
              { field: 'price', op: '$gte', value: 500 },
              { field: 'price', op: '$lte', value: 2000 },
            ],
          },
        ],
      })
    })

    it('converts a search filter with text operations', () => {
      const kendoFilter = {
        logic: 'or' as const,
        filters: [
          { field: 'title', operator: 'contains' as const, value: 'javascript' },
          { field: 'description', operator: 'contains' as const, value: 'javascript' },
          { field: 'tags', operator: 'contains' as const, value: 'javascript' },
        ],
      }

      const result = adapter.deserialize(kendoFilter, ANY).build()

      expect(result).toEqual({
        $or: [
          { field: 'title', op: '$ilike', value: '%javascript%' },
          { field: 'description', op: '$ilike', value: '%javascript%' },
          { field: 'tags', op: '$ilike', value: '%javascript%' },
        ],
      })
    })
  })

  describe('Error handling', () => {
    it('throws error for unsupported operator', () => {
      const kendoFilter = {
        field: 'test',
        operator: 'unsupported' as any,
        value: 'value',
      }

      expect(() => adapter.deserialize(kendoFilter, ANY)).toThrow("Unsupported Kendo operator: unsupported (field 'test')")
    })

    for (const operator of TEXT_OPERATORS) {
      const message = `Kendo '${operator}' filter for field 'name' requires a value`

      it(`throws when ${operator} has no value`, () => {
        expect(() => adapter.deserialize({ field: 'name', operator } as KendoFilter, ANY)).toThrow(message)
        expect(() => adapter.deserialize({ field: 'name', operator, value: undefined }, ANY)).toThrow(message)
      })

      it(`throws when ${operator} has a null value`, () => {
        expect(() => adapter.deserialize({ field: 'name', operator, value: null }, ANY)).toThrow(message)
      })

      it(`throws when ${operator} has no value inside a composite filter`, () => {
        const filter: KendoFilter = {
          logic: 'and',
          filters: [
            { field: 'id', operator: 'eq', value: 1 },
            { field: 'name', operator, value: null },
          ],
        }
        expect(() => adapter.deserialize(filter, ANY)).toThrow(message)
      })

      for (const value of [{}, { a: 1 }, { toString: 1 }, [], ['abc'], [null], new Date(0)]) {
        it(`throws when ${operator} gets ${JSON.stringify(value)}`, () => {
          expect(() => adapter.deserialize({ field: 'name', operator, value }, ANY)).toThrow(message)
        })
      }

      it.each([NaN, JSON.parse('1e999') as number, -Infinity])(`throws when ${operator} gets the number %s`, (value) => {
        expect(() => adapter.deserialize({ field: 'name', operator, value }, ANY)).toThrow(
          new ConditionInputError(`Kendo '${operator}' filter for field 'name' requires a finite number, got ${value}`)
        )
      })
    }

    it('keeps text filters with an empty string, zero, false and the word Infinity', () => {
      const pattern = (value: unknown) => adapter.deserialize({ field: 'name', operator: 'contains', value }, ANY).build()

      expect(pattern('')).toEqual({ field: 'name', op: '$ilike', value: '%%' })
      expect(pattern(0)).toEqual({ field: 'name', op: '$ilike', value: '%0%' })
      expect(pattern(false)).toEqual({ field: 'name', op: '$ilike', value: '%false%' })
      expect(pattern('Infinity')).toEqual({ field: 'name', op: '$ilike', value: '%Infinity%' })
    })
  })

  describe('fields: the names that a client may send', () => {
    const PROTOTYPE = ['constructor', 'toString', 'hasOwnProperty']
    const unchanged = (names: string[]): Array<[string, string]> => names.map((name) => [name, name])

    interface IForm {
      form: string
      fields: AllowedFields
      accepted: Array<[sent: string, inCondition: string]>
      refused: string[]
    }
    const FORMS: IForm[] = [
      { form: 'a list', fields: ['name', 'status'], accepted: unchanged(['name', 'status']), refused: ['id', 'Name', 'name ', ...PROTOTYPE] },
      {
        form: 'a list with a rename',
        fields: ['name', 'status', { EntryId: 'id' }],
        accepted: [...unchanged(['name', 'status']), ['EntryId', 'id']],
        refused: ['id', 'entryid', ...PROTOTYPE],
      },
      {
        form: 'a list with both names of one field',
        fields: ['id', { EntryId: 'id' }],
        accepted: [
          ['id', 'id'],
          ['EntryId', 'id'],
        ],
        refused: ['name'],
      },
      {
        form: 'a map',
        fields: { EntryId: 'id', Name: 'name' },
        accepted: [
          ['EntryId', 'id'],
          ['Name', 'name'],
        ],
        refused: ['id', 'name', ...PROTOTYPE],
      },
      {
        form: 'a map with a name of the prototype',
        fields: { constructor: 'ctor', EntryId: 'id' },
        accepted: [
          ['constructor', 'ctor'],
          ['EntryId', 'id'],
        ],
        refused: ['ctor', 'toString'],
      },
      { form: 'a Set', fields: new Set(['name', 'status']), accepted: unchanged(['name', 'status']), refused: ['id', 'size', ...PROTOTYPE] },
      { form: 'an empty list', fields: [], accepted: [], refused: ['name', '0', 'length', ...PROTOTYPE] },
      { form: 'an empty map', fields: {}, accepted: [], refused: ['name', ...PROTOTYPE] },
      {
        form: 'one name twice with one target',
        fields: ['name', 'name', { name: 'name', EntryId: 'id' }, { EntryId: 'id' }],
        accepted: [
          ['name', 'name'],
          ['EntryId', 'id'],
        ],
        refused: ['id'],
      },
      { form: "'*'", fields: '*', accepted: unchanged(['name', 'password_hash', ...PROTOTYPE]), refused: [] },
      {
        form: "'*' with a rename",
        fields: ['*', { EntryId: 'id' }],
        accepted: [['EntryId', 'id'], ...unchanged(['id', 'password_hash', ...PROTOTYPE])],
        refused: [],
      },
      { form: "'*' in a Set", fields: new Set(['name', '*']), accepted: unchanged(['name', 'password_hash']), refused: [] },
      {
        form: 'a list in any letter case',
        fields: anyCase(['firstName', 'status', { EntryId: 'id' }]),
        accepted: [
          ['firstName', 'firstName'],
          ['FIRSTNAME', 'firstName'],
          ['firstname', 'firstName'],
          ['Status', 'status'],
          ['EntryId', 'id'],
          ['ENTRYID', 'id'],
        ],
        refused: ['id', 'ID', 'first_name', 'firstName ', ...PROTOTYPE],
      },
      {
        form: 'a map in any letter case, with a name of the prototype',
        fields: anyCase({ Constructor: 'ctor', EntryId: 'id' }),
        accepted: [
          ['constructor', 'ctor'],
          ['CONSTRUCTOR', 'ctor'],
          ['entryId', 'id'],
        ],
        refused: ['ctor', 'CTOR', 'id', 'toString'],
      },
      {
        form: 'a Set in any letter case',
        fields: anyCase(new Set(['Name'])),
        accepted: [
          ['name', 'Name'],
          ['NAME', 'Name'],
        ],
        refused: ['id', 'size'],
      },
      {
        form: 'two spellings of one name with one target, in any letter case',
        fields: anyCase(['id', { ID: 'id', Id: 'id' }]),
        accepted: [
          ['iD', 'id'],
          ['ID', 'id'],
        ],
        refused: ['name'],
      },
      {
        form: "'*' in a list in any letter case",
        fields: anyCase(['*', 'firstName', { EntryId: 'id' }]),
        accepted: [['FIRSTNAME', 'firstName'], ['entryID', 'id'], ...unchanged(['ID', 'Password_Hash', ...PROTOTYPE])],
        refused: [],
      },
    ]

    const leaf = (field: string): KendoFilter => ({ field, operator: 'eq', value: 1 })
    const and = (...filters: KendoFilter[]): KendoFilter => ({ logic: 'and', filters })
    const or = (...filters: KendoFilter[]): KendoFilter => ({ logic: 'or', filters })

    describe.each(FORMS)('$form', ({ fields, accepted, refused }) => {
      it('gives the names for the condition', () => {
        const filter = and(...accepted.map(([sent]) => leaf(sent)), or(...accepted.map(([sent]) => leaf(sent))))
        const items = accepted.map(([, field]) => ({ field, op: '$eq', value: '1' }))
        expect(adapter.deserialize(filter, { fields }).build()).toEqual({ $and: items.length > 0 ? [...items, { $or: items }] : [] })
      })

      it('refuses every other name, wherever it stands', () => {
        const allowed = accepted.map(([sent]) => leaf(sent))
        for (const name of refused) {
          const refusal = new ConditionInputError(`Field '${name}' is not allowed`)
          for (const filter of [
            leaf(name),
            and(...allowed, leaf(name)),
            or(leaf(name), ...allowed),
            and(...allowed, or(and(...allowed, leaf(name)))),
          ]) {
            expect(() => adapter.deserialize(filter, { fields }), JSON.stringify(filter)).toThrow(refusal)
          }
        }
      })

      it('resolveField() reads every name in the same way', () => {
        expect(accepted.map(([sent]) => [sent, resolveField(sent, fields)])).toEqual(accepted)
        for (const name of refused) {
          expect(() => resolveField(name, fields), name).toThrow(new ConditionInputError(`Field '${name}' is not allowed`))
        }
      })

      it.each(['*', 'users.*', 'name??', '$exists', '$or', '__proto__'])('refuses %s from a client', (name) => {
        const refusal = `(field '${name}'): a field name must not start with '$', contain '*' or '?', or be '__proto__'`
        expect(() => adapter.deserialize(leaf(name), { fields })).toThrow(new ConditionInputError(`filter ${refusal}`))
        expect(() => adapter.deserialize(and(leaf(name)), { fields })).toThrow(new ConditionInputError(`filters[0] ${refusal}`))
        expect(() => resolveField(name, fields)).toThrow(new ConditionInputError(`request ${refusal}`))
      })

      it.each([undefined, null, 5, true, {}, ['name'], '', ' '])('resolveField() refuses %j, which is no name', (name) => {
        expect(() => resolveField(name as string, fields)).toThrow(
          expect.objectContaining({ name: 'ConditionInputError', message: expect.stringContaining("request: 'field' must be a non-empty string") })
        )
      })
    })

    const NEEDS_FIELDS = "'fields' is missing or wrong"
    const RENAME_THE_OPTION = "deserialize() does not take 'fieldMapping'. Write { fields: <the map> }"
    const ONE_ITEM = "'fields' takes names and maps { name: target }, got"
    const RESERVED = "a field name must not start with '$', contain '*' or '?', or be '__proto__'"
    const MISTAKES: Array<[options: unknown, message: string]> = [
      [undefined, NEEDS_FIELDS],
      [null, NEEDS_FIELDS],
      [{}, NEEDS_FIELDS],
      ...[undefined, null, 'name', 'any', '', 42, true, new Map([['EntryId', 'id']]), Promise.resolve(['name'])].map((fields): [unknown, string] => [
        { fields },
        NEEDS_FIELDS,
      ]),
      ...[undefined, null, 42, ['name'], new Set(['name'])].map((item): [unknown, string] => [{ fields: ['name', item] }, ONE_ITEM]),
      [{ fieldMapping: { EntryId: 'id' } }, RENAME_THE_OPTION],
      [{ fieldMapping: { EntryId: 'id' }, fields: '*' }, RENAME_THE_OPTION],
      [{ fields: { '*': 'id' } }, `'fields' (field '*'): ${RESERVED}`],
      [{ fields: { EntryId: '*' } }, `'fields', target of 'EntryId' (field '*'): ${RESERVED}`],
      [{ fields: ['name', { EntryId: 'users.*' }] }, `'fields', target of 'EntryId' (field 'users.*'): ${RESERVED}`],
      [{ fields: ['*', { EntryId: '$exists' }] }, `'fields', target of 'EntryId' (field '$exists'): ${RESERVED}`],
      [{ fields: { $id: 'id' } }, `'fields' (field '$id'): ${RESERVED}`],
      [{ fields: ['name??'] }, `'fields' (field 'name??'): ${RESERVED}`],
      [{ fields: { EntryId: 'id?' } }, `'fields', target of 'EntryId' (field 'id?'): ${RESERVED}`],
      [{ fields: JSON.parse('{ "__proto__": "id" }') }, `'fields' (field '__proto__'): ${RESERVED}`],
      [{ fields: { EntryId: '__proto__' } }, `'fields', target of 'EntryId' (field '__proto__'): ${RESERVED}`],
      ...['', ' ', 42, null, undefined, ['id']].map((target): [unknown, string] => [
        { fields: { EntryId: target } },
        "'fields', target of 'EntryId': 'field' must be a non-empty string",
      ]),
      [{ fields: ['name', ''] }, "'fields': 'field' must be a non-empty string"],
      [{ fields: ['id', { id: 'email' }] }, "'fields' has two different targets for 'id'"],
      [{ fields: [{ EntryId: 'id' }, { EntryId: 'email' }] }, "'fields' has two different targets for 'EntryId'"],
      [{ fields: ['*', { EntryId: 'id' }, 'EntryId'] }, "'fields' has two different targets for 'EntryId'"],
    ]

    it.each(MISTAKES)('a mistake in the list throws, also for an empty filter: %o', (options, message) => {
      for (const filter of [and(), leaf('name')]) {
        expect(() => adapter.deserialize(filter, options as IDeserializationOptions)).toThrow(message)
      }
    })

    it.each(MISTAKES.filter(([, message]) => message !== RENAME_THE_OPTION))('and in resolveField(): %o', (options, message) => {
      const { fields } = (options ?? {}) as IDeserializationOptions
      expect(() => resolveField('name', fields)).toThrow(expect.objectContaining({ name: 'Error', message: expect.stringContaining(message) }))
    })

    describe('anyCase(): a list whose names a client may write in any letter case', () => {
      it('reads the list when it is called, so a later change of the list has no effect', () => {
        const renames: Record<string, string> = { EntryId: 'id' }
        const list = ['name', renames]
        const marked = anyCase(list)
        list.push('secret')
        renames.EntryId = 'secret'
        renames.Other = 'secret'

        expect([resolveField('NAME', marked), resolveField('entryid', marked)]).toEqual(['name', 'id'])
        for (const name of ['secret', 'Other']) {
          expect(() => resolveField(name, marked)).toThrow(new ConditionInputError(`Field '${name}' is not allowed`))
        }
      })

      it.each(MISTAKES.filter(([, message]) => message !== RENAME_THE_OPTION))('checks the whole list at once, as a plain list is checked: %o', (options, message) => {
        const { fields } = (options ?? {}) as IDeserializationOptions
        expect(() => anyCase(fields as never)).toThrow(expect.objectContaining({ name: 'Error', message: expect.stringContaining(message) }))
      })

      it.each<[fields: Array<string | Record<string, string>>, first: string, second: string]>([
        [['Name', { name: 'n' }], 'Name', 'name'],
        [['firstName', 'FirstName'], 'firstName', 'FirstName'],
        [[{ EntryId: 'id' }, { ENTRYID: 'entry_id' }], 'EntryId', 'ENTRYID'],
        [['id', { ID: 'id' }, { Id: 'other' }], 'id', 'Id'],
      ])('two names that differ only in letter case, with two targets, are a mistake: %j', (fields, first, second) => {
        expect(() => anyCase(fields)).toThrow(
          new Error(`'fields' has two different targets for '${first}' and '${second}', which differ only in letter case`)
        )
        // Compared exactly, they are two names
        expect(() => resolveField('other', fields)).toThrow(new ConditionInputError("Field 'other' is not allowed"))
      })

      it('an error names the field as the client wrote it, not as the list writes it', () => {
        const fields = anyCase(['firstName', { EntryId: 'internal_id' }])
        const BAD: Array<[field: string, rest: object]> = [
          ['FIRSTNAME', { operator: 'contains', value: null }],
          ['entryid', { operator: 'in', value: 5 }],
          ['ENTRYID', { operator: 'gt', value: null }],
        ]
        for (const [field, rest] of BAD) {
          const run = (): unknown => adapter.deserialize({ field, ...rest } as KendoFilter, { fields })
          expect(run).toThrow(new RegExp(`^(?!.*(firstName|EntryId|internal_id)).*field '${field}'`))
        }
      })

      it('a marked list is no item of a list, is marked once, and cannot be spread', () => {
        const marked = anyCase(['name'])
        const noList = expect.objectContaining({ name: 'Error', message: expect.stringContaining(NEEDS_FIELDS) })
        expect(() => resolveField('name', ['id', marked as never])).toThrow(new Error("'fields' takes names and maps { name: target }, got an object"))
        expect(() => anyCase(marked as never)).toThrow(noList)
        expect(() => resolveField('name', { ...marked } as never)).toThrow(noList)
      })

      it('a list that another copy of the package marked is a mistake, and no empty list', async () => {
        vi.resetModules()
        const other = await import('../src')
        expect(other.anyCase).not.toBe(anyCase)
        const marked = other.anyCase(['name'])

        expect(other.resolveField('NAME', marked)).toBe('name')
        for (const run of [() => resolveField('name', marked), () => adapter.deserialize(and(), { fields: marked })]) {
          expect(run).toThrow(expect.objectContaining({ name: 'Error', message: expect.stringContaining(NEEDS_FIELDS) }))
        }
      })

      it('the compiler takes a marked list where a list is taken, and nowhere else', () => {
        const marked: AllowedFields = anyCase(['name'])
        expect(adapter.deserialize(leaf('NAME'), { fields: marked }).build()).toEqual({ field: 'name', op: '$eq', value: '1' })
        // @ts-expect-error -- a marked list is no item of a list
        const inside: AllowedFields = ['id', marked]
        expect(() => resolveField('name', inside)).toThrow(ONE_ITEM)
        // @ts-expect-error -- and it is marked once
        expect(() => anyCase(marked)).toThrow(NEEDS_FIELDS)
      })
    })

    it('a call without the list does not compile, through the class and through the interface', () => {
      const throughInterface: IConditionDeserializer<KendoFilter> = adapter
      const filter = leaf('name')
      // @ts-expect-error -- the options are required
      expect(() => adapter.deserialize(filter)).toThrow(NEEDS_FIELDS)
      // @ts-expect-error -- `fields` is required
      expect(() => adapter.deserialize(filter, {})).toThrow(NEEDS_FIELDS)
      // @ts-expect-error -- the options are required
      expect(() => throughInterface.deserialize(filter)).toThrow(NEEDS_FIELDS)
      // @ts-expect-error -- `fields` is required
      expect(() => throughInterface.deserialize(filter, {})).toThrow(NEEDS_FIELDS)
      // @ts-expect-error -- `fieldMapping` is an option of serialize() only
      expect(() => throughInterface.deserialize(filter, { fields: '*', fieldMapping: { name: 'n' } })).toThrow(RENAME_THE_OPTION)
      // @ts-expect-error -- one name goes into a list
      expect(() => adapter.deserialize(filter, { fields: 'name' })).toThrow(NEEDS_FIELDS)
    })

    describe('an error names the field as the client sent it', () => {
      const renamed: IDeserializationOptions = { fields: ['name', { id: 'internal_email' }] }
      const BAD: Array<[name: string, rest: object]> = [
        ...['gt', 'gte', 'lt', 'lte', 'in', ...TEXT_OPERATORS].map((operator): [string, object] => [
          `${operator} with null`,
          { operator, value: null },
        ]),
        ['eq without a value', { operator: 'eq' }],
        ['neq with an object', { operator: 'neq', value: { $ne: null } }],
        ['gt with a number that JSON.parse() turns into Infinity', { operator: 'gt', value: JSON.parse('1e999') }],
        ['in with NaN', { operator: 'in', value: [1, NaN] }],
        ['contains with NaN', { operator: 'contains', value: NaN }],
        ['contains with an object that has no text', { operator: 'contains', value: { toString: 1 } }],
        ['no operator', { value: 1 }],
        ['an unknown operator', { operator: 'near', value: 1 }],
        ['an operator from the prototype', { operator: 'constructor', value: 1 }],
        ['the operator __proto__', { operator: '__proto__', value: 1 }],
        ['a group beside the filter', { operator: 'eq', value: 1, logic: 'or', filters: [] }],
        ['only a logic beside the filter', { operator: 'eq', value: 1, logic: 'or' }],
      ]

      it.each(BAD)('%s', (_name, rest) => {
        const bad = { field: 'id', ...rest } as KendoFilter
        for (const filter of [bad, or(leaf('name'), and(bad))]) {
          expect(() => adapter.deserialize(filter, renamed)).toThrow(/^(?!.*internal_email).*field 'id'/)
        }
      })

      it('and no field when the client sent none', () => {
        const filter = { operator: 'eq', logic: 'or', filters: [] } as unknown as KendoFilter
        expect(() => adapter.deserialize(filter, ANY)).toThrow(
          new ConditionInputError("Kendo filter with 'field' or 'operator' must not contain 'logic' or 'filters'")
        )
      })
    })
  })

  describe('the text of an error for a filter', () => {
    const leaf: KendoFilter = { field: 'name', operator: 'eq', value: 1 }
    const and = (...filters: KendoFilter[]): KendoFilter => ({ logic: 'and', filters })
    const or = (...filters: KendoFilter[]): KendoFilter => ({ logic: 'or', filters })
    const renamed: IDeserializationOptions = { fields: ['name', { id: 'internal_id' }] }

    const PLACES: Array<[place: string, around: (test: KendoFilter) => KendoFilter]> = [
      ['filter', (test) => test],
      ['filters[0]', (test) => and(test)],
      ['filters[1]', (test) => or(leaf, test)],
      ['filters[1].filters[0]', (test) => and(leaf, or(test, leaf))],
      ['filters[0].filters[2].filters[1]', (test) => or(and(leaf, leaf, or(leaf, test)))],
    ]
    const OF_A_VALUE: Array<[rest: object, text: string]> = [
      [{ operator: 'eq' }, "value is required for operator 'eq'"],
      [{ operator: 'EQ' }, "value is required for operator 'EQ'"],
      [{ operator: 'neq', value: { $ne: null } }, "'neq' requires a simple value (string|number|Date|boolean|null)"],
      [{ operator: 'gt', value: null }, "'gt' requires a comparable value (string|number|Date)"],
      [{ operator: 'Lte', value: true }, "'Lte' requires a comparable value (string|number|Date)"],
      [{ operator: 'eq', value: NaN }, "'eq' requires finite numbers and valid dates, got NaN"],
      [{ operator: 'gte', value: JSON.parse('1e999') }, "'gte' requires finite numbers and valid dates, got Infinity"],
    ]

    it.each(OF_A_VALUE)('names the place in the filter and the operator as the client wrote it: %j', (rest, text) => {
      for (const [place, around] of PLACES) {
        const filter = around({ field: 'id', ...rest } as KendoFilter)
        expect(() => adapter.deserialize(filter, renamed), place).toThrow(new ConditionInputError(`${place} (field 'id'): ${text}`))
      }
    })

    it('names them also for a list whose values the type of the field turns into flags', () => {
      const flags: IDeserializationOptions = { fields: ['id'], types: { id: 'boolean' } }
      const filter = and(leaf, { field: 'id', operator: 'in', value: ['true'] })
      expect(() => adapter.deserialize(filter, { ...flags, fields: ['id', 'name'] })).toThrow(
        new ConditionInputError("filters[1] (field 'id'): 'in' requires an array of strings or numbers")
      )
    })

    it.each(['$x', 'users.*', 'name??', '__proto__'])('names the place of a field name that no condition may hold: %s', (field) => {
      const text = `(field '${field}'): a field name must not start with '$', contain '*' or '?', or be '__proto__'`
      for (const [place, around] of PLACES) {
        const filter = around({ field, operator: 'eq', value: 1 })
        expect(() => adapter.deserialize(filter, ANY), place).toThrow(new ConditionInputError(`${place} ${text}`))
      }
    })

    it('shows nothing of the inside of a condition, whatever is wrong with a test', () => {
      const WRONG: object[] = [
        ...OF_A_VALUE.map(([rest]) => rest),
        ...['gt', 'gte', 'lt', 'lte', 'in', ...TEXT_OPERATORS].map((operator) => ({ operator, value: null })),
        { operator: 'in', value: [1, NaN] },
        { operator: 'eq', value: [1] },
        { operator: 'near', value: 1 },
        { value: 1 },
      ]
      for (const rest of WRONG) {
        for (const [place, around] of PLACES) {
          const run = (): unknown => adapter.deserialize(around({ field: 'id', ...rest } as KendoFilter), renamed)
          expect(run, `${place} ${JSON.stringify(rest)}`).toThrow(/^(?!.*(condition|\$|internal_id)).*'id'/)
        }
      }
    })

    const deep = (levels: number): KendoFilter => (levels === 0 ? leaf : and(deep(levels - 1)))
    const UNCHANGED: Array<[filter: unknown, text: string]> = [
      [{ field: 'id', operator: 'contains' }, "Kendo 'contains' filter for field 'id' requires a value (string|number|boolean)"],
      [{ field: 'id', operator: 'contains', value: NaN }, "Kendo 'contains' filter for field 'id' requires a finite number, got NaN"],
      [{ field: 'id', operator: 'eq', value: 'a\0' }, "Kendo 'eq' filter for field 'id' takes no text with the character NUL"],
      [{ field: 'id', operator: 'in', value: 5 }, "Kendo 'in' filter for field 'id' requires an array of strings or numbers"],
      [{ field: 'id', operator: 'near', value: 1 }, "Unsupported Kendo operator: near (field 'id')"],
      [{ field: 'id', value: 1 }, "Kendo filter for field 'id' requires 'operator' to be a string"],
      [{ operator: 'eq', value: 1 }, "Kendo filter requires 'field' to be a non-empty string"],
      [{ field: 'id', operator: 'eq', value: 1, logic: 'or' }, "Kendo filter for field 'id' must not contain 'logic' or 'filters'"],
      [{ logic: 'xor', filters: [] }, "Kendo composite filter requires 'logic' to be 'and' or 'or', got 'xor' (string)"],
      [{ logic: 'and', filters: {} }, "Kendo composite filter requires 'filters' to be an array"],
      [{ logic: 'and', filters: [null] }, 'Kendo filter must be an object, got null'],
      [{ field: 'x', operator: 'eq', value: 1 }, "Field 'x' is not allowed"],
      [deep(51), 'Maximum nesting depth of 50 exceeded'],
    ]

    it.each(UNCHANGED)('every other text of the adapter stays word for word: %j', (filter, text) => {
      expect(() => adapter.deserialize(filter as KendoFilter, renamed)).toThrow(new ConditionInputError(text))
    })

    it('the texts for a typed field and for a limit stay word for word', () => {
      const typed: IDeserializationOptions = { fields: ['id'], types: { id: 'integer' }, maxValues: 1 }
      const read = (rest: object) => (): unknown => adapter.deserialize({ field: 'id', ...rest } as KendoFilter, typed)
      expect(read({ operator: 'eq', value: 'x' })).toThrow(
        new ConditionInputError(
          "Kendo 'eq' filter for field 'id' requires a whole number from -2147483648 to 2147483647, also as text such as '15', got 'x' (string)"
        )
      )
      expect(read({ operator: 'contains', value: '5' })).toThrow(
        new ConditionInputError("Kendo 'contains' filter for field 'id' is for text, and the field has the type 'integer'")
      )
      expect(read({ operator: 'in', value: [1, 2] })).toThrow(
        new ConditionInputError("Kendo filter has more than 1 values, a test without a value counted as one (field 'id')")
      )
    })

    it('from() and the builder keep their own texts', () => {
      expect(() => ConditionBuilder.from({ $and: [{ field: 'id', op: '$eq' }] } as Condition)).toThrow(
        new ConditionInputError("condition.$and[0] (field 'id'): value is required for operator $eq")
      )
      expect(() => ConditionBuilder.from({ field: '$x', op: '$eq', value: 1 })).toThrow(
        new ConditionInputError("condition (field '$x'): a field name must not start with '$', contain '*' or '?', or be '__proto__'")
      )
      expect(() => ConditionBuilder.create().where('id').gt(null as never)).toThrow(
        new Error("condition (field 'id'): $gt requires a comparable value (string|number|Date)")
      )
    })
  })

  describe('limits for the filter of a client', () => {
    const leaf: KendoFilter = { field: 'f', operator: 'eq', value: 1 }
    const nested = (levels: number, logic: 'and' | 'or' = 'and'): KendoFilter => {
      let filter: KendoFilter = leaf
      for (let level = 0; level < levels; level++) filter = { logic, filters: [leaf, filter] }
      return filter
    }

    it.each<[levels: number, name: string, filter: KendoFilter]>([
      [1, 'a filter without a group', leaf],
      [1, 'one group', nested(1)],
      [2, 'a group in a group', nested(2)],
      [2, 'three groups side by side in a group', { logic: 'or', filters: [nested(1), nested(1), nested(1)] }],
      [2, 'an empty group in a group', { logic: 'or', filters: [leaf, { logic: 'and', filters: [] }] }],
      [1, 'isnullorempty in a group, which gives a group in the condition', { logic: 'and', filters: [{ ...leaf, operator: 'isnullorempty' }] }],
      [5, 'five groups', nested(5)],
    ])('maxDepth %i is enough for %s', (maxDepth, _name, filter) => {
      expect(() => adapter.deserialize(filter, { fields: ['f'], maxDepth })).not.toThrow()
      if (maxDepth > 1) {
        const refusal = new ConditionInputError(`Maximum nesting depth of ${maxDepth - 1} exceeded`)
        expect(() => adapter.deserialize(filter, { fields: ['f'], maxDepth: maxDepth - 1 })).toThrow(refusal)
      }
    })

    it.each([{}, { maxDepth: 50 }, { maxDepth: undefined }])('50 levels pass and 51 do not with %o', (limits) => {
      const tooDeep = new ConditionInputError('Maximum nesting depth of 50 exceeded')
      expect(() => adapter.deserialize(nested(50), { fields: ['f'], ...limits })).not.toThrow()
      expect(() => adapter.deserialize(nested(51), { fields: ['f'], ...limits })).toThrow(tooDeep)
      expect(() => adapter.deserialize(nested(100_000), { fields: ['f'], ...limits })).toThrow(tooDeep)
      // The builder puts an $and around it
      expect(() => adapter.deserialize(nested(50, 'or'), { fields: ['f'], ...limits })).toThrow(tooDeep)
    })

    const tooMany = (maxValues: number): Error =>
      new ConditionInputError(`Kendo filter has more than ${maxValues} values, a test without a value counted as one (field 'f')`)

    it.each<[values: number, name: string, filter: object]>([
      [1, 'eq', { operator: 'eq', value: 1 }],
      [1, 'eq with null, which is IS NULL', { operator: 'eq', value: null }],
      [3, 'in', { operator: 'in', value: [1, 2, 3] }],
      [1, 'in with an empty list', { operator: 'in', value: [] }],
      [1, 'contains', { operator: 'contains', value: 'a' }],
      [1, 'isnull', { operator: 'isnull' }],
      [1, 'isnotnull with a value that is not used', { operator: 'isnotnull', value: [1, 2, 3] }],
      [1, 'isempty, which compares with an empty text', { operator: 'isempty' }],
      [1, 'isnullorempty', { operator: 'isnullorempty' }],
      [1, 'isnotnullorempty', { operator: 'isnotnullorempty' }],
    ])('maxValues counts %i for %s', (values, _name, rest) => {
      const filter = { field: 'f', ...rest } as KendoFilter
      const twice: KendoFilter = { logic: 'and', filters: [filter, { logic: 'or', filters: [leaf, filter] }] }
      const total = 2 * values + 1
      expect(() => adapter.deserialize(twice, { fields: ['f'], maxValues: total })).not.toThrow()
      expect(() => adapter.deserialize(twice, { fields: ['f'], maxValues: total - 1 })).toThrow(tooMany(total - 1))
    })

    it.each<[string, object]>([
      ['null checks', { operator: 'isnull' }],
      ['empty lists', { operator: 'in', value: [] }],
    ])('maxValues refuses a long filter of %s', (_name, rest) => {
      const filter = { logic: 'or', filters: Array.from({ length: 20_000 }, () => ({ field: 'f', ...rest })) } as KendoFilter
      expect(() => adapter.deserialize(filter, { fields: ['f'], maxValues: 500 })).toThrow(tooMany(500))
      expect(() => adapter.deserialize(filter, { fields: ['f'], maxValues: 20_000 })).not.toThrow()
    })

    const list = (length: number): KendoFilter => ({ field: 'f', operator: 'in', value: Array.from({ length }, (_, index) => index) })
    const tests = (length: number): KendoFilter => ({ logic: 'or', filters: Array.from({ length }, () => leaf) })

    it.each<[limit: number, where: string, limits: IDeserializationLimits | undefined, options: IDeserializationLimits]>([
      [2000, 'neither place', undefined, {}],
      [2000, 'an empty object in the constructor', {}, {}],
      [2000, 'undefined in the constructor', { maxValues: undefined }, {}],
      [2000, 'a constructor that sets only maxDepth', { maxDepth: 3 }, {}],
      [500, 'the constructor', { maxValues: 500 }, {}],
      [5000, 'the constructor, above the built-in limit', { maxValues: 5000 }, {}],
      [500, 'the constructor, with undefined in the call', { maxValues: 500 }, { maxValues: undefined }],
      [5000, 'the call', undefined, { maxValues: 5000 }],
      [10_000, 'the call, above the one of the constructor', { maxValues: 500 }, { maxValues: 10_000 }],
      [3, 'the call, below the one of the constructor', { maxValues: 500 }, { maxValues: 3 }],
    ])('%i values pass and one more does not, when maxValues comes from %s', (limit, _where, limits, options) => {
      const limited = new KendoFilterAdapter(limits)
      for (const filter of [list, tests]) {
        expect(() => limited.deserialize(filter(limit), { fields: ['f'], ...options })).not.toThrow()
        expect(() => limited.deserialize(filter(limit + 1), { fields: ['f'], ...options })).toThrow(tooMany(limit))
      }
    })

    it.each<[limit: number, where: string, limits: IDeserializationLimits | undefined, options: IDeserializationLimits]>([
      [50, 'neither place', undefined, {}],
      [50, 'undefined in the constructor', { maxDepth: undefined }, {}],
      [50, 'a constructor that sets only maxValues', { maxValues: 500 }, {}],
      [3, 'the constructor', { maxDepth: 3 }, {}],
      [3, 'the constructor, with undefined in the call', { maxDepth: 3 }, { maxDepth: undefined }],
      [5, 'the call, above the one of the constructor', { maxDepth: 3 }, { maxDepth: 5 }],
      [2, 'the call, below the one of the constructor', { maxDepth: 3 }, { maxDepth: 2 }],
    ])('%i levels pass and one more does not, when maxDepth comes from %s', (limit, _where, limits, options) => {
      const limited = new KendoFilterAdapter(limits)
      expect(() => limited.deserialize(nested(limit), { fields: ['f'], ...options })).not.toThrow()
      expect(() => limited.deserialize(nested(limit + 1), { fields: ['f'], ...options })).toThrow(
        new ConditionInputError(`Maximum nesting depth of ${limit} exceeded`)
      )
    })

    it('the limits of one adapter, and those of one call, hold for no other', () => {
      const [strict, loose] = [new KendoFilterAdapter({ maxValues: 1 }), new KendoFilterAdapter({ maxValues: 3 })]
      const read =
        (kendo: KendoFilterAdapter, options: IDeserializationLimits = {}) =>
        () =>
          kendo.deserialize(list(3), { fields: ['f'], ...options })
      expect(read(loose)).not.toThrow()
      expect(read(strict, { maxValues: 3 })).not.toThrow()
      expect(read(strict)).toThrow(tooMany(1))
      expect(read(loose, { maxValues: 2 })).toThrow(tooMany(2))
      expect(read(loose)).not.toThrow()
      expect(read(new KendoFilterAdapter())).not.toThrow()
    })

    it.each<[IDeserializationLimits, string]>([
      [{ maxValues: 0 }, `Option 'maxValues' must be a whole number from 1 to ${Number.MAX_SAFE_INTEGER}, got '0' (number)`],
      [{ maxDepth: 51 }, "Option 'maxDepth' must be a whole number from 1 to 50, got '51' (number)"],
    ])('the constructor refuses %o', (limits, text) => {
      expect(() => new KendoFilterAdapter(limits)).toThrow(new Error(text))
    })

    it('the constructor takes no list of fields', () => {
      // @ts-expect-error -- `fields` belongs to one route, and an adapter serves all of them
      const kendo = new KendoFilterAdapter({ fields: ['f'] })
      // @ts-expect-error -- so the call still needs it
      expect(() => kendo.deserialize(leaf, {})).toThrow(/^'fields' is missing or wrong/)
    })

    it.each<[string, KendoFilter, object]>([
      ['maxDepth', nested(2), { maxDepth: 1 }],
      ['maxValues', { ...leaf, operator: 'in', value: [1, 2] }, { maxValues: 1 }],
    ])('%s stops the reading at once', (_name, tooMuch, limit) => {
      let read = false
      const next = {
        get field(): string {
          read = true
          return 'f'
        },
      } as KendoFilter
      expect(() => adapter.deserialize({ logic: 'and', filters: [tooMuch, next] }, { fields: ['f'], ...limit })).toThrow(ConditionInputError)
      expect(read).toBe(false)
    })
  })

  describe('Builder continuation after deserialization', () => {
    it('allows continuing to build after deserializing a simple filter', () => {
      const kendoFilter = {
        field: 'status',
        operator: 'eq' as const,
        value: 'active',
      }

      const builder = adapter.deserialize(kendoFilter, ANY)
      builder.where('age').gt(18)
      const result = builder.build()

      expect(result).toEqual({
        $and: [
          { field: 'status', op: '$eq', value: 'active' },
          { field: 'age', op: '$gt', value: 18 },
        ],
      })
    })

    it('allows adding conditions after deserializing a composite filter', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'category', operator: 'eq' as const, value: 'electronics' },
          { field: 'price', operator: 'lt' as const, value: 100 },
        ],
      }

      const builder = adapter.deserialize(kendoFilter, ANY_TYPED)
      builder.where('deletedAt').isNull()
      builder.orGroup((g) => {
        g.where('featured').eq(true)
        g.where('onSale').eq(true)
      })
      const result = builder.build()

      expect(result).toEqual({
        $and: [
          { field: 'category', op: '$eq', value: 'electronics' },
          { field: 'price', op: '$lt', value: 100 },
          { field: 'deletedAt', op: '$isnull' },
          {
            $or: [
              { field: 'featured', op: '$eq', value: true },
              { field: 'onSale', op: '$eq', value: true },
            ],
          },
        ],
      })
    })

    it('deserializes with field mapping via registry', () => {
      const kendoFilter = {
        logic: 'and',
        filters: [{ operator: 'eq' as const, field: 'Applicable', value: 0 }],
      }

      const registry = new ConditionAdapterRegistry()
      registry.register(AdapterType.KENDO, undefined, new KendoFilterAdapter())

      const deserializer = registry.getDeserializer(AdapterType.KENDO)
      const builder = deserializer.deserialize(kendoFilter, { fields: { Applicable: 'applicable' }, types: { applicable: 'number' } })
      const condition = builder.build()

      expect(condition).toEqual({ field: 'applicable', op: '$eq', value: 0 })
    })
  })
})
