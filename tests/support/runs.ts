import type { Knex } from 'knex'

import { Condition, SqlDialect } from '../../src'

import { forKnex, forKysely, forMikroOrm } from './adapters'
import { ILiveDatabase } from './databases'
import { IMikroOrm, MikroSettings, openMikroOrm } from './mikro-orm'

/** One library on one database, and what it does with the rows of a table that a condition selects. */
export interface IRun {
  find(condition: Condition): Promise<number[]>
  update(condition: Condition, values: Record<string, unknown>): Promise<unknown>
  remove(condition: Condition): Promise<unknown>
  close?(): Promise<void>
}

type Entity = Parameters<typeof openMikroOrm>[2] & { tableName: string }

/** The type of a column that holds a day and is compared with a text such as '2026-01-02'. */
export const DATE_COLUMN: Record<SqlDialect, string> = { mssql: 'datetime2', mysql: 'datetime', postgres: 'timestamp', sqlite: 'date' }

const ids = (rows: unknown): number[] => (rows as Array<{ id: number }>).map(({ id }) => Number(id))

function mikroOrmRun(dialect: SqlDialect, { orm, entity }: IMikroOrm): IRun {
  return {
    find: async (condition) => ids(await orm.em.fork().find(entity, forMikroOrm(dialect, condition), { fields: ['id'], orderBy: { id: 'asc' } })),
    update: (condition, values) => orm.em.fork().nativeUpdate(entity, forMikroOrm(dialect, condition), values),
    remove: (condition) => orm.em.fork().nativeDelete(entity, forMikroOrm(dialect, condition)),
    close: () => orm.close(),
  }
}

/** Every library that the tests run on this database. Knex and Kysely need only the name of the table, MikroORM the entity. */
export function runsOn(
  dialect: SqlDialect,
  db: () => ILiveDatabase,
  definition: Entity,
  settings?: MikroSettings
): Array<{ name: string; open: () => Promise<IRun> | IRun }> {
  const table = definition.tableName
  const query = (): Knex.QueryBuilder => db().knex(table)
  const direct = [
    {
      name: 'Knex',
      open: (): IRun => ({
        find: async (condition) => ids(await query().select('id').orderBy('id').modify(forKnex(dialect, condition))),
        update: async (condition, values) => query().update(values).modify(forKnex(dialect, condition)),
        remove: async (condition) => query().delete().modify(forKnex(dialect, condition)),
      }),
    },
    {
      name: 'Kysely',
      open: (): IRun => ({
        find: async (condition) => ids(await forKysely(dialect, condition)(db().kysely.selectFrom(table).select('id').orderBy('id')).execute()),
        update: (condition, values) => forKysely(dialect, condition)(db().kysely.updateTable(table).set(values)).execute(),
        remove: (condition) => forKysely(dialect, condition)(db().kysely.deleteFrom(table)).execute(),
      }),
    },
  ]
  if (dialect === 'sqlite') return direct
  return [
    ...direct,
    { name: 'MikroORM 6', open: async () => mikroOrmRun(dialect, await openMikroOrm(6, dialect, definition, settings)) },
    { name: 'MikroORM 7', open: async () => mikroOrmRun(dialect, await openMikroOrm(7, dialect, definition, settings)) },
  ]
}
