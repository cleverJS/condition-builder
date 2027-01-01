import {
  AllowedFields,
  FieldNameMapping,
  FieldType,
  FieldTypes,
  IDeserializationOptions,
  ISerializationOptions,
} from '../adapters/interfaces/IConditionAdapter'

import { FIELD_TYPES, readClientValue } from './client-value'
import { ConditionInputError } from './condition-input-error'
import { describe, quote, validateFieldName } from './condition-validation'
import { isSimpleValue, isUnusableValue } from './type-guards'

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

/** What `fields` holds, read once. */
export interface IFieldList {
  /** The target of a name of the client, under the key that `keyOf()` makes of that name. */
  targets: ReadonlyMap<string, string>
  /** The targets: every name that the list itself gives to a condition. */
  inCondition: ReadonlySet<string>
  takesAny: boolean
  keyOf: (name: string) => string
}

/** What `anyCase()` returns. It holds the list as it was when the function read it. */
export class AnyCaseFields {
  // Object.prototype.toString() then does not answer '[object Object]'. Another copy of the package cannot look into this
  // object, and would read it as a map without entries: a list that allows no field
  public readonly [Symbol.toStringTag] = 'AnyCaseFields'
  readonly #list: IFieldList

  public constructor(list: IFieldList) {
    this.#list = list
  }

  public static listOf(fields: unknown): IFieldList | undefined {
    return typeof fields === 'object' && fields !== null && #list in fields ? fields.#list : undefined
  }
}

/**
 * Marks a list of fields, so that a client may write its names in any letter case. The condition gets the target as the list
 * writes it: for a plain name, the spelling of the list. The list is read and checked here, and a later change of it has no
 * effect. With `'*'` in the list, a name that the list does not hold in any letter case passes as the client sent it.
 *
 * @example
 * const USER_FIELDS = anyCase(['firstName', { EntryId: 'id' }])
 * resolveField('FIRSTNAME', USER_FIELDS) // 'firstName'
 * resolveField('entryid', USER_FIELDS) // 'id'
 */
export function anyCase(fields: Exclude<AllowedFields, AnyCaseFields>): AnyCaseFields {
  // Not toLocaleLowerCase(): a name must mean the same under every locale of a server
  return new AnyCaseFields(readFields(fields, (name) => name.toLowerCase()))
}

/**
 * The check of a name that deserialize() makes, for a name that comes in another part of a request, such as the field of a sort.
 * Returns the name for the query.
 *
 * @example
 * resolveField('EntryId', ['name', { EntryId: 'id' }]) // 'id'
 */
export function resolveField(name: string, fields: AllowedFields): string {
  return fieldResolver({ fields }).nameOf(name)
}

/**
 * The value for the condition, for a deserializer of a service: a value of the client, read as the type that `types` gives
 * its field. Without a type, a number and a boolean become text. A list is read value by value.
 * A value of another type throws, and so does what is no single value: an object, a list in a list, NaN. `null` and
 * `undefined` come back as they are. The function does not know the operator: `true` becomes '1' also for `$gt`, and no
 * function of `normalize` runs.
 *
 * @example
 * resolveValue('EntryId', 15, { fields: [{ EntryId: 'id' }] }) // '15'
 * resolveValue('EntryId', '15', { fields: [{ EntryId: 'id' }], types: { id: 'number' } }) // 15
 */
export function resolveValue(name: string, value: unknown, options: IDeserializationOptions): unknown {
  const { nameOf, typeOf } = fieldResolver(options)
  nameOf(name)
  const read = (one: unknown): unknown => {
    const result = readClientValue(typeOf(name), one, `Field ${quote(name)}`)
    // An object could carry a number of the client past this function, to a service that takes the object apart
    if (result !== undefined && (!isSimpleValue(result) || isUnusableValue(result))) {
      throw new ConditionInputError(`Field ${quote(name)} requires a text, a finite number, a boolean or a list of them, got ${describe(one)}`)
    }
    return result
  }
  return Array.isArray(value) ? value.map(read) : read(value)
}

interface IFieldResolver {
  /** The name for the condition. Throws for a name that is not allowed. */
  nameOf: (clientName: string) => string
  /** Never throws. A name that is not allowed has no type, and `nameOf()` refuses it. */
  typeOf: (clientName: string) => FieldType | undefined
  /** The function that `normalize` has for the field, with the check of what it returns. Never throws, as `typeOf()`. */
  normalizerOf: (clientName: string) => Normalizer | undefined
}

/** Takes a value that was read as text. What is no text comes back as it is. */
type Normalizer = (value: unknown) => unknown

