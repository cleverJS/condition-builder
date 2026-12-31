import { describe, expect, it } from 'vitest'

import { Condition } from '../src'
import { AdapterType, ConditionAdapterRegistry, EKendoOperator, KendoFilter, KendoFilterAdapter, KendoOperator } from '../src/adapters'

describe('KendoFilterAdapter', () => {
  const adapter = new KendoFilterAdapter()

  describe('README, "Supported Kendo operators": the condition each one gives', () => {
    const field = 'f'
    const text = '50%_[a]\\'
    const escaped = '50\\%\\_\\[a]\\\\'
    const DOCUMENTED: Array<[KendoOperator, unknown, Condition]> = [
      ['eq', 'x', { field, op: '$eq', value: 'x' }],
      ['eq', null, { field, op: '$isnull' }],
      ['neq', 'x', { field, op: '$ne', value: 'x' }],
      ['neq', null, { field, op: '$notnull' }],
      ['gt', 1, { field, op: '$gt', value: 1 }],
      ['gte', 1, { field, op: '$gte', value: 1 }],
      ['lt', 1, { field, op: '$lt', value: 1 }],
      ['lte', 1, { field, op: '$lte', value: 1 }],
      ['in', ['x', 1], { field, op: '$in', value: ['x', 1] }],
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
        expect(adapter.deserialize({ field, operator: written as KendoOperator, value }).build(), written).toEqual(condition)
      }
    })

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

      const result = adapter.deserialize(kendoFilter).build()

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

      const result = adapter.deserialize(kendoFilter).build()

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

      const result = adapter.deserialize(kendoFilter).build()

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

      const result = adapter.deserialize(kendoFilter).build()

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

      const result = adapter.deserialize(kendoFilter).build()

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

      const result = adapter.deserialize(kendoFilter).build()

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

      const result = adapter.deserialize(kendoFilter).build()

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

      expect(() => adapter.deserialize(kendoFilter)).toThrow('Unsupported Kendo operator: unsupported')
    })

    const TEXT_OPERATORS = ['contains', 'doesnotcontain', 'startswith', 'endswith', 'doesnotstartwith', 'doesnotendwith'] as const

    for (const operator of TEXT_OPERATORS) {
      const message = `Kendo '${operator}' filter for field 'name' requires a value`

      it(`throws when ${operator} has no value`, () => {
        expect(() => adapter.deserialize({ field: 'name', operator } as KendoFilter)).toThrow(message)
        expect(() => adapter.deserialize({ field: 'name', operator, value: undefined })).toThrow(message)
      })

      it(`throws when ${operator} has a null value`, () => {
        expect(() => adapter.deserialize({ field: 'name', operator, value: null })).toThrow(message)
      })

      it(`throws when ${operator} has no value inside a composite filter`, () => {
        const filter: KendoFilter = {
          logic: 'and',
          filters: [
            { field: 'id', operator: 'eq', value: 1 },
            { field: 'name', operator, value: null },
          ],
        }
        expect(() => adapter.deserialize(filter)).toThrow(message)
      })

      for (const value of [{}, { a: 1 }, [], ['abc'], [null], new Date(0)]) {
        it(`throws when ${operator} gets ${JSON.stringify(value)}`, () => {
          expect(() => adapter.deserialize({ field: 'name', operator, value })).toThrow(message)
        })
      }
    }

    it('keeps text filters with an empty string, zero and false', () => {
      const pattern = (value: unknown) => adapter.deserialize({ field: 'name', operator: 'contains', value }).build()

      expect(pattern('')).toEqual({ field: 'name', op: '$ilike', value: '%%' })
      expect(pattern(0)).toEqual({ field: 'name', op: '$ilike', value: '%0%' })
      expect(pattern(false)).toEqual({ field: 'name', op: '$ilike', value: '%false%' })
    })
  })

  describe('Builder continuation after deserialization', () => {
    it('allows continuing to build after deserializing a simple filter', () => {
      const kendoFilter = {
        field: 'status',
        operator: 'eq' as const,
        value: 'active',
      }

      const builder = adapter.deserialize(kendoFilter)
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

      const builder = adapter.deserialize(kendoFilter)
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
      const builder = deserializer.deserialize(kendoFilter, { fieldMapping: { Applicable: 'applicable' } })
      const condition = builder.build()

      expect(condition).toEqual({ field: 'applicable', op: '$eq', value: 0 })
    })
  })
})
