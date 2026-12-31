import knex from 'knex'
import { describe, expect, it } from 'vitest'

import { Condition, SqlDialect } from '../src'

import { forKnex } from './support/adapters'

// Which rows each operator selects is in adapter-parity.test.ts

it('Knex: names are quoted and mapped, values are bound', () => {
  const condition: Condition = {
    $and: [
      { field: 'userName', op: '$eq', value: 'John' },
      // Not mapped: the mapping must not be read through Object.prototype
      { field: 'constructor', op: '$ne', value: 'x' },
      {
        $or: [
          { field: 'age', op: '$gte', value: 18 },
          {
            $and: [
              { field: 'email', op: '$like', value: '%@example.com' },
              { field: 'deletedAt', op: '$isnull' },
            ],
          },
          { field: 'role', op: '$notin', value: ['guest', 'bot'] },
          { field: 'score', op: '$between', value: [1, 5] },
        ],
      },
    ],
  }
  const query = forKnex('sqlite', condition, { userName: 'user_name' })(knex({ client: 'better-sqlite3', useNullAsDefault: true })('users'))
  const { sql, bindings } = query.toSQL()

  expect(sql).toBe(
    'select * from `users` where `user_name` = ? and `constructor` <> ? and (' +
      '(`age` >= ? or (`email` like ? escape ? and `deletedAt` is null) or `role` not in (?, ?) or `score` between ? and ?))'
  )
  expect(bindings).toEqual(['John', 'x', 18, '%@example.com', '\\', 'guest', 'bot', 1, 5])
})

describe('the Knex client and the dialect of the adapter', () => {
  const DIALECTS: SqlDialect[] = ['postgres', 'mysql', 'sqlite', 'mssql']
  const CLIENTS: Array<[client: string, dialect: SqlDialect]> = [
    ['pg', 'postgres'],
    ['postgres', 'postgres'],
    ['postgresql', 'postgres'],
    ['pgnative', 'postgres'],
    ['cockroachdb', 'postgres'],
    ['redshift', 'postgres'],
    ['mysql', 'mysql'],
    ['mysql2', 'mysql'],
    ['sqlite3', 'sqlite'],
    ['better-sqlite3', 'sqlite'],
    ['mssql', 'mssql'],
  ]
  const insensitive: Condition = { field: 'name', op: '$ilike', value: 'a%' }

  describe.each(CLIENTS)('%s', (client, own) => {
    const byName = knex({ client, useNullAsDefault: true })
    const byClass = knex({ client: byName.client.constructor, useNullAsDefault: true })

    it.each([
      ['name', byName],
      ['class', byClass],
    ])(`given as a %s, runs only with '${own}'`, (_given, db) => {
      const { sql } = forKnex(own, insensitive)(db('t')).toSQL()
      expect(sql).toMatch(own === 'postgres' ? / ilike \? escape \?$/ : / like \? escape \?$/)
      for (const other of DIALECTS.filter((dialect) => dialect !== own)) {
        expect(() => forKnex(other, insensitive)(db('t'))).toThrow(
          `KnexConditionAdapter was created with dialect '${other}', but the Knex client of the query is '${own}'`
        )
      }
    })
  })

  it('a wrong dialect throws for an empty condition too', () => {
    const query = knex({ client: 'pg' })('t')
    expect(() => forKnex('mysql', { $and: [] })(query)).toThrow(/created with dialect 'mysql'/)
    expect(forKnex('postgres', { $and: [] })(query).toSQL().sql).toBe('select * from "t"')
  })

  it('the dialect decides alone when the client is unknown or hidden', () => {
    const unknown = () => knex({ client: 'oracledb' })('t')
    const hidden = () =>
      new Proxy(knex({ client: 'pg' })('t'), {
        get(query, key) {
          const member: unknown = Reflect.get(query, key)
          if (key === 'client') return undefined
          return typeof member === 'function' ? member.bind(query) : member
        },
      })
    for (const query of [unknown, hidden]) {
      expect(forKnex('mysql', insensitive)(query()).toSQL().sql).toContain('"name" like ')
      expect(forKnex('postgres', insensitive)(query()).toSQL().sql).toContain('"name" ilike ')
    }
  })
})
