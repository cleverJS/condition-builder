import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { Condition, escapeLikeValue } from '../src'

import { forMikroOrm } from './support/adapters'
import { DATABASES, ILiveDatabase } from './support/databases'
import { IMikroOrm, MIKRO_ORM, MikroVersion, openMikroOrm } from './support/mikro-orm'

/**
 * docs/library-workarounds.md: on SQL Server the text of some properties is sent as `varchar`, and
 * characters that the database's code page does not have are lost. Every column here can hold them.
 * A backslash before a line break is lost in every text, because the server reads the two as one continued line.
 */

const TABLE = 'cb_mikro_varchar'
const TEXTS: Record<number, string> = { 1: 'имя_a', 2: '???_a', 3: 'łan', 4: 'lan', 5: 'dir\\\nnext', 6: 'dirnext' }

const { create, skipReason } = DATABASES.find(({ dialect }) => dialect === 'mssql')!

describe.skipIf(skipReason !== null)('text that MikroORM sends to SQL Server', () => {
  let db: ILiveDatabase

  beforeAll(async () => {
    db = await create()
    await db.knex.schema.dropTableIfExists(TABLE)
    await db.knex.schema.createTable(TABLE, (t) => {
      t.integer('id').primary()
      t.specificType('plain', 'nvarchar(50)')
      t.specificType('custom', 'nvarchar(50)')
      t.specificType('unicode', 'nvarchar(50)')
      t.specificType('cyrillic', 'varchar(50) collate Cyrillic_General_CI_AS')
    })
    const rows = Object.entries(TEXTS).map(([id, text]) => ({ id, plain: text, custom: text, unicode: text, cyrillic: Number(id) < 3 ? text : null }))
    await db.knex(TABLE).insert(rows)
  }, 60_000)

  afterAll(async () => {
    await db?.knex.schema.dropTableIfExists(TABLE)
    await db?.destroy()
  })

  describe.each(Object.keys(MIKRO_ORM))('MikroORM %s', (key) => {
    const version = Number(key) as MikroVersion
    const { Type, UnicodeStringType } = MIKRO_ORM[version]
    let mikro: IMikroOrm

    beforeAll(async () => {
      class CustomType extends Type<string, string> {}
      class UnicodeCustomType extends UnicodeStringType {
        public override convertToDatabaseValue(value: string | null): string | null {
          return super.convertToDatabaseValue(value)
        }
      }
      mikro = await openMikroOrm(version, 'mssql', {
        name: 'VarcharRow',
        tableName: TABLE,
        properties: {
          id: { type: 'number', primary: true },
          plain: { type: 'string' },
          custom: { type: CustomType },
          unicode: { type: UnicodeCustomType },
          cyrillic: { type: 'string', columnType: 'varchar(50)', nullable: true },
        },
      })
    }, 60_000)

    afterAll(() => mikro?.orm.close())

    const find = async (condition: Condition): Promise<string[]> => {
      const rows = await mikro.orm.em.fork().find(mikro.entity, forMikroOrm('mssql', condition), { orderBy: { id: 'asc' } })
      return (rows as Array<{ id: number }>).map(({ id }) => TEXTS[id])
    }

    describe.each([
      ['a string property', 'plain', ['имя_a'], ['łan']],
      ['a property with a custom type', 'custom', ['???_a'], ['lan']],
      ['a custom type that extends UnicodeStringType', 'unicode', ['имя_a'], ['łan']],
      ['a varchar column with its own collation', 'cyrillic', ['???_a'], []],
    ])('%s', (_name, field, cyrillic, polish) => {
      it('$eq', async () => {
        expect(await find({ field, op: '$eq', value: 'имя_a' })).toEqual(cyrillic)
        expect(await find({ field, op: '$eq', value: 'łan' })).toEqual(polish)
      })

      it('$like with escaped text', async () => {
        expect(await find({ field, op: '$like', value: `${escapeLikeValue('имя_')}%` })).toEqual(cyrillic)
      })
    })

    it('a backslash before a line break is lost in a value (known defect: MikroORM does not escape it)', async () => {
      expect(await find({ field: 'plain', op: '$eq', value: TEXTS[5] })).toEqual([TEXTS[6]])
      await mikro.orm.em.fork().nativeUpdate(mikro.entity, { id: 6 }, { unicode: TEXTS[5] })
      expect(await db.knex(TABLE).where({ id: 6 }).pluck('unicode')).toEqual([TEXTS[6]])
    })
  })
})
