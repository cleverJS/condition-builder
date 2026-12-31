import { describe, expect, it } from 'vitest'

import { Condition, ConditionItem } from '../src'

import { forMikroOrm } from './support/adapters'

// Which rows each operator selects is in adapter-parity.test.ts (it needs PostgreSQL or SQL Server)

describe('MikroOrmAdapter', () => {
  it('writes operators, nested groups and mapped names as one filter object', () => {
    const condition: Condition = {
      $and: [
        { field: 'userName', op: '$eq', value: 'John' },
        { field: 'status', op: '$ne', value: 'x' },
        { field: 'a', op: '$gt', value: 1 },
        { field: 'b', op: '$gte', value: 2 },
        { field: 'c', op: '$lt', value: 3 },
        { field: 'd', op: '$lte', value: 4 },
        {
          $or: [
            { field: 'role', op: '$in', value: ['admin'] },
            { field: 'role', op: '$notin', value: ['guest'] },
            { field: 'role', op: '$nin', value: ['bot'] },
            {
              $and: [
                { field: 'createdAt', op: '$between', value: [new Date('2026-01-01'), new Date('2026-12-31')] },
                { field: 'email', op: '$notnull' },
              ],
            },
            { field: 'score', op: '$notbetween', value: [2, 3] },
            { field: 'deletedAt', op: '$isnull' },
          ],
        },
      ],
    }
    expect(forMikroOrm('postgres', condition, { userName: 'user_name' })).toEqual({
      $and: [
        { user_name: 'John' },
        { status: { $ne: 'x' } },
        { a: { $gt: 1 } },
        { b: { $gte: 2 } },
        { c: { $lt: 3 } },
        { d: { $lte: 4 } },
        {
          $or: [
            { role: { $in: ['admin'] } },
            { role: { $nin: ['guest'] } },
            { role: { $nin: ['bot'] } },
            { $and: [{ createdAt: { $gte: new Date('2026-01-01'), $lte: new Date('2026-12-31') } }, { email: { $ne: null } }] },
            { $or: [{ score: { $lt: 2 } }, { score: { $gt: 3 } }] },
            { deletedAt: null },
          ],
        },
      ],
    })
  })

  it('drops empty groups and unwraps a group of one', () => {
    expect(forMikroOrm('postgres', { $and: [] })).toEqual({})
    expect(forMikroOrm('postgres', { $and: [{ field: 'id', op: '$eq', value: 1 }, { $or: [] }] })).toEqual({ id: 1 })
  })

  it('refuses an escape inside a character class for mssql only', () => {
    const condition: Condition = { field: 'name', op: '$like', value: '[\\^b]%' }
    expect(() => forMikroOrm('mssql', condition)).toThrow(/inside a character class/)
    expect(forMikroOrm('postgres', condition)).toEqual({ name: { $like: '[\\^b]%' } })
  })

  it('leaves a pattern that is not a string as it is for the positive operators', () => {
    const like = { field: 'name', op: '$like', value: /^a/ } as unknown as ConditionItem
    expect(forMikroOrm('mssql', like)).toEqual({ name: { $like: /^a/ } })
  })

  it.each(['$notlike', '$notilike'])('refuses a pattern that is not a string for %s', (op) => {
    for (const value of [/^a/, 5, null, ['a%']]) {
      const item = { field: 'name', op, value } as unknown as ConditionItem
      expect(() => forMikroOrm('postgres', item)).toThrow(`field 'name': operator ${op} needs a string pattern`)
    }
  })

  it('uses $ilike only for postgres', () => {
    const ilike: Condition = { field: 'name', op: '$ilike', value: 'a%' }
    const notIlike: Condition = { field: 'name', op: '$notilike', value: 'a%' }
    expect(forMikroOrm('postgres', ilike)).toEqual({ name: { $ilike: 'a%' } })
    expect(forMikroOrm('postgres', notIlike)).toEqual({ $not: { name: { $ilike: 'a%' } } })
    for (const dialect of ['mysql', 'sqlite', 'mssql'] as const) {
      expect(forMikroOrm(dialect, ilike)).toEqual({ name: { $like: 'a%' } })
      expect(forMikroOrm(dialect, notIlike)).toEqual({ $not: { name: { $like: 'a%' } } })
    }
  })

  describe.each(['$like', '$notlike', '$ilike', '$notilike'] as const)('%s with a backslash in the pattern', (op) => {
    const escaped: Condition = { field: 'title', op, value: '%a\\_b%' }
    const filter = (like: string, pattern: string): unknown => {
      const positive = { title: { [like]: pattern } }
      return op.startsWith('$not') ? { $not: positive } : positive
    }

    it('is kept for postgres and mysql, and rewritten for mssql', () => {
      expect(forMikroOrm('postgres', escaped)).toEqual(filter(op.endsWith('ilike') ? '$ilike' : '$like', '%a\\_b%'))
      expect(forMikroOrm('mysql', escaped)).toEqual(filter('$like', '%a\\_b%'))
      expect(forMikroOrm('mssql', escaped)).toEqual(filter('$like', '%a[_]b%'))
    })

    it('throws for sqlite, which accepts the pattern without a backslash', () => {
      expect(() => forMikroOrm('sqlite', escaped)).toThrow(`field 'title': operator ${op}: SQLite does not read`)
      expect(() => forMikroOrm('sqlite', escaped)).toThrow(/select the wrong rows\. Use the Knex or Kysely adapter/)
      expect(forMikroOrm('sqlite', { field: 'title', op, value: '%a_b%' })).toEqual(filter('$like', '%a_b%'))
    })
  })

  it.each([
    '$eq',
    '$ne',
    '$gt',
    '$gte',
    '$lt',
    '$lte',
    '$like',
    '$notlike',
    '$ilike',
    '$notilike',
    '$in',
    '$nin',
    '$notin',
    '$between',
    '$notbetween',
  ])('rejects an undefined or missing value for %s and names the field and operator', (op) => {
    const message = `field 'qty': operator ${op} needs a value, got undefined`
    const items = [
      { field: 'qty', op, value: undefined },
      { field: 'qty', op },
    ] as ConditionItem[]
    for (const item of items) {
      expect(() => forMikroOrm('postgres', { $or: [{ field: 'id', op: '$eq', value: 1 }, item] })).toThrow(message)
    }
  })

  it.each([
    ['$in', [1, undefined]],
    ['$notin', [undefined]],
    ['$between', [undefined, 5]],
    ['$notbetween', [1, undefined]],
  ])('rejects an undefined inside the array of %s: %j', (op, value) => {
    const item = { field: 'qty', op, value } as unknown as ConditionItem
    expect(() => forMikroOrm('postgres', item)).toThrow(`field 'qty': operator ${op} needs a value, got undefined`)
  })

  it.each(['$between', '$notbetween'])('rejects a range for %s that is not an array of two values', (op) => {
    for (const value of [[], [1], '5', 'ab', 5, null, { 0: 1, 1: 2 }]) {
      const item = { field: 'qty', op, value } as unknown as ConditionItem
      expect(() => forMikroOrm('postgres', item)).toThrow(`field 'qty': operator ${op} needs an array of two values`)
    }
  })

  it('still accepts null, an empty $in and values that strict validation would reject', () => {
    const boxed = { field: 'big', op: '$gt', value: 10n } as unknown as ConditionItem
    expect(forMikroOrm('postgres', { field: 'qty', op: '$eq', value: null })).toEqual({ qty: null })
    expect(forMikroOrm('postgres', { field: 'qty', op: '$in', value: [] })).toEqual({ qty: { $in: [] } })
    expect(forMikroOrm('postgres', boxed)).toEqual({ big: { $gt: 10n } })
    expect(forMikroOrm('postgres', { field: 'qty', op: '$isnull', value: undefined } as ConditionItem)).toEqual({ qty: null })
  })

  it('names an unsupported operator even when it has no value', () => {
    expect(() => forMikroOrm('postgres', { field: 'qty', op: '$isNull' } as unknown as ConditionItem)).toThrow('Unsupported operator: $isNull')
  })
})
