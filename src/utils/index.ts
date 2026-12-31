export { deepClone } from './deep-clone'
export { isConditionGroup, isSimpleValue, isComparisonValue, isRangeValue } from './type-guards'
export { mapFieldName } from './field-mapping'
export { escapeLikeValue, toMssqlLikePattern } from './escape-like'
export { likeOperator, requireDialect } from './dialect'
export type { ISqlAdapterOptions, SqlDialect } from './dialect'
export {
  validateCondition,
  validateConditionItem,
  validateAndPrune,
  pruneEmptyGroups,
  normalizeOperator,
  normalizeConditionOperators,
  KNOWN_OPERATORS,
  NULL_OPS,
  ARRAY_OPS,
  BETWEEN_OPS,
  PATTERN_OPS,
  COMPARISON_OPS,
  BASIC_OPS,
} from './condition-validation'
