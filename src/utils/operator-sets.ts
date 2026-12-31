export const NULL_OPS: ReadonlySet<string> = new Set(['$isnull', '$notnull'])
export const ARRAY_OPS: ReadonlySet<string> = new Set(['$in', '$notin', '$nin'])
export const BETWEEN_OPS: ReadonlySet<string> = new Set(['$between', '$notbetween'])
export const PATTERN_OPS: ReadonlySet<string> = new Set(['$like', '$notlike', '$ilike', '$notilike'])
export const COMPARISON_OPS: ReadonlySet<string> = new Set(['$gt', '$gte', '$lt', '$lte'])
export const BASIC_OPS: ReadonlySet<string> = new Set(['$eq', '$ne'])

export const KNOWN_OPERATORS: ReadonlySet<string> = new Set([
  ...BASIC_OPS,
  ...COMPARISON_OPS,
  ...PATTERN_OPS,
  ...ARRAY_OPS,
  ...BETWEEN_OPS,
  ...NULL_OPS,
])
