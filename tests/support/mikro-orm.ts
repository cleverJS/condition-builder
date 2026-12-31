import { EntitySchema, MikroORM, Type, Utils } from '@mikro-orm/core'
import { MsSqlDriver, UnicodeStringType } from '@mikro-orm/mssql'
import { MySqlDriver } from '@mikro-orm/mysql'
import { PostgreSqlDriver } from '@mikro-orm/postgresql'

import { SqlDialect } from '../../src'
import * as v7 from '../mikro-orm-7'

const v6 = { EntitySchema, MikroORM, Type, UnicodeStringType, Utils, MsSqlDriver, MySqlDriver, PostgreSqlDriver }
// The types of 7 differ, but the calls the tests share exist in both
export const MIKRO_ORM = { 6: v6, 7: v7 as unknown as typeof v6 }

export type MikroVersion = keyof typeof MIKRO_ORM

export interface IMikroOrm {
  orm: MikroORM
  entity: EntitySchema<any>
}

export type MikroSettings = Partial<Pick<Parameters<typeof MikroORM.init>[0] & object, 'forceUtcTimezone'>>

/** @param settings - By default those that read what Knex wrote: it sends local time to MySQL and UTC to SQL Server */
export async function openMikroOrm(
  version: MikroVersion,
  dialect: Exclude<SqlDialect, 'sqlite'>,
  definition: ConstructorParameters<typeof EntitySchema<any>>[0],
  settings: MikroSettings = { forceUtcTimezone: dialect !== 'mysql' }
): Promise<IMikroOrm> {
  const lib = MIKRO_ORM[version]
  // Without its own node_modules, tests/mikro-orm-7 finds version 6 of the root package
  const installed = lib.Utils.getORMVersion()
  if (!installed.startsWith(`${version}.`)) throw new Error(`Expected MikroORM ${version}, found ${installed}. Run pnpm install`)

  const { driver, url } = {
    postgres: { driver: lib.PostgreSqlDriver, url: process.env.CB_TEST_PG_URL },
    mysql: { driver: lib.MySqlDriver, url: process.env.CB_TEST_MYSQL_URL },
    mssql: { driver: lib.MsSqlDriver, url: process.env.CB_TEST_MSSQL_URL },
  }[dialect]
  const { hostname, port, username, password, pathname } = new URL(url!)
  const entity = new lib.EntitySchema<any>(definition)
  const orm = await lib.MikroORM.init({
    driver,
    host: hostname,
    port: Number(port),
    user: decodeURIComponent(username),
    password: decodeURIComponent(password),
    dbName: pathname.slice(1),
    entities: [entity],
    allowGlobalContext: true,
    ...settings,
    driverOptions: dialect === 'mssql' ? { options: { trustServerCertificate: true } } : undefined,
  } as Parameters<typeof MikroORM.init>[0])
  return { orm, entity }
}
