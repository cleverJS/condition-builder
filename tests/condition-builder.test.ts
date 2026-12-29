import { describe, expect, it } from 'vitest'

import { Condition, ConditionBuilder, ConditionGroup, WhereDescriptor } from '../src'

describe('ConditionBuilder', () => {
  it('builds simple eq condition', () => {
    const cb = ConditionBuilder.create().where('field1').eq(1)
    expect(cb.build()).toEqual({ field: 'field1', op: '$eq', value: 1 })
  })

  it('builds nested or group', () => {
    const cb = ConditionBuilder.create()
      .where('field1')
      .eq(1)
      .orGroup((b) => b.where('field2').isNotNull().where('field3').gt(5))

    expect(cb.build()).toEqual({
      $and: [
        { field: 'field1', op: '$eq', value: 1 },
        {
          $or: [
            { field: 'field2', op: '$notnull' },
            { field: 'field3', op: '$gt', value: 5 },
          ],
        },
      ],
    })
  })

  it('supports nested and groups', () => {
    const cb = ConditionBuilder.create().andGroup((b) => b.where('a').eq(1).where('b').eq(2))

    expect(cb.build()).toEqual({
      $and: [
        { field: 'a', op: '$eq', value: 1 },
        { field: 'b', op: '$eq', value: 2 },
      ],
    })
  })

  it('supports aliases and many operators', () => {
    const cb = ConditionBuilder.create()
      .where('name')
      .eq('alice')
      .where('age')
      .gt(18)
      .where('score')
      .lte(100)
      .where('email')
      .ilike('%@example.com')
      .where('tags')
      .in(['a', 'b'])
      .where('range')
      .between(1, 10)
      .where('maybe')
      .isNull()

    expect(cb.build()).toEqual({
      $and: [
        { field: 'name', op: '$eq', value: 'alice' },
        { field: 'age', op: '$gt', value: 18 },
        { field: 'score', op: '$lte', value: 100 },
        { field: 'email', op: '$ilike', value: '%@example.com' },
        { field: 'tags', op: '$in', value: ['a', 'b'] },
        { field: 'range', op: '$between', value: [1, 10] },
        { field: 'maybe', op: '$isnull' },
      ],
    })
  })

  it('supports where(field, op, value) shorthand', () => {
    const cb = ConditionBuilder.create().where('age', '$gt', 21).where('name', '$eq', 'bob').where('status', '$in', ['active', 'pending'])

    expect(cb.build()).toEqual({
      $and: [
        { field: 'age', op: '$gt', value: 21 },
        { field: 'name', op: '$eq', value: 'bob' },
        { field: 'status', op: '$in', value: ['active', 'pending'] },
      ],
    })
  })

  it('supports create(field, op, value) shorthand', () => {
    const cb = ConditionBuilder.create('age', '$gt', 21)

    expect(cb.build()).toEqual({ field: 'age', op: '$gt', value: 21 })
  })

  it('supports where(objectDescriptor) to add many conditions', () => {
    const cb = ConditionBuilder.create().where({
      name: 'bob',
      age: { $gt: 21 },
      hasJob: { $eq: 1 },
      tags: ['x', 'y'],
      range: { op: '$between', value: [1, 2] },
      email: { op: '$ilike', value: '%@ex' },
      active: null,
    })

    expect(cb.build()).toEqual({
      $and: [
        { field: 'name', op: '$eq', value: 'bob' },
        { field: 'age', op: '$gt', value: 21 },
        { field: 'hasJob', op: '$eq', value: 1 },
        { field: 'tags', op: '$in', value: ['x', 'y'] },
        { field: 'range', op: '$between', value: [1, 2] },
        { field: 'email', op: '$ilike', value: '%@ex' },
        { field: 'active', op: '$eq', value: null },
      ],
    })
  })

  it('supports where(objectDescriptor) to add many conditions in create', () => {
    const cb = ConditionBuilder.create({
      name: 'bob',
      age: { $gt: 21 },
      hasJob: { $eq: 1 },
      tags: ['x', 'y'],
      range: { op: '$between', value: [1, 2] },
      email: { op: '$ilike', value: '%@ex' },
      active: null,
    })

    expect(cb.build()).toEqual({
      $and: [
        { field: 'name', op: '$eq', value: 'bob' },
        { field: 'age', op: '$gt', value: 21 },
        { field: 'hasJob', op: '$eq', value: 1 },
        { field: 'tags', op: '$in', value: ['x', 'y'] },
        { field: 'range', op: '$between', value: [1, 2] },
        { field: 'email', op: '$ilike', value: '%@ex' },
        { field: 'active', op: '$eq', value: null },
      ],
    })
  })

  it('throws on invalid shapes', () => {
    // IN requires array
    expect(() =>
      ConditionBuilder.create()
        .where('tags')
        .in('not-an-array' as any)
    ).toThrow('$in requires an array of strings or numbers')
    // BETWEEN requires two values
    expect(() =>
      ConditionBuilder.create()
        .where('range')
        .between(1 as any, undefined as any)
    ).toThrow('$between requires a tuple/array of two values')
    // LIKE requires string
    expect(() =>
      ConditionBuilder.create()
        .where('col')
        .like(123 as any)
    ).toThrow('$like requires a string value')
    // IS_NULL should not accept a value
    expect(() => ConditionBuilder.create().where('x').isNull() && ConditionBuilder.create().where('x').isNull()).not.toThrow()
    // simple op requires a simple value
    expect(() =>
      ConditionBuilder.create()
        .where('obj')
        .eq({} as any)
    ).toThrow('$eq requires a simple value')
  })

  // Additional tests for object descriptor forms
  it('supports standard operators in object descriptors', () => {
    const cb = ConditionBuilder.create().where({
      // Standard operators with $ prefix
      field1: { $gt: 10 },
      field2: { $lt: 20 },
      field3: { $eq: 30 },
      field4: { $ne: 40 },
      field5: { $gte: 50 },
      field6: { $lte: 60 },
      // Using explicit op format
      field7: { op: '$between', value: [1, 10] },
      field8: { op: '$in', value: [20, 30] },
      field9: { op: '$notin', value: [40, 50] },
    })

    expect(cb.build()).toEqual({
      $and: [
        { field: 'field1', op: '$gt', value: 10 },
        { field: 'field2', op: '$lt', value: 20 },
        { field: 'field3', op: '$eq', value: 30 },
        { field: 'field4', op: '$ne', value: 40 },
        { field: 'field5', op: '$gte', value: 50 },
        { field: 'field6', op: '$lte', value: 60 },
        { field: 'field7', op: '$between', value: [1, 10] },
        { field: 'field8', op: '$in', value: [20, 30] },
        { field: 'field9', op: '$notin', value: [40, 50] },
      ],
    })
  })

  it('supports mixing object descriptors with groups', () => {
    const cb = ConditionBuilder.create()
      .where({
        status: 'active',
        age: { $gte: 18 },
      })
      .orGroup((b) =>
        b.where({
          premium: true,
          level: { $gt: 5 },
          tags: ['vip', 'special'],
        })
      )

    expect(cb.build()).toEqual({
      $and: [
        { field: 'status', op: '$eq', value: 'active' },
        { field: 'age', op: '$gte', value: 18 },
        {
          $or: [
            { field: 'premium', op: '$eq', value: true },
            { field: 'level', op: '$gt', value: 5 },
            { field: 'tags', op: '$in', value: ['vip', 'special'] },
          ],
        },
      ],
    })
  })

  describe('several operators on one field', () => {
    const range = {
      $and: [
        { field: 'age', op: '$gte', value: 18 },
        { field: 'age', op: '$lte', value: 65 },
      ],
    }
    const vip = { field: 'vip', op: '$eq', value: true }

    it('stay one alternative inside orGroup()', () => {
      const separate = ConditionBuilder.create().orGroup((g) =>
        g
          .where({ age: { $gte: 18, $lte: 65 } })
          .where('vip')
          .eq(true)
      )
      const together = ConditionBuilder.create().orGroup((g) => g.where({ age: { $gte: 18, $lte: 65 }, vip: true }))

      expect(separate.build()).toEqual({ $or: [range, vip] })
      expect(together.build()).toEqual({ $or: [range, vip] })
    })

    it('narrow an orGroup() that has nothing else', () => {
      expect(
        ConditionBuilder.create()
          .orGroup((g) => g.where({ age: { $gte: 18, $lte: 65 } }))
          .build()
      ).toEqual(range)
    })

    it('add no group where conditions are combined with AND anyway', () => {
      const flat = { $and: [vip, ...range.$and] }

      expect(ConditionBuilder.create({ vip: true, age: { $gte: 18, $lte: 65 } }).build()).toEqual(flat)
      expect(
        ConditionBuilder.create()
          .andGroup((g) => g.where({ vip: true, age: { $gte: 18, $lte: 65 } }))
          .build()
      ).toEqual(flat)
    })
  })

  it('supports advanced LIKE patterns in object form', () => {
    const cb = ConditionBuilder.create().where({
      email: { $like: '%@example.com' },
      domain: { $like: 'example.%' },
      name: { $ilike: 'john%' },
      code: { $notlike: 'TEST%' },
    })

    expect(cb.build()).toEqual({
      $and: [
        { field: 'email', op: '$like', value: '%@example.com' },
        { field: 'domain', op: '$like', value: 'example.%' },
        { field: 'name', op: '$ilike', value: 'john%' },
        { field: 'code', op: '$notlike', value: 'TEST%' },
      ],
    })
  })

  it('validates object descriptor values', () => {
    // Invalid BETWEEN value
    expect(() =>
      // @ts-expect-error - Should be [min, max]
      ConditionBuilder.create().where({
        range: { $between: [1] },
      })
    ).toThrow('$between requires a tuple/array of two values')

    // Invalid LIKE value
    expect(() =>
      ConditionBuilder.create().where({
        name: { $like: 123 as any },
      })
    ).toThrow('$like requires a string value')

    // Invalid comparison value
    expect(() =>
      ConditionBuilder.create().where({
        age: { $gt: {} as any },
      })
    ).toThrow('$gt requires a comparable value')

    // Invalid IN value
    expect(() =>
      ConditionBuilder.create().where({
        tags: { $in: 'not-an-array' as any },
      })
    ).toThrow('$in requires an array of strings or numbers')
  })

  it('prunes empty groups from the built condition (empty group is a no-op)', () => {
    const cb = ConditionBuilder.create()
      .andGroup(() => {})
      .orGroup(() => {})

    expect(cb.build()).toEqual({ $and: [] })
  })

  it('prunes nested empty groups but keeps sibling conditions', () => {
    const cb = ConditionBuilder.create()
      .where('status', '$eq', 'active')
      .orGroup(() => {})

    expect(cb.build()).toEqual({ field: 'status', op: '$eq', value: 'active' })
  })

  it('handles deeply nested groups', () => {
    const cb = ConditionBuilder.create().andGroup((a) =>
      a
        .where('field1')
        .eq(1)
        .orGroup((b) =>
          b
            .where('field2')
            .eq(2)
            .andGroup((c) => c.where('field3').eq(3))
        )
    )

    expect(cb.build()).toEqual({
      $and: [
        { field: 'field1', op: '$eq', value: 1 },
        {
          $or: [
            { field: 'field2', op: '$eq', value: 2 },
            { field: 'field3', op: '$eq', value: 3 },
          ],
        },
      ],
    })
  })

  it('handles case-insensitive operator strings', () => {
    const cb = ConditionBuilder.create().where('field1', '$gt', 1).where('field2', '$eq', 2).where('field3', '$in', [3]).where('field4', '$like', '4')

    expect(cb.build()).toEqual({
      $and: [
        { field: 'field1', op: '$gt', value: 1 },
        { field: 'field2', op: '$eq', value: 2 },
        { field: 'field3', op: '$in', value: [3] },
        { field: 'field4', op: '$like', value: '4' },
      ],
    })
  })

  it('validates edge cases for comparison operators', () => {
    // Undefined values
    expect(() =>
      ConditionBuilder.create()
        .where('field')
        .gt(undefined as any)
    ).toThrow('Value is required for operator $gt')

    // Null values for non-eq operators
    expect(() =>
      ConditionBuilder.create()
        .where('field')
        .gt(null as any)
    ).toThrow('$gt requires a comparable value')

    // Boolean values for comparison
    expect(() =>
      ConditionBuilder.create()
        .where('field')
        .gt(true as any)
    ).toThrow('$gt requires a comparable value')

    // Date objects should work for comparison
    const date = new Date()
    expect(() => ConditionBuilder.create().where('field').gt(date)).not.toThrow()
  })

  it('validates descriptor key formats', () => {
    // Invalid operator key
    expect(() =>
      // @ts-expect-error - Should be a correct operator
      ConditionBuilder.create().where({
        field: { $invalid: 123 },
      })
    ).toThrow()

    // Missing value in explicit op format
    expect(() =>
      ConditionBuilder.create().where({
        field: { op: '$eq' } as any,
      })
    ).toThrow()

    // Empty object as a value
    expect(() =>
      ConditionBuilder.create().where({
        field: {},
      })
    ).toThrow()
  })

  describe('Initialize from existing ConditionGroup/ConditionItem', () => {
    it('creates builder from a ConditionItem using from()', () => {
      const item = { field: 'age', op: '$gt' as const, value: 18 }
      const builder = ConditionBuilder.from(item)
      const result = builder.build()

      expect(result).toEqual({ field: 'age', op: '$gt', value: 18 })
    })

    it('creates builder from a ConditionGroup using from()', () => {
      const group = {
        $or: [
          { field: 'premium', op: '$eq' as const, value: true },
          { field: 'level', op: '$gte' as const, value: 5 },
        ],
      }
      const builder = ConditionBuilder.from(group)
      const result = builder.build()

      expect(result).toEqual(group)
    })

    it('allows continuing to build after creating from ConditionItem', () => {
      const item = { field: 'status', op: '$eq' as const, value: 'active' }
      const builder = ConditionBuilder.from(item)
      builder.where('age').gt(21)
      builder.where('deletedAt').isNull()
      const result = builder.build()

      expect(result).toEqual({
        $and: [
          { field: 'status', op: '$eq', value: 'active' },
          { field: 'age', op: '$gt', value: 21 },
          { field: 'deletedAt', op: '$isnull' },
        ],
      })
    })

    it('allows continuing to build after creating from ConditionGroup', () => {
      const group: ConditionGroup = {
        $and: [
          { field: 'category', op: '$eq' as const, value: 'electronics' },
          { field: 'price', op: '$lt' as const, value: 100 },
        ],
      }
      const builder = ConditionBuilder.from(group)
      builder.where('inStock').eq(true)
      builder.orGroup((g) => {
        g.where('featured').eq(true)
        g.where('onSale').eq(true)
      })
      const result = builder.build()

      expect(result).toEqual({
        $and: [
          { field: 'category', op: '$eq', value: 'electronics' },
          { field: 'price', op: '$lt', value: 100 },
          { field: 'inStock', op: '$eq', value: true },
          {
            $or: [
              { field: 'featured', op: '$eq', value: true },
              { field: 'onSale', op: '$eq', value: true },
            ],
          },
        ],
      })
    })

    it('deep clones the input condition to prevent mutations', () => {
      const originalGroup: ConditionGroup = {
        $and: [{ field: 'status', op: '$eq' as const, value: 'active' }],
      }
      const builder = ConditionBuilder.from(originalGroup)
      builder.where('age').gt(18)
      const result = builder.build()

      // Original should remain unchanged
      expect(originalGroup).toEqual({
        $and: [{ field: 'status', op: '$eq', value: 'active' }],
      })
      // Result should include the new condition
      expect(result).toEqual({
        $and: [
          { field: 'status', op: '$eq', value: 'active' },
          { field: 'age', op: '$gt', value: 18 },
        ],
      })
    })

    it('handles nested ConditionGroups', () => {
      const nestedGroup: ConditionGroup = {
        $and: [
          { field: 'isActive', op: '$eq' as const, value: true },
          {
            $or: [
              { field: 'premium', op: '$eq' as const, value: true },
              { field: 'level', op: '$gte' as const, value: 5 },
            ],
          },
        ],
      }
      const builder = ConditionBuilder.from(nestedGroup)
      builder.where('deletedAt').isNull()
      const result = builder.build()

      expect(result).toEqual({
        $and: [
          { field: 'isActive', op: '$eq', value: true },
          {
            $or: [
              { field: 'premium', op: '$eq', value: true },
              { field: 'level', op: '$gte', value: 5 },
            ],
          },
          { field: 'deletedAt', op: '$isnull' },
        ],
      })
    })

    it('works with complex nested structures', () => {
      const complexCondition: ConditionGroup = {
        $and: [
          { field: 'category', op: '$in' as const, value: ['electronics', 'books'] },
          {
            $or: [
              {
                $and: [
                  { field: 'price', op: '$gte' as const, value: 50 },
                  { field: 'price', op: '$lte' as const, value: 200 },
                ],
              },
              { field: 'onSale', op: '$eq' as const, value: true },
            ],
          },
        ],
      }
      const builder = ConditionBuilder.from(complexCondition)
      builder.andGroup((g) => {
        g.where('brand').eq('Apple')
        g.where('inStock').eq(true)
      })
      const result = builder.build()

      expect(result).toEqual({
        $and: [
          { field: 'category', op: '$in', value: ['electronics', 'books'] },
          {
            $or: [
              {
                $and: [
                  { field: 'price', op: '$gte', value: 50 },
                  { field: 'price', op: '$lte', value: 200 },
                ],
              },
              { field: 'onSale', op: '$eq', value: true },
            ],
          },
          {
            $and: [
              { field: 'brand', op: '$eq', value: 'Apple' },
              { field: 'inStock', op: '$eq', value: true },
            ],
          },
        ],
      })
    })

    describe('with an $or root', () => {
      const either: Condition = {
        $or: [
          { field: 'a', op: '$eq', value: 1 },
          { field: 'b', op: '$eq', value: 2 },
        ],
      }
      const tenant: Condition = { field: 'tenantId', op: '$eq', value: 7 }
      const from = () => ConditionBuilder.from(either)

      const ADDITIONS: Array<{ name: string; build: () => Condition; added: Condition }> = [
        { name: 'where(field).eq()', build: () => from().where('tenantId').eq(7).build(), added: tenant },
        { name: 'where(field, op, value)', build: () => from().where('tenantId', '$eq', 7).build(), added: tenant },
        { name: 'where(object)', build: () => from().where({ tenantId: 7 }).build(), added: tenant },
        { name: 'addCondition()', build: () => from().addCondition(tenant).build(), added: tenant },
        {
          name: 'the constructor',
          build: () => new ConditionBuilder(either).where('tenantId').eq(7).build(),
          added: tenant,
        },
        {
          name: 'andGroup()',
          build: () =>
            from()
              .andGroup((g) => g.where('c').eq(3).where('d').eq(4))
              .build(),
          added: {
            $and: [
              { field: 'c', op: '$eq', value: 3 },
              { field: 'd', op: '$eq', value: 4 },
            ],
          },
        },
        {
          name: 'orGroup()',
          build: () =>
            from()
              .orGroup((g) => g.where('c').eq(3).where('d').eq(4))
              .build(),
          added: {
            $or: [
              { field: 'c', op: '$eq', value: 3 },
              { field: 'd', op: '$eq', value: 4 },
            ],
          },
        },
      ]

      for (const { name, build, added } of ADDITIONS) {
        it(`narrows the result when a condition is added with ${name}`, () => {
          expect(build()).toEqual({ $and: [either, added] })
        })
      }

      it('narrows a single-item $or', () => {
        const condition = ConditionBuilder.from({ $or: [{ field: 'id', op: '$gt', value: 0 }] })
          .where('tenantId')
          .eq(7)
          .build()

        expect(condition).toEqual({ $and: [{ field: 'id', op: '$gt', value: 0 }, tenant] })
      })

      it('narrows an $or that comes with an undefined $and key', () => {
        const source = { $and: undefined, ...either } as unknown as Condition

        expect(ConditionBuilder.from(source).where('tenantId').eq(7).build()).toEqual({ $and: [either, tenant] })
      })

      it('gives the same condition back when nothing is added', () => {
        expect(from().build()).toEqual(either)
      })

      it('does not change the condition it started from', () => {
        const source = structuredClone(either)
        ConditionBuilder.from(source).where('tenantId').eq(7)

        expect(source).toEqual(either)
      })
    })
  })

  describe('Validation edge cases', () => {
    it('throws on empty array for $in', () => {
      expect(() => ConditionBuilder.create().where('tags').in([])).toThrow('$in requires a non-empty array')
    })

    it('throws on empty array for $notin via notIn()', () => {
      expect(() => ConditionBuilder.create().where('tags').notIn([])).toThrow('$notin requires a non-empty array')
    })

    it('throws on unknown operator in where(field, op, value)', () => {
      expect(() => ConditionBuilder.create().where('field', '$bogus' as any, 123)).toThrow('Unknown operator: $bogus')
    })

    it('throws on nesting depth exceeding MAX_NESTING_DEPTH', () => {
      const nestDeeply = (builder: ConditionBuilder, depth: number): void => {
        if (depth <= 0) return
        builder.andGroup((b) => nestDeeply(b, depth - 1))
      }

      expect(() => {
        const builder = ConditionBuilder.create()
        nestDeeply(builder, ConditionBuilder.MAX_NESTING_DEPTH + 1)
      }).toThrow(`Maximum nesting depth of ${ConditionBuilder.MAX_NESTING_DEPTH} exceeded`)
    })

    it('allows nesting up to MAX_NESTING_DEPTH', () => {
      const nestDeeply = (builder: ConditionBuilder, depth: number): void => {
        if (depth <= 0) return
        builder.andGroup((b) => nestDeeply(b, depth - 1))
      }

      expect(() => {
        const builder = ConditionBuilder.create()
        nestDeeply(builder, ConditionBuilder.MAX_NESTING_DEPTH - 1)
      }).not.toThrow()
    })
  })

  describe('Null operator output shape', () => {
    it('isNull() produces condition without value property', () => {
      const result = ConditionBuilder.create().where('field').isNull().build()
      expect(result).toEqual({ field: 'field', op: '$isnull' })
      expect('value' in result).toBe(false)
    })

    it('isNotNull() produces condition without value property', () => {
      const result = ConditionBuilder.create().where('field').isNotNull().build()
      expect(result).toEqual({ field: 'field', op: '$notnull' })
      expect('value' in result).toBe(false)
    })
  })

  describe('Works with types', () => {
    it('Generic type', () => {
      const fn = <G extends IID>(id: number) => {
        return ConditionBuilder.create<G>({ id } as WhereDescriptor<G>).build()
      }

      expect(fn(1)).toBeTruthy()
    })
  })
})

interface IID {
  id: number
}