/** Reads `fields`, `types` and `normalize` at once, so that a mistake in them shows on the first call, whatever the client sent. */
export function fieldResolver(options: IDeserializationOptions | undefined): IFieldResolver {
  const { fields, fieldMapping, types, normalize } = (options ?? {}) as Partial<Record<keyof IDeserializationOptions | 'fieldMapping', unknown>>
  if (fieldMapping !== undefined) {
    throw new Error("deserialize() does not take 'fieldMapping'. Write { fields: <the map> }: the map is then also the list of allowed fields")
  }

  const list = AnyCaseFields.listOf(fields) ?? readFields(fields)
  const typeOfTarget = readTypes(types, list)
  const normalizerOfTarget = readNormalizers(normalize, list, typeOfTarget)
  const targetOf = (clientName: string): string | undefined => list.targets.get(list.keyOf(clientName)) ?? (list.takesAny ? clientName : undefined)

  return {
    nameOf: (clientName) => {
      validateFieldName(clientName, 'request')
      const target = targetOf(clientName)
      if (target === undefined) {
        throw new ConditionInputError(`Field ${quote(clientName)} is not allowed`)
      }
      return target
    },
    typeOf: (clientName) => typeOfTarget.get(targetOf(clientName) ?? ''),
    normalizerOf: (clientName) => normalizerOfTarget.get(targetOf(clientName) ?? ''),
  }
}

function readFields(fields: unknown, keyOf: IFieldList['keyOf'] = (name) => name): IFieldList {
  const items = listItems(fields)
  const read = new Map<string, [name: string, target: string]>()
  for (const [name, target] of items.filter((item) => item !== '*').flatMap(namesOf)) {
    validateFieldName(name, "'fields'", Error)
    validateFieldName(target, `'fields', target of '${name}'`, Error)
    const [first, firstTarget] = read.get(keyOf(name)) ?? [name, target]
    if (firstTarget !== target) {
      const names = first === name ? `'${name}'` : `'${first}' and '${name}', which differ only in letter case`
      throw new Error(`'fields' has two different targets for ${names}`)
    }
    read.set(keyOf(name), [first, target])
  }
  const targets = new Map([...read].map(([key, [, target]]) => [key, target]))
  return { targets, inCondition: new Set(targets.values()), takesAny: items.includes('*'), keyOf }
}

/**
 * For a key of `types` and of `normalize`. A name that `fields` cannot give is a mistake: the field that was meant would
 * have no entry, without a sign. With `'*'` only the client's name of a renamed field is known to be one, in the letter
 * case in which the list takes it.
 * @param entry - What the option holds for a name: 'type' or 'function'
 */
function requireNameInCondition(option: string, entry: string, name: string, { targets, inCondition, takesAny, keyOf }: IFieldList): void {
  const target = targets.get(keyOf(name))
  if (!inCondition.has(name) && (target !== undefined || !takesAny)) {
    const hint = target === undefined ? "which 'fields' does not hold" : `which the condition calls '${target}'. Write the ${entry} for '${target}'`
    throw new Error(`'${option}' names '${name}', ${hint}`)
  }
}

function readTypes(types: unknown, list: IFieldList): ReadonlyMap<string, FieldType> {
  if (types === undefined) {
    return new Map()
  }
  if (!isMap(types)) {
    throw new Error(`'types' must be a map { name: type }, got ${describe(types)}`)
  }
  for (const [name, type] of Object.entries(types as Record<string, unknown>)) {
    if (!FIELD_TYPES.includes(type)) {
      throw new Error(`'types' gives '${name}' the type ${describe(type)}. It must be one of ${FIELD_TYPES.join(', ')}`)
    }
    requireNameInCondition('types', 'type', name, list)
  }
  return new Map(Object.entries(types as FieldTypes))
}

function readNormalizers(normalize: unknown, list: IFieldList, types: ReadonlyMap<string, FieldType>): ReadonlyMap<string, Normalizer> {
  if (normalize === undefined) {
    return new Map()
  }
  if (!isMap(normalize)) {
    throw new Error(`'normalize' must be a map { name: function }, got ${describe(normalize)}`)
  }
  const normalizers = new Map<string, Normalizer>()
  for (const [name, toStored] of Object.entries(normalize as Record<string, unknown>)) {
    if (typeof toStored !== 'function') {
      throw new Error(`'normalize' gives '${name}' ${describe(toStored)}. It must be a function that takes a text and returns a text`)
    }
    requireNameInCondition('normalize', 'function', name, list)
    const type = types.get(name) ?? 'text'
    if (type !== 'text') {
      throw new Error(`'normalize' names '${name}', which has the type '${type}'. Only a field without a type, or with 'text', takes a function`)
    }
    normalizers.set(name, checkedNormalizer(name, toStored as (text: string) => unknown))
  }
  return normalizers
}

function checkedNormalizer(name: string, toStored: (text: string) => unknown): Normalizer {
  return (value) => {
    // A client sends JSON, so only a filter that the service built itself brings a Date here. The function is written for text
    if (typeof value !== 'string') {
      return value
    }
    const stored = toStored(value)
    if (typeof stored !== 'string') {
      // The service wrote the function, so this is no fault of the client's data
      throw new Error(`'normalize' for '${name}' must return a text, got ${describe(stored)}`)
    }
    return stored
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

/**
 * A Map or a Promise is refused here: it has no entries of its own and would pass as an empty list. A list that `anyCase()`
 * made is refused for the same reason, where it stands inside a list or comes from another copy of the package.
 */
function isMap(value: unknown): value is FieldNameMapping {
  return Object.prototype.toString.call(value) === '[object Object]'
}
