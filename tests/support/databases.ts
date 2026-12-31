import Database from 'better-sqlite3'
import knex, { Knex } from 'knex'
import { Kysely, MssqlDialect, MysqlDialect, PostgresDialect, SqliteDialect } from 'kysely'
import { createPool } from 'mysql2'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Pool } from 'pg'
import * as Tarn from 'tarn'
import * as Tedious from 'tedious'

import { SqlDialect } from '../../src'

/**
 * Live databases for the tests. SQLite always runs (in a temp file, so that Knex and Kysely see
 * the same data). The others run when their URL is set; `pnpm db:up` starts them and
 * `pnpm tests:dialects` sets the URLs:
 *
 *   CB_TEST_PG_URL     postgres://cb:cb@127.0.0.1:55432/cb
 *   CB_TEST_MYSQL_URL  mysql://root:cb@127.0.0.1:53306/cb
 *   CB_TEST_MSSQL_URL  mssql://sa:Cb_Str0ng!Pass@127.0.0.1:51433/master
 */

export interface ILiveDatabase {
  label: string
  dialect: SqlDialect
  knex: Knex
  kysely: Kysely<any>
  destroy(): Promise<void>
}

export interface IDatabaseFactory {
  label: string
  dialect: SqlDialect
  /** Why the database is skipped, or null when it runs. */
  skipReason: string | null
  create(): Promise<ILiveDatabase>
}

function mssqlConnection(url: string) {
  const u = new URL(url)
  return {
    server: u.hostname,
    port: Number(u.port || 1433),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, '') || 'master',
  }
}

const env = (name: string): string | undefined => process.env[name] || undefined

export const DATABASES: IDatabaseFactory[] = [
  {
    label: 'SQLite',
    dialect: 'sqlite',
    skipReason: null,
    async create() {
      const filename = join(tmpdir(), `cb-test-${randomUUID()}.sqlite`)
      const kn = knex({ client: 'better-sqlite3', connection: { filename }, useNullAsDefault: true })
      const ky = new Kysely<any>({ dialect: new SqliteDialect({ database: new Database(filename) }) })
      return {
        label: 'SQLite',
        dialect: 'sqlite',
        knex: kn,
        kysely: ky,
        async destroy() {
          await ky.destroy()
          await kn.destroy()
          rmSync(filename, { force: true })
        },
      }
    },
  },
  {
    label: 'PostgreSQL',
    dialect: 'postgres',
    skipReason: env('CB_TEST_PG_URL') ? null : 'CB_TEST_PG_URL is not set',
    async create() {
      const url = env('CB_TEST_PG_URL')!
      const kn = knex({ client: 'pg', connection: url, pool: { min: 0, max: 4 } })
      const ky = new Kysely<any>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: url, max: 4 }) }) })
      return {
        label: 'PostgreSQL',
        dialect: 'postgres',
        knex: kn,
        kysely: ky,
        async destroy() {
          await ky.destroy()
          await kn.destroy()
        },
      }
    },
  },
  {
    label: 'MySQL',
    dialect: 'mysql',
    skipReason: env('CB_TEST_MYSQL_URL') ? null : 'CB_TEST_MYSQL_URL is not set',
    async create() {
      const url = env('CB_TEST_MYSQL_URL')!
      const kn = knex({ client: 'mysql2', connection: url, pool: { min: 0, max: 4 } })
      const ky = new Kysely<any>({ dialect: new MysqlDialect({ pool: createPool({ uri: url, connectionLimit: 4 }) }) })
      return {
        label: 'MySQL',
        dialect: 'mysql',
        knex: kn,
        kysely: ky,
        async destroy() {
          await ky.destroy()
          await kn.destroy()
        },
      }
    },
  },
  {
    label: 'MSSQL',
    dialect: 'mssql',
    skipReason: env('CB_TEST_MSSQL_URL') ? null : 'CB_TEST_MSSQL_URL is not set',
    async create() {
      const c = mssqlConnection(env('CB_TEST_MSSQL_URL')!)
      const kn = knex({
        client: 'mssql',
        connection: {
          server: c.server,
          port: c.port,
          user: c.user,
          password: c.password,
          database: c.database,
          options: { trustServerCertificate: true },
        },
        pool: { min: 0, max: 4 },
      })
      const ky = new Kysely<any>({
        dialect: new MssqlDialect({
          tarn: { ...Tarn, options: { min: 0, max: 4 } },
          tedious: {
            ...Tedious,
            connectionFactory: () =>
              new Tedious.Connection({
                server: c.server,
                authentication: { type: 'default', options: { userName: c.user, password: c.password } },
                options: { port: c.port, database: c.database, trustServerCertificate: true },
              }),
          },
        }),
      })
      return {
        label: 'MSSQL',
        dialect: 'mssql',
        knex: kn,
        kysely: ky,
        async destroy() {
          await ky.destroy()
          await kn.destroy()
        },
      }
    },
  },
]
