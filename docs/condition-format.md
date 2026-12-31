# The condition format

A condition is a plain object. It can be stored as JSON, sent to another service and read back later. This page describes the objects, what each part means in every adapter, and what the library refuses.

Read it when you store conditions, such as a saved filter, when you write them by hand, or before you write an [adapter of your own](custom-adapters.md). To build conditions in code you only need [Build conditions in code](building-conditions.md).

- [The two kinds of objects](#the-two-kinds-of-objects)
- [What a condition means](#what-a-condition-means)
- [Read a condition that comes from outside](#read-a-condition-that-comes-from-outside)
- [What the check refuses](#what-the-check-refuses)
- [Values a condition cannot hold](#values-a-condition-cannot-hold)
- [What JSON does to the values](#what-json-does-to-the-values)
- [Conditions stored by an older version](#conditions-stored-by-an-older-version)

## The two kinds of objects

**An item** compares one field with a value. It has a `field`, an operator `op` and a `value`. The operators `$isnull` and `$notnull` have no `value`.

```json
{ "field": "status", "op": "$eq", "value": "active" }
```

**A group** joins items and other groups. It has exactly one key, `$and` or `$or`, with a list:

```json
{
  "$and": [
    { "field": "status", "op": "$eq", "value": "active" },
    {
      "$or": [
        { "field": "age", "op": "$lt", "value": 18 },
        { "field": "deletedAt", "op": "$isnull" }
      ]
    }
  ]
}
```

In TypeScript these are the types `ConditionItem`, `ConditionGroup` and `Condition`, which is one of the two. `isConditionGroup(condition)` tells them apart.

The operators are `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$notin`, `$between`, `$notbetween`, `$like`, `$notlike`, `$ilike`, `$notilike`, `$isnull` and `$notnull`. `$nin` is a second name for `$notin`. The table in [Operators](building-conditions.md#operators) says which value each one takes.

## What a condition means

These rules hold through every adapter and on every database, except where the last one says otherwise. One table of conditions tests them. Each condition runs through Knex and Kysely on PostgreSQL, MySQL, SQL Server and SQLite, and through MikroORM on the first three, and the selected rows are compared.

- **`$and`** selects a row when all parts select it, **`$or`** when at least one does.
- **An empty group limits nothing.** `{ "$or": [] }` does not mean "no row". At any depth an empty group is left out, and a condition that holds only empty groups selects every row.
- **`$eq` with `null` means `IS NULL`,** and `$ne` with `null` means `IS NOT NULL`. In SQL, `= NULL` would match no row. This is the meaning of a condition that exists, as data. The builder does not write such an item: its calls refuse `null`, and `isNull()` writes `$isnull`.
- **`$in` with an empty list selects no row. `$notin` with an empty list selects every row.**
- **A row whose field is `NULL`** is selected by `$isnull`, by `$eq` with `null`, and by `$notin` with an empty list, which selects every row. The other operators leave it out, also `$ne`, `$notin` with values in its list, `$notbetween` and the negated patterns.
- **`$between` includes both ends.** `$notbetween` selects what is less than the first value or greater than the second.
- **In a pattern, `%` stands for any characters and `_` for one.** A backslash before `%`, `_`, `[` or another backslash makes that character literal. Escape a `[` always: without the backslash it starts a set of characters on SQL Server, and is an ordinary character elsewhere. `escapeLikeValue()` adds these backslashes to a text. A single backslash at the end of a pattern, which has nothing left to escape, means a backslash.
- **Letter case in text follows the database,** also with `$eq`. `$ilike` and `$notilike` are `ILIKE` on PostgreSQL and `LIKE` elsewhere. [What differs between the databases](adapters.md#what-differs-between-the-databases) lists this and the few other places where the same condition can give another result on another database.

## Read a condition that comes from outside

A condition that was stored, or that another service sent, is data. Read it with `ConditionBuilder.from()` before you use it:

```typescript
import { ConditionBuilder } from '@cleverjs/condition-builder'

const stored = '{ "$and": [{ "field": "status", "op": "EQ", "value": "active" }] }'

const condition = ConditionBuilder.from(JSON.parse(stored)).build()
// { field: 'status', op: '$eq', value: 'active' }
```

`from()` does three things:

1. It copies the object, so the original is never changed.
2. It writes every operator in its standard form: `EQ`, `eq` and `$EQ` become `$eq`.
3. It checks the whole tree and throws a `ConditionInputError` for the first fault. The message names the place and the field: `condition.$and[0] (field 'age'): $gt requires a comparable value (string|number|Date)`.

It returns a builder, so you can add conditions of your own before `build()`.

`validateCondition(value)` runs only the check of step 3. It throws the same errors and changes nothing, so it refuses `EQ`. `validateConditionItem(value)` does the same for one item. The adapters for Knex, Kysely and MikroORM run this check too, in `serialize()`, so a faulty condition never reaches a query. They do not rewrite operators.

> [!WARNING]
> The check looks at the shape of a condition. It does not know which fields a client may use, and it does not compare a value with the type of its column. A condition from a browser can name any column of the table, and it can carry a number for a column of text. If clients send conditions in this format, compare every field name with your own list, and check that every value has the type of its column, before you use the condition.

Two functions do this for one item. `resolveField()` compares a name with your list, and throws a `ConditionInputError` for a name that the list does not have. `resolveValue()` gives a value the type that you name for its field, and turns a number or a boolean into text where you name none:

```typescript
import { type Condition, ConditionBuilder, type IDeserializationOptions, isConditionGroup, resolveField, resolveValue } from '@cleverjs/condition-builder'

function readFromClient(condition: Condition, options: IDeserializationOptions): Condition {
  if (isConditionGroup(condition)) {
    const read = (children: Condition[]): Condition[] => children.map((child) => readFromClient(child, options))

    return condition.$and ? { $and: read(condition.$and) } : { $or: read(condition.$or ?? []) }
  }
  const value = resolveValue(condition.field, 'value' in condition ? condition.value : undefined, options)

  return { ...condition, field: resolveField(condition.field, options.fields), value } as Condition
}

const sent = ConditionBuilder.from(JSON.parse(requestBody)).build()
const condition = ConditionBuilder.from(readFromClient(sent, { fields: ['name', 'status', 'age'], types: { age: 'integer' } })).build()
```

The first `from()` checks the shape, so that the function walks a tree that is no deeper than 50 levels. The second one checks the values that the function returned.

For a filter from a browser, use the [Kendo filter adapter](client-filters.md) where you can. It demands such a list, it can rename the fields, and it [gives every value a type that the server chose](client-filters.md#give-a-value-its-type).

**No condition at all is an error.** `from()` throws a `ConditionInputError` for `undefined`, `null`, `''`, `0` and `false`, as `validateCondition()` and `serialize()` do. An empty condition selects every row, so a value that is missing or misspelled, as in `from(body.conditon)`, must not turn into one. Where "no condition" is a real case, say so in the code: `stored ? ConditionBuilder.from(stored) : ConditionBuilder.create()`.

## What the check refuses

`from()`, `addCondition()`, `validateCondition()` and `serialize()` of the three SQL adapters all use one check. It refuses:

- **A value that the operator does not take.** [Operators](building-conditions.md#operators) has the list. `undefined` is refused for every operator that takes a value, and any value is refused for `$isnull` and `$notnull`.
- **A number that is not finite, and a date that is not valid:** `NaN`, `Infinity`, `-Infinity` and an invalid `Date`, also inside a list. The databases do not treat them alike, and some answer with an error. JSON would turn them into `null`.
- **A list with a hole,** such as `[1, , 2]`, as the value of an operator or as the list of a group, and a range that does not have exactly two values.
- **An operator that the format does not have.**
- **A group with both `$and` and `$or`.**
- **An object that is an item and a group at once,** such as `{ field, op, value, $or: [...] }`. Code that looks only at `field` would not see the group in it.
- **A group key that holds no list.** `{ "$and": null }` is refused. A key that holds `undefined` counts as absent, so `{ $and: undefined }` is read as an item without a field, and is refused too. This is on purpose: a forgotten list must not turn into "every row". For "no limit", write `{ "$and": [] }`.
- **A field name that is empty, starts with `$`, contains `*` or `?`, or is `__proto__`.** A query library or a driver would read such a name as something else: [Library workarounds](library-workarounds.md#names-that-a-library-reads-in-its-own-way) says how. A column whose name starts with `$` or contains `*` is reached through [`fieldMapping`](adapters.md#when-the-columns-have-other-names): give the field another name in the condition, and map it to the column. For a name with `?`, read [the limits of Knex, MikroORM 6 and the package `mysql`](library-workarounds.md#names-that-a-library-reads-in-its-own-way) first.
- **More than 50 levels of groups.** `from()` takes one level less when the outermost group is an `$or`, because it puts that group into an `$and` of its own.

A key that the format does not know, such as a note of your own inside an item, is not refused. `from()` keeps it, and the adapters ignore it.

The calls of the builder refuse two things more, because in code they are nearly always a mistake:

- **An empty list in `in([])`.** As data, `{ "op": "$in", "value": [] }` is accepted, because a filter from a user can have an empty selection.
- **`null` in `eq(null)`, `ne(null)` and the object form.** A value that was forgotten looks the same as a wish for `IS NULL`. As data, `{ "op": "$eq", "value": null }` is accepted, because stored conditions hold it. [Test for NULL](building-conditions.md#test-for-null) says what to write in code.

## Values a condition cannot hold

A condition must mean the same in every adapter and after a trip through JSON. So it holds only text, numbers, booleans, dates and `null`, and lists of text or numbers. For everything else there is another way to write it:

| You have | Write instead |
|---|---|
| a `bigint` | text: `String(value)` |
| `NaN`, an infinity, an invalid `Date` | nothing. Check the number with `Number.isFinite()`, or the date with `Number.isFinite(date.getTime())`, before you build the condition |
| `null` in a list for `$in` | an `$or` group of the `$in` without it and an `$isnull` |
| `null` in a list for `$notin` | the list without it. A row with `NULL` is not selected in either case |
| booleans or dates in a list for `$in` | an `$or` group with one `$eq` for each value |
| booleans or dates in a list for `$notin` | an `$and` group with one `$ne` for each value |
| a list that can be empty | keep `$in` with the empty list. An empty `$or` group would select every row |
| a boolean with `$gt`, `$lt` or in a range | `$eq` |
| a number with `$like` | text: `String(value)` |
| an open range, with `null` as one end | `$gte` or `$lte` |
| `undefined` | no item at all, or `$isnull` |
| an entity of an ORM | its id |
| an object of a custom MikroORM type | the value as the database stores it |
| a `Buffer`, an expression or a subquery of a query builder, an object for a JSON column | put it into the query, next to the adapter: see [What goes into the query and not into the condition](adapters.md#what-goes-into-the-query-and-not-into-the-condition) |

These replacements were run through Knex, Kysely and MikroORM on PostgreSQL, MySQL and SQL Server, and through Knex and Kysely on SQLite. One of these places fails: [Kysely on SQLite cannot send a boolean or a `Date`](library-workarounds.md#kysely-on-sqlite-cannot-send-a-boolean-or-a-date).

## What JSON does to the values

`JSON.stringify()` changes one kind of value, and `from()` cannot know what it was:

- **A `Date` becomes text** in ISO form, such as `"2026-01-01T12:30:00.000Z"`, and stays text after `JSON.parse()`. Turn it back into a `Date` yourself if your database needs one.

Every other value of a condition comes back as it went in. `NaN`, an infinity and an invalid `Date` would become `null`, which means `IS NULL` after `$eq`. That is one reason why the check refuses them.

## Conditions stored by an older version

A stored condition is read by the version that runs today. What to expect:

- **Read stored conditions through `from()`.** It accepts operators in the old spellings. An adapter alone refuses them.
- **A condition that the builder or the Kendo adapter of version 2 made passes the check of version 3,** unless a field has one of the [names that are refused](#what-the-check-refuses), or the groups are nested deeper than 50 levels. A condition that was written by hand can hold a value that is refused now: see [Values a condition cannot hold](#values-a-condition-cannot-hold).
- **A condition that version 2 made from a client's filter keeps the type that the client chose,** also a number for a column of text. It passes the check, and `from()` reads it as it is. [Check the conditions that are stored](upgrading-to-3.0.md#check-the-conditions-that-are-stored) says what to do.
- **`$eq` with `null` is `IS NULL` since 2.0.0.** In 1.x it compared with `NULL` and matched no row. A condition stored by 1.x with such an item selects rows now.
- **A pattern that was escaped before 3.0.0 has no backslash before `[`.** On SQL Server the bracket still starts a set of characters, so a search for `[a]` finds every text with an `a`. Build such a pattern again from the text of the user.
- **A condition that version 2 stored can hold `null` where the code had `NaN`, an infinity or an invalid date.** JSON wrote them so, and with `$eq` such an item means `IS NULL`. Version 3 refuses these values before they can be stored.
- **A stored condition is not built again.** Version 2.0.1 corrected what the builder writes for `{ $gte, $lte }` on one field inside `orGroup()`. A condition that 2.0.0 wrote and stored keeps its old form, and selects what it selected then.

[Upgrading to 3.0](upgrading-to-3.0.md) lists what else changed.
