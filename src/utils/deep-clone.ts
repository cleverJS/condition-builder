import { ConditionInputError, ErrorClass } from './condition-input-error'

export function deepClone<T>(obj: T, errorClass: ErrorClass = ConditionInputError): T {
  // typeof null === 'object', so the null check is required
  const value: unknown = obj
  if (typeof value !== 'object' || value === null) {
    return obj
  }

  try {
    return structuredClone(obj)
  } catch (cause) {
    // A function, a symbol, or a value that is nested some thousand levels deep
    throw new errorClass(`A condition cannot hold this value: ${(cause as Error).message}`, { cause })
  }
}
