# Write an adapter of your own

The library turns a condition into queries of Knex, Kysely and MikroORM, and it reads filters in the Kendo format. For anything else you write an adapter: a class with one method. There are two kinds:

- **A serializer** turns a condition into the form of another target: another query library, a search service, a test for rows in memory.
- **A deserializer** reads another filter format, such as the query string of your API, and returns a builder.

The interface is small, but the built-in adapters keep rules that the interface does not show. A condition must select the same rows through every adapter, and a filter from a client must not get around the checks. This page lists these rules. Read [The condition format](condition-format.md) first: it describes the objects that an adapter handles.

- [A serializer](#a-serializer)
- [What a serializer must keep](#what-a-serializer-must-keep)
- [A deserializer](#a-deserializer)
- [What a deserializer must keep](#what-a-deserializer-must-keep)
- [Put it into the registry](#put-it-into-the-registry)
- [Test it against a built-in adapter](#test-it-against-a-built-in-adapter)

## A serializer

A serializer implements `IConditionSerializer<TOutput>`. This one turns a condition into a function that tests a row in memory. It is short, because it knows only a part of the operators:

```typescript
import {
  type Condition,
  type ConditionItem,
  type IConditionSerializer,
  type ISerializationOptions,
  isConditionGroup,
  mapFieldName,
  pruneEmptyGroups,
  validateCondition,
} from '@cleverjs/condition-builder'

type Row = Record<string, string | number | boolean | null>
type RowTest = (row: Row) => boolean

class RowTestAdapter implements IConditionSerializer<RowTest> {
  public serialize(condition: Condition, options?: ISerializationOptions): RowTest {
    validateCondition(condition)
    const limiting = pruneEmptyGroups(structuredClone(condition))
    return limiting === null ? () => true : this.convert(limiting, options)
  }

  private convert(condition: Condition, options?: ISerializationOptions): RowTest {
    if (isConditionGroup(condition)) {
      const tests = (condition.$and ?? condition.$or ?? []).map((child) => this.convert(child, options))
      return condition.$and ? (row) => tests.every((test) => test(row)) : (row) => tests.some((test) => test(row))
    }
    const field = mapFieldName(condition.field, options)
    const test = this.testFor(condition)
    return (row) => test(Object.hasOwn(row, field) ? row[field] : null)
  }

  private testFor(item: ConditionItem): (cell: Row[string]) => boolean {
    const value: unknown = 'value' in item ? item.value : undefined
    const list = Array.isArray(value) ? value : []
    switch (item.op) {
      case '$isnull':
        return (cell) => cell === null
      case '$notnull':
        return (cell) => cell !== null
      case '$eq':
        return (cell) => cell === value
      case '$ne':
        return (cell) => cell !== null && cell !== value
      case '$in':
        return (cell) => list.includes(cell)
      case '$notin':
      case '$nin':
        return (cell) => list.length === 0 || (cell !== null && !list.includes(cell))
      default:
        throw new Error(`RowTestAdapter does not support the operator ${item.op}`)
    }
  }
}
```

It is used like a built-in adapter:

```typescript
const rows: Row[] = [
  { id: 1, status: 'active' },
  { id: 2, status: 'blocked' },
  { id: 3, status: null },
]

const notActive = ConditionBuilder.create({ status: { $ne: 'active' } }).build()
const selected = rows.filter(new RowTestAdapter().serialize(notActive))
// [{ id: 2, status: 'blocked' }]
```

The row with `null` is not selected. That is one of the rules of the next section.

## What a serializer must keep

**Start as the built-in adapters do.** The first two steps are the first lines of `serialize()` above, and the third is the first line of `convert()`:

1. `validateCondition(condition)` throws a `ConditionInputError` for a faulty condition. Without it your adapter accepts what the others refuse.
2. `pruneEmptyGroups(condition)` removes the groups without content. It returns `null` when nothing limits the query. Your output for `null` must mean "every row".
3. Tell a group from an item with `isConditionGroup()`. Do not test `'$and' in condition`: a key that holds `undefined` counts as absent.

**Keep the meaning.** [What a condition means](condition-format.md#what-a-condition-means) is the list. The parts that are easy to get wrong:

- **`$eq` with `null` selects the rows that have no value,** and `$ne` with `null` the rows that have one. In the example `cell === value` is already right for `$eq`, and `$ne` with `null` leaves only the test `cell !== null`.
- **A row without a value is selected by no other operator,** also not by `$ne`, `$notin` with values in its list, `$notbetween` and the negated patterns.
- **`$in` with an empty list selects no row, `$notin` with an empty list every row,** also the rows without a value. Many targets refuse an empty list or give it another meaning, so write this case out, as the example does.
- **`$nin` is the same as `$notin`.**
- **`$between` includes both ends.**
- **A pattern has `%`, `_` and the backslash as escape character.** A single backslash at its end means a backslash. If your target has other wildcards or another escape, translate the pattern. Do not pass it on as it is.

**Throw for what you cannot write.** An operator that is left out silently makes the filter wider: the caller gets rows that it excluded. The example throws for every operator it does not know.

**Translate the field with `mapFieldName(field, options)`.** It reads the option `fieldMapping` and looks only at the map's own keys. Do not write `options.fieldMapping[field]`: for a field named `constructor` that finds a function of every object. The same holds for every other object that you index with a field name, as the `Object.hasOwn()` in the example shows.

**Check the names that have a meaning in your target.** The validation refuses a field that starts with `$`, contains `*` or `?`, or is `__proto__`, because [Knex, MikroORM and some MySQL drivers read these in their own way](library-workarounds.md#names-that-a-library-reads-in-its-own-way). If your target reads a dot, a bracket or a quote in a name, refuse or escape these too.

**Do not rely on the condition staying the same.** If your output is used later, as the function that the Knex and Kysely adapters return, the caller can have changed the object in between. Neither `validateCondition()` nor `pruneEmptyGroups()` copies it. Copy it inside `serialize()`, as the example does with `structuredClone()`, or check again when the output is used.

## A deserializer

A deserializer implements `IConditionDeserializer<TInput>`. It returns a `ConditionBuilder` and not a condition, so that the caller can add conditions of the server before `build()`.

This one reads a list of triples, such as `[['status', 'eq', 'active'], ['age', 'gte', 18]]`:

```typescript
import {
  type Condition,
  ConditionBuilder,
  ConditionInputError,
  type IConditionDeserializer,
  type IDeserializationOptions,
  resolveField,
  resolveValue,
} from '@cleverjs/condition-builder'

type Triples = Array<[field: string, operator: string, value: unknown]>

const WITHOUT_VALUE = /^\$?(isnull|notnull)$/i

class TriplesAdapter implements IConditionDeserializer<Triples> {
  public deserialize(input: Triples, options: IDeserializationOptions): ConditionBuilder {
    if (!Array.isArray(input) || !input.every((triple) => Array.isArray(triple) && triple.length === 3)) {
      throw new ConditionInputError('The filter must be a list of [field, operator, value]')
    }
    const items = input.map(([field, operator, value]) => ({
      field: resolveField(field, options.fields),
      op: operator,
      ...(WITHOUT_VALUE.test(operator) ? {} : { value: resolveValue(field, value, options) }),
    }))

    return ConditionBuilder.from({ $and: items } as Condition)
  }
}
```

```typescript
const builder = new TriplesAdapter().deserialize([['Status', 'eq', 'active']], { fields: [{ Status: 'status' }] })

const condition = builder.where('tenantId').eq(7).build()
// { $and: [
//   { field: 'status', op: '$eq', value: 'active' },
//   { field: 'tenantId', op: '$eq', value: 7 },
// ] }
```

## What a deserializer must keep

The input of a deserializer comes from a client. [Filters from a client](client-filters.md) says what can go wrong with it. A deserializer of your own has to close the same doors as the Kendo adapter.

- **Take every field name from `resolveField(name, options.fields)`.** It returns the name for the condition, and it throws a `ConditionInputError` for a name that the list does not allow. `fields` is a list of names, a `Set`, a map that also renames, `'*'`, or a list that [`anyCase()`](client-filters.md#take-the-names-in-any-letter-case) marked: [Say which fields a client may use](client-filters.md#say-which-fields-a-client-may-use) has every form, and `resolveField()` reads them all. This is the whole check of the names: a name that you copy into the condition yourself gets around it. The interface makes `fields` required, so every caller must say which fields are allowed.
- **Read every value with `resolveValue(name, value, options)`.** A client chooses the JSON type of its values, and a number for a column of text makes some databases convert the column: [Give a value its type](client-filters.md#give-a-value-its-type). The function gives a value the type that `options.types` names for its field. Where no type is named, it turns a number or a boolean into text. A value that you copy into the condition yourself keeps the type that the client chose, and your deserializer then ignores `types`, and nothing reports it. What to know about the function:
  - **The name is the one that the client sent,** the same that goes to `resolveField()`. The function finds the field of the condition, and its type, itself.
  - **It reads a list value by value,** and it throws a `ConditionInputError` for what is no single value: an object, a list inside a list, `NaN`. It refuses a text with the character NUL too. `null` and `undefined` come back as they are.
  - **For `isnull` and `notnull`, leave `value` out of the item,** as the example does. It takes every spelling that `from()` takes, such as `$isnull` and `ISNULL`. JSON has no `undefined`, so a client sends `["deletedAt", "isnull", null]`. `from()` refuses any value beside these two operators, also `null`, and the client would get a 400 for a right filter.
  - **With the type `'date'` it gives a `Date` for a moment,** such as `2026-03-01T10:30:00Z`, and the same text for a day. A range such as "between" takes such a `Date`. A list for "in" does not, and `from()` refuses it.
  - **With the type `'bigint'` it gives a text of digits,** also for the number `15`, and it refuses a number beyond 2^53: that one must come as text.
  - **It does not know the operator.** The Kendo adapter refuses a text operator such as "contains" for a field with the type `'number'`, `'integer'`, `'bigint'`, `'boolean'` or `'date'`, and a boolean for "greater than". If your format has such operators, these two rules are yours to keep.
  - **A value from a query string is always text.** `?paid=true` gives the text `'true'`, which stays as it is without a type. Give such a field the type `'boolean'`.
  - **It runs no function of `options.normalize`.** Such a function [brings a text into the form in which the column stores it](client-filters.md#bring-a-value-into-the-form-in-which-it-is-stored), and only an operator that compares with a whole value may run it. `resolveValue()` does not know the operator. It still reads the option, so a mistake in `normalize` throws a plain `Error` there. The end of this section shows how a deserializer runs the function itself.
- **Let `ConditionBuilder.from()` check the result.** It refuses an operator that does not exist and a value that the operator does not take, and it writes `eq` as `$eq`. Build the items as plain objects, as the example does, and you need no checks of your own for operators and values.
- **Throw `ConditionInputError` for input that is wrong, and nothing else.** Services answer this class with a 400. A mistake of the caller, such as a wrong option, is a plain `Error`.
- **Escape text that becomes a pattern.** If your format has an operator such as "contains", build the pattern with `escapeLikeValue()`: `` `%${escapeLikeValue(text)}%` ``. Otherwise the user's `%` is a wildcard.
- **Limit the size yourself.** `from()` refuses more than 50 levels of groups. It has no limit for the number of values. `maxDepth` and `maxValues` are options of the interface, but only the Kendo adapter reads them. If your format can nest or can carry long lists, count while you read, and throw a `ConditionInputError`.
- **Return the builder.** The caller adds its own conditions with `where()`, and they narrow the result also when your condition is an `$or` group.

Three limits of the example are worth knowing:

- **`from()` names the field of the condition in its errors,** which is the name after the renaming, and a place inside the condition, such as `condition.$and[0]`. If the names behind your list must stay hidden, check the values before you rename. The Kendo adapter checks every test with the client's names first, and its messages name the place in the filter.
- **A mistake in `fields`, in `types` or in `normalize` shows only when a name or a value is resolved.** An empty filter passes with a wrong list.
- **It ignores `options.normalize`.** A caller that passes the option gets the values as the client sent them, and nothing reports it.

**To take `normalize`, run its function yourself.** Do it only for the operators of your format that mean "equal", "not equal" and "one of a list", and only for the value that `resolveValue()` returned:

```typescript
function toStoredForm(field: string, value: unknown, options: IDeserializationOptions): unknown {
  if (Array.isArray(value)) {
    return value.map((one) => toStoredForm(field, one, options))
  }
  const name = resolveField(field, options.fields)
  const functions = options.normalize ?? {}
  if (typeof value !== 'string' || !Object.hasOwn(functions, name)) {
    return value
  }
  const stored: unknown = functions[name](value)
  if (typeof stored !== 'string') {
    throw new Error(`The function of 'normalize' for '${name}' must return a text`)
  }
  return stored
}

// With { fields: [{ Mail: 'email' }], normalize: { email: (text) => text.trim().toLowerCase() } }
const value = toStoredForm('Mail', resolveValue('Mail', ' Ann@Example.com ', options), options)
// 'ann@example.com'
const list = toStoredForm('Mail', resolveValue('Mail', ['A@b.c', ' d@e.f'], options), options)
// ['a@b.c', 'd@e.f']
```

A list is read value by value, as `resolveValue()` reads it. A list that stays as the client sent it finds too few rows, and nothing reports it. The key of `normalize` is the name in the condition, so the function looks it up under the name that `resolveField()` returns. `Object.hasOwn()` keeps a field named `constructor` from finding a function of every object. The check of the result is yours too: the service wrote the function, so a wrong result is a plain `Error`, and no 400.

## Put it into the registry

An adapter needs no registration: create it and call it. If your code takes its adapters from a [registry](adapters.md#the-registry), add yours under a key of your own:

```typescript
const registry = new ConditionAdapterRegistry([
  { type: 'rows', serializer: new RowTestAdapter() },
  { type: 'triples', deserializer: new TriplesAdapter() },
])

const toRowTest = registry.getSerializer<RowTest>('rows')
```

One class can do both directions. It implements `IConditionAdapter<TFormat>`, which joins the two interfaces, and is registered as serializer and as deserializer under one key.

## Test it against a built-in adapter

A test that compares the text of a query proves little: the text can look right and select the wrong rows. Compare rows. Put the same data into your target and into a database, run the same conditions through your adapter and through a built-in one, and expect the same rows.

The library tests its own adapters in this way, with one table of conditions for all of them. Take these cases into yours:

- every operator that you support, alone and inside `$and` and `$or`, two levels deep
- a row with `NULL` in the field, for every operator
- `$in` and `$notin` with an empty list
- empty groups, alone and beside a condition
- text with `%`, `_`, `[` and a backslash, plain and escaped
- a condition with every field renamed by `fieldMapping`
- for a deserializer: a field outside the list, a field named `constructor`, an operator that does not exist, and a missing value
