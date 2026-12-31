import { EntitySchema, MikroORM } from '@mikro-orm/core'
import { MsSqlDriver } from '@mikro-orm/mssql'
import { PostgreSqlDriver } from '@mikro-orm/postgresql'

export type MikroDialect = 'postgres' | 'mssql'

export async function initMikroOrm(dialect: MikroDialect, entity: EntitySchema<any>): Promise<MikroORM> {
  const url = new URL((dialect === 'postgres' ? process.env.CB_TEST_PG_URL : process.env.CB_TEST_MSSQL_URL)!)
  return MikroORM.init({
    driver: dialect === 'postgres' ? PostgreSqlDriver : MsSqlDriver,
    host: url.hostname,
    port: Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    dbName: url.pathname.slice(1),
    entities: [entity],
    allowGlobalContext: true,
    // Knex fills the tables and sends UTC to SQL Server; MikroORM sends local time by default
    forceUtcTimezone: true,
    driverOptions: dialect === 'mssql' ? { options: { trustServerCertificate: true } } : undefined,
  } as Parameters<typeof MikroORM.init>[0])
}
