import knex from 'knex'
import { expect, it } from 'vitest'

import { Condition } from '../src'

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
  const query = forKnex(condition, { userName: 'user_name' })(knex({ client: 'better-sqlite3', useNullAsDefault: true })('users'))
  const { sql, bindings } = query.toSQL()

  expect(sql).toBe(
    'select * from `users` where `user_name` = ? and `constructor` <> ? and (' +
      '(`age` >= ? or (`email` like ? escape ? and `deletedAt` is null) or `role` not in (?, ?) or `score` between ? and ?))'
  )
  expect(bindings).toEqual(['John', 'x', 18, '%@example.com', '\\', 'guest', 'bot', 1, 5])
})
