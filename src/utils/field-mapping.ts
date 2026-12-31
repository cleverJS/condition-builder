import { AllowedFields, FieldNameMapping, IDeserializationOptions, ISerializationOptions } from '../adapters/interfaces/IConditionAdapter'

import { ConditionInputError } from './condition-input-error'
import { describe, quote, validateFieldName } from './condition-validation'

export function mapFieldName(fieldName: string, options?: ISerializationOptions): string {
  const mapping = options?.fieldMapping
  // Object.hasOwn guards against prototype-chain lookups: field names like
  // 'constructor' or 'toString' (possibly attacker-controlled) must not resolve
  // to Object.prototype members and silently replace the field name.
  if (mapping && Object.hasOwn(mapping, fieldName)) {
    const mapped = mapping[fieldName]
    if (typeof mapped === 'string' && mapped.length > 0) {
      return mapped
    }
  }
  return fieldName
}

/**
 * The check of a name that deserialize() makes, for a name that comes in another part of a request, such as the field of a sort.
 * Returns the name for the query.
 *
 * @example
 * resolveField('EntryId', ['name', { EntryId: 'id' }]) // 'id'
 */
export function resolveField(name: string, fields: AllowedFields): string {
  return fieldResolver({ fields })(name)
}

/**
 * Reads the whole list at once, so that a mistake in it shows on the first call, whatever the client sent.
 * The result gives the name for the condition, and throws for a name that is not allowed.
 */
export function fieldResolver(options: IDeserializationOptions | undefined): (clientName: string) => string {
  const { fields, fieldMapping } = (options ?? {}) as { fields?: unknown; fieldMapping?: unknown }
  if (fieldMapping !== undefined) {
    throw new Error("deserialize() does not take 'fieldMapping'. Write { fields: <the map> }: the map is then also the list of allowed fields")
  }

  const items = listItems(fields)
  const targets = new Map<string, string>()
  for (const [name, target] of items.filter((item) => item !== '*').flatMap(namesOf)) {
    validateFieldName(name, "'fields'", Error)
    validateFieldName(target, `'fields', target of '${name}'`, Error)
    if ((targets.get(name) ?? target) !== target) {
      throw new Error(`'fields' has two different targets for '${name}'`)
    }
    targets.set(name, target)
  }

  return (clientName) => {
    validateFieldName(clientName, 'request')
    const target = targets.get(clientName) ?? (items.includes('*') ? clientName : undefined)
    if (target === undefined) {
      throw new ConditionInputError(`Field ${quote(clientName)} is not allowed`)
    }
    return target
  }
}

function listItems(fields: unknown): unknown[] {
  if (Array.isArray(fields) || fields instanceof Set) {
    return [...(fields as Iterable<unknown>)]
  }
  if (fields === '*' || isMap(fields)) {
    return [fields]
  }
  throw new Error(
    "'fields' is missing or wrong. It holds the names that a client may send, as a list, a Set or a map { name: target }, " +
      `or '*' for any name. Got ${describe(fields)}`
  )
}

function namesOf(item: unknown): Array<[name: string, target: unknown]> {
  if (typeof item === 'string') {
    return [[item, item]]
  }
  if (isMap(item)) {
    return Object.entries(item)
  }
  throw new Error(`'fields' takes names and maps { name: target }, got ${describe(item)}`)
}

/** A Map or a Promise is refused here: it has no entries of its own and would pass as an empty list. */
function isMap(value: unknown): value is FieldNameMapping {
  return Object.prototype.toString.call(value) === '[object Object]'
}
