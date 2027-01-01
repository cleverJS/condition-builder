// Adapters
export {
  KnexConditionAdapter,
  KnexConditionApplier,
  KyselyConditionAdapter,
  KyselyConditionApplier,
  MikroOrmConditionAdapter,
  IConditionAdapter,
  IConditionDeserializer,
  IConditionSerializer,
  KendoFilterAdapter,
  ConditionAdapterRegistry,
  createConditionAdapterRegistry,
  AdapterType,
} from './adapters'

export type { IAdapterPlugin, AdapterTypeValue } from './adapters'

// Kendo types
export type { KendoFilter, IKendoItem, IKendoGroup, KendoOperator } from './adapters'
export { EKendoOperator } from './adapters'

// Builder classes and main types
export { ConditionBuilder, CB, FieldBuilder, ConditionGroup, ConditionItem, Condition } from './builder'

// Type system - descriptor types
export type { WhereDescriptor } from './builder/interfaces/descriptors'

// Type system - value types
export type { SimpleValue, SimpleValueArray, BasicValue, BetweenValue, ComparisonValue, Range } from './builder/interfaces/types'

// Adapter options
export type { SqlDialect, ISqlAdapterOptions } from './utils/dialect'
export type {
  ISerializationOptions,
  IDeserializationOptions,
  IDeserializationLimits,
  AllowedFields,
  FieldNameMapping,
  FieldNormalizers,
  FieldType,
  FieldTypes,
} from './adapters'
export type { AnyCaseFields } from './utils'

// Type system - operators
export type {
  Operator,
  BasicOperator,
  ComparisonOperator,
  PatternOperator,
  ArrayOperator,
  BetweenOperator,
  NullOperator,
  OperatorValueType,
} from './builder/interfaces/types'

// Utilities: escape LIKE wildcards in user input, validate/normalize condition
// trees at API boundaries, prune empty groups
export {
  anyCase,
  ConditionInputError,
  escapeLikeValue,
  isConditionGroup,
  mapFieldName,
  pruneEmptyGroups,
  resolveField,
  resolveValue,
  validateCondition,
  validateConditionItem,
} from './utils'
