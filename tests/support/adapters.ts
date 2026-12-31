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

export function forKnex(dialect: SqlDialect, condition: Condition, fieldMapping?: FieldNameMapping): KnexConditionApplier {
  return new KnexConditionAdapter({ dialect }).serialize(condition, { fieldMapping })
}

export function forKysely(dialect: SqlDialect, condition: Condition, fieldMapping?: FieldNameMapping): KyselyConditionApplier {
  return new KyselyConditionAdapter({ dialect }).serialize(condition, { fieldMapping })
}

export function forMikroOrm(dialect: SqlDialect, condition: Condition, fieldMapping?: FieldNameMapping): FilterQuery<any> {
  return new MikroOrmConditionAdapter({ dialect }).serialize<any>(condition, { fieldMapping })
}
