import { FilterQuery } from '@mikro-orm/core'

import {
  Condition,
  FieldNameMapping,
  KnexConditionAdapter,
  KnexConditionApplier,
  KyselyConditionAdapter,
  KyselyConditionApplier,
  MikroOrmConditionAdapter,
  SqlDialect,
} from '../../src'

// No dialect, as in the README: the adapter asks the Knex client
export function forKnex(condition: Condition, fieldMapping?: FieldNameMapping): KnexConditionApplier {
  return new KnexConditionAdapter().serialize(condition, { fieldMapping })
}

export function forKysely(dialect: SqlDialect, condition: Condition, fieldMapping?: FieldNameMapping): KyselyConditionApplier {
  return new KyselyConditionAdapter().serialize(condition, { dialect, fieldMapping })
}

export function forMikroOrm(dialect: SqlDialect, condition: Condition, fieldMapping?: FieldNameMapping): FilterQuery<any> {
  return new MikroOrmConditionAdapter().serialize<any>(condition, { dialect, fieldMapping })
}
