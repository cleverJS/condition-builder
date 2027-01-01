export { ConditionInputError } from './condition-input-error'
export { deepClone } from './deep-clone'
export { isConditionGroup, isSimpleValue, isComparisonValue, isRangeValue, isUnusableValue } from './type-guards'
export { readClientValue, refuseNul, writeNumber } from './client-value'
export { anyCase, fieldResolver, mapFieldName, resolveField, resolveValue } from './field-mapping'
export type { AnyCaseFields } from './field-mapping'
export { completeLikePattern, escapeLikeValue, toMssqlLikePattern } from './escape-like'
export { likeEscape, likeOperator, requireDialect } from './dialect'
export type { ISqlAdapterOptions, SqlDialect } from './dialect'
export {
  validateCondition,
  validateConditionItem,
  validateAndPrune,
  validateFieldName,
  validateOperatorValue,
  checkDepth,
  requireLevel,
  describe,
  quote,
  MAX_NESTING_DEPTH,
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
