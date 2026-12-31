import { describe, expect, it } from 'vitest'

import { Condition, ConditionItem, KendoFilterAdapter, MikroOrmConditionAdapter, SqlDialect } from '../src'

import { forMikroOrm } from './support/adapters'

// Which rows each operator selects is in adapter-parity.test.ts (it needs PostgreSQL or SQL Server)

describe('MikroOrmAdapter', () => {
  const adapter = new MikroOrmConditionAdapter()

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

  it('keeps backslash escapes without a dialect, for postgres and for mysql', () => {
    const condition: Condition = { field: 'name', op: '$like', value: '%a\\_b%' }
    for (const dialect of [undefined, 'postgres', 'mysql'] as const) {
      expect(adapter.serialize(condition, { dialect })).toEqual({ name: { $like: '%a\\_b%' } })
    }
    expect(adapter.serialize({ field: 'name', op: '$ilike', value: '%a\\_b%' })).toEqual({ name: { $ilike: '%a\\_b%' } })
  })

  it.each(['$like', '$ilike'] as const)('%s with a backslash throws for sqlite and is accepted there without one', (op) => {
    expect(() => adapter.serialize({ field: 'title', op, value: '%a\\_b%' }, { dialect: 'sqlite' })).toThrow(
      /field 'title': operator \$i?like: SQLite.*Use the Knex or Kysely adapter/
    )
    expect(adapter.serialize({ field: 'title', op, value: '%a_b%' }, { dialect: 'sqlite' })).toEqual({ title: { $like: '%a_b%' } })
  })

  it('refuses an escape inside a character class for mssql only', () => {
    const condition: Condition = { field: 'name', op: '$like', value: '[\\^b]%' }
    expect(() => adapter.serialize(condition, { dialect: 'mssql' })).toThrow(/inside a character class/)
    expect(adapter.serialize(condition, { dialect: 'postgres' })).toEqual({ name: { $like: '[\\^b]%' } })
  })

  it('writes escaped characters as one-character classes for mssql', () => {
    const condition: Condition = { field: 'name', op: '$like', value: '%a\\_b%' }
    expect(adapter.serialize(condition, { dialect: 'mssql' })).toEqual({ name: { $like: '%a[_]b%' } })
  })

  it('leaves a pattern that is not a string as it is for the positive operators', () => {
    const like = { field: 'name', op: '$like', value: /^a/ } as unknown as ConditionItem
    expect(adapter.serialize(like, { dialect: 'mssql' })).toEqual({ name: { $like: /^a/ } })
  })

  it.each(['$notlike', '$notilike'])('refuses a pattern that is not a string for %s', (op) => {
    for (const value of [/^a/, 5, null, ['a%']]) {
      const item = { field: 'name', op, value } as unknown as ConditionItem
      expect(() => adapter.serialize(item, { dialect: 'postgres' })).toThrow(`field 'name': operator ${op} needs a string pattern`)
    }
  })

  it('uses $ilike without a dialect and for postgres, $like for the other dialects', () => {
    const ilike: Condition = { field: 'name', op: '$ilike', value: 'a%' }
    const notIlike: Condition = { field: 'name', op: '$notilike', value: 'a%' }
    for (const dialect of [undefined, 'postgres'] as const) {
      expect(adapter.serialize(ilike, { dialect })).toEqual({ name: { $ilike: 'a%' } })
      expect(adapter.serialize(notIlike, { dialect })).toEqual({ $not: { name: { $ilike: 'a%' } } })
    }
    for (const dialect of ['mysql', 'sqlite', 'mssql'] as const) {
      expect(adapter.serialize(ilike, { dialect })).toEqual({ name: { $like: 'a%' } })
      expect(adapter.serialize(notIlike, { dialect })).toEqual({ $not: { name: { $like: 'a%' } } })
    }
  })

  describe.each(['$notlike', '$notilike'] as const)('%s with a backslash in the pattern', (op) => {
    const column: Condition = { field: 'title', op, value: '%a\\_b%' }

    it('throws without a dialect and asks for one', () => {
      expect(() => adapter.serialize(column)).toThrow(/field 'title': operator \$not.*match every row.*Pass options\.dialect/)
      expect(() => adapter.serialize(column)).toThrow(op)
      expect(() => adapter.serialize({ $or: [{ field: 'id', op: '$eq', value: 1 }, column] })).toThrow(/Pass options\.dialect/)
    })

    it('throws for sqlite and does not suggest passing a dialect', () => {
      expect(() => adapter.serialize(column, { dialect: 'sqlite' })).toThrow(/operator \$not.*SQLite.*select the wrong rows/)
      expect(() => adapter.serialize(column, { dialect: 'sqlite' })).not.toThrow(/Pass options\.dialect/)
    })

    it('is accepted for postgres, mysql and mssql', () => {
      const ilike = op === '$notilike' ? '$ilike' : '$like'
      expect(adapter.serialize(column, { dialect: 'postgres' })).toEqual({ $not: { title: { [ilike]: '%a\\_b%' } } })
      expect(adapter.serialize(column, { dialect: 'mysql' })).toEqual({ $not: { title: { $like: '%a\\_b%' } } })
      expect(adapter.serialize(column, { dialect: 'mssql' })).toEqual({ $not: { title: { $like: '%a[_]b%' } } })
    })

    it('does not affect a pattern without a backslash, with or without a dialect', () => {
      const plain: Condition = { field: 'title', op, value: '%a_b%' }
      expect(adapter.serialize(plain)).toEqual({ $not: { title: { [op === '$notilike' ? '$ilike' : '$like']: '%a_b%' } } })
      expect(adapter.serialize(plain, { dialect: 'sqlite' })).toEqual({ $not: { title: { $like: '%a_b%' } } })
    })
  })

  it('refuses a Kendo doesnotcontain with an underscore until the dialect is given', () => {
    const kendo = (value: string): Condition => new KendoFilterAdapter().deserialize({ field: 'title', operator: 'doesnotcontain', value }).build()
    expect(() => adapter.serialize(kendo('a_b'))).toThrow(/field 'title': operator \$notilike.*Pass options\.dialect/)
    expect(adapter.serialize(kendo('a_b'), { dialect: 'mssql' })).toEqual({ $not: { title: { $like: '%a[_]b%' } } })
    expect(adapter.serialize(kendo('ab'))).toEqual({ $not: { title: { $ilike: '%ab%' } } })
  })

  it('rejects an unknown dialect, also for conditions without a pattern', () => {
    const options = { dialect: 'postgresql' as SqlDialect }
    expect(() => adapter.serialize({ field: 'id', op: '$eq', value: 1 }, options)).toThrow(/Unknown dialect 'postgresql'/)
    expect(() => adapter.serialize({ $and: [] }, options)).toThrow(/Unknown dialect 'postgresql'/)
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
      expect(() => adapter.serialize({ $or: [{ field: 'id', op: '$eq', value: 1 }, item] })).toThrow(message)
    }
  })

  it.each([
    ['$in', [1, undefined]],
    ['$notin', [undefined]],
    ['$between', [undefined, 5]],
    ['$notbetween', [1, undefined]],
  ])('rejects an undefined inside the array of %s: %j', (op, value) => {
    const item = { field: 'qty', op, value } as unknown as ConditionItem
    expect(() => adapter.serialize(item)).toThrow(`field 'qty': operator ${op} needs a value, got undefined`)
  })

  it.each(['$between', '$notbetween'])('rejects a range for %s that is not an array of two values', (op) => {
    for (const value of [[], [1], '5', 'ab', 5, null, { 0: 1, 1: 2 }]) {
      const item = { field: 'qty', op, value } as unknown as ConditionItem
      expect(() => adapter.serialize(item)).toThrow(`field 'qty': operator ${op} needs an array of two values`)
    }
  })

  it('still accepts null, an empty $in and values that strict validation would reject', () => {
    const boxed = { field: 'big', op: '$gt', value: 10n } as unknown as ConditionItem
    expect(adapter.serialize({ field: 'qty', op: '$eq', value: null })).toEqual({ qty: null })
    expect(adapter.serialize({ field: 'qty', op: '$in', value: [] })).toEqual({ qty: { $in: [] } })
    expect(adapter.serialize(boxed)).toEqual({ big: { $gt: 10n } })
    expect(adapter.serialize({ field: 'qty', op: '$isnull', value: undefined } as ConditionItem)).toEqual({ qty: null })
  })

  it('names an unsupported operator even when it has no value', () => {
    expect(() => adapter.serialize({ field: 'qty', op: '$isNull' } as unknown as ConditionItem)).toThrow('Unsupported operator: $isNull')
  })
})
