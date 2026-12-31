# Filters from a client

A grid in the browser lets the user filter the rows, and sends the filter to the server. The server has to turn it into a query. A filter is input from outside, and four things go wrong when it is passed on as it is:

- **The client names the column.** A filter "`passwordHash` starts with `a`" answers with rows or without them, also when the response never shows that column. Letter by letter, a caller reads a hidden value this way.
- **The client chooses `or`.** If the server puts its own condition, such as "only the rows of this customer", beside the client's tests, a filter with `or` gets around it.
- **The text of the user is read as a pattern.** A search for `100%` finds every text with `100` in it.
- **The filter is as large as the client likes.** A thousand levels or a hundred thousand values reach the database.

`KendoFilterAdapter` reads such a filter and turns it into a [condition](condition-format.md). It demands the list of fields that the client may use, it keeps the server's own conditions outside the client's `or`, and it escapes the text. It takes limits for the size. This page shows how to use it safely.

The adapter reads the filter format of [Kendo UI](https://www.telerik.com/kendo-ui), a set of UI components whose grid sends its filter as an object: `{ field, operator, value }` for one test, and `{ logic: 'and' | 'or', filters: [...] }` for a group of them. For another format, write a [deserializer of your own](custom-adapters.md#a-deserializer).

- [The call](#the-call)
- [Say which fields a client may use](#say-which-fields-a-client-may-use)
- [Check the field of a sort with the same list](#check-the-field-of-a-sort-with-the-same-list)
- [Add the server's own condition](#add-the-servers-own-condition)
- [Answer a bad filter with a 400](#answer-a-bad-filter-with-a-400)
- [Limit the size of a filter](#limit-the-size-of-a-filter)
- [The Kendo operators](#the-kendo-operators)
- [What counts as a group](#what-counts-as-a-group)
- [Use the real adapter in tests](#use-the-real-adapter-in-tests)

## The call

Most services have many lists and one way to filter them. So write one function, and let each route pass its own fields:

```typescript
import { type AllowedFields, type Condition, ConditionBuilder, KendoFilterAdapter, type KendoFilter } from '@cleverjs/condition-builder'

const kendo = new KendoFilterAdapter()

function toCondition(filter: KendoFilter | undefined, fields: AllowedFields, tenantId: number): Condition {
  const builder = filter ? kendo.deserialize(filter, { fields, maxDepth: 5, maxValues: 500 }) : ConditionBuilder.create()

  return builder.where('tenantId').eq(tenantId).build()
}
```

A route calls it with the names of its own grid:

```typescript
const USER_FIELDS = ['name', 'status', { EntryId: 'id' }]

const condition = toCondition(body.filter, USER_FIELDS, session.tenantId)
```

`deserialize()` returns a [builder](building-conditions.md), not a condition. So the function can add the condition of the server before `build()`. Here that is `tenantId`, which stands for whatever limits the rows of this caller. `eq()` throws when that value is `undefined` or `null`, so a tenant that is missing stops the request and does not select the rows without a tenant. The result goes to an [adapter](adapters.md), which writes the query.

The adapter has no settings and keeps nothing between calls. One instance serves the whole service.

The sections below explain each part of this function.

## Say which fields a client may use

`deserialize()` does not work without the option `fields`. It names the fields that this client may filter by on this route. A filter with another field is refused, before anything reaches the database.

| `fields` | The client may send |
|---|---|
| `['name', 'status']` | `name` and `status` |
| `['name', { EntryId: 'id' }]` | `name`, and `EntryId`, which becomes `id` in the condition |
| `{ EntryId: 'id', Name: 'name' }` | `EntryId` and `Name`. Each becomes the name on the right |
| `new Set(['name', 'status'])` | `name` and `status` |
| `['*', { EntryId: 'id' }]` | any name. `EntryId` becomes `id`, the others stay as they are |
| `'*'` | any name |

- **The names in the list are the names that the client sends.** With `{ EntryId: 'id' }` the client sends `EntryId`. It may not send `id`, unless the list names `id` too: `['id', { EntryId: 'id' }]`.
- **The names are compared exactly,** letter case included.
- **A field that is not allowed throws a `ConditionInputError`.** Its message names the field as the client sent it. It does not show the list, and it never shows the name on the right side of a map.
- **An empty list allows no field.** A filter without tests, such as `{ logic: 'and', filters: [] }`, still passes.
- **The list belongs to one call.** A route for administrators passes a longer list than a route for everybody.

A mistake in the list is a mistake in your code. It throws a plain `Error` on every call, also for an empty filter, so that the first request shows it:

- `fields` is missing or has another type.
- `fieldMapping` is passed. It is an option of `serialize()` only. For `deserialize()`, a map of names belongs into `fields`, and the message says so.
- A name is one that no condition may hold, on either side of a map: it starts with `$`, contains `*` or `?`, or is `__proto__`.
- One name of the client has two different targets, as in `['id', { id: 'entry_id' }]`. The same entry twice is accepted, because lists are often put together from parts.

> [!WARNING]
> `'*'` switches the check off. Use it only where the caller may know every column that the query reaches, such as an export for staff. Never write it in a function that many routes share: the code compiles, the tests stay green, and every one of these routes lets the client name any column.

Three more things to know about `'*'`:

- It is read only from your list. A client that sends a field named `*` is refused.
- Some names are refused also with `'*'`: a name that starts with `$`, contains `*` or `?`, or is `__proto__`. A query library or a driver would read them as something else, and on MySQL with an older driver a `?` in a name lets a client write SQL. [Library workarounds](library-workarounds.md#names-that-a-library-reads-in-its-own-way) has the details.
- With Knex and Kysely a field can be `table.column`. With `'*'` a client can therefore name a column of every table that the query joins. A name that the query library or the database refuses, such as one with three dots through Kysely, fails there, which is a 500.

Do not build the list from the request, for example from the columns that the client asks to see. A list that the client writes is no list.

**What the list does not do.** It limits names, nothing else:

- **Values are not limited.** The adapter passes a value on as the client sent it: text stays text, also for a column of numbers or dates. A filter `EntryId eq 'abc'` passes, and the database decides what happens. PostgreSQL and SQL Server refuse the query, which reaches the client as a 500. MySQL reads such a text as 0 and selects the rows with 0. `isempty` compares with the empty text, which MySQL and SQL Server read as 0. So where a field takes only numbers or dates, check the values of the filter before `deserialize()`, and answer 400 yourself.
- **Rows are not limited.** A client may filter by `status` and still must see only its own rows. That is the job of [the server's own condition](#add-the-servers-own-condition).
- **The sort and the columns of the response are other parts of the request.** For the sort, see the next section.

## Check the field of a sort with the same list

The order of the rows gives a hidden value away as a filter does. So the field of a sort needs the same check. `resolveField()` makes it with the list that `deserialize()` takes:

```typescript
import { resolveField } from '@cleverjs/condition-builder'

const column = resolveField(sort.field, USER_FIELDS)
// 'EntryId' gives 'id', 'name' gives 'name', and 'passwordHash' throws a ConditionInputError
```

It returns the name for the query, and it throws as `deserialize()` does. It only checks the name: sorting stays your own code. With `'*'` it returns nearly any text, so give the result to the query builder as a name, and never write it into raw SQL. That includes the direction. Take it from a fixed set, such as `asc` and `desc`, and never put text of the client into the query.

A field that may be sorted but not filtered is added for this call only:

```typescript
const column = resolveField(sort.field, [...USER_FIELDS, 'lastLogin'])
```

## Add the server's own condition

Add what the server demands after `deserialize()`, with `where()` on the builder that it returns:

```typescript
const condition = kendo
  .deserialize(filter, { fields: USER_FIELDS })
  .where('tenantId').eq(tenantId)
  .where('deletedAt').isNull()
  .build()
```

Every `where()` here narrows the result. This holds also when the client's filter is an `or` group. The client's part stays in a group of its own:

```typescript
const filter: KendoFilter = {
  logic: 'or',
  filters: [
    { field: 'status', operator: 'eq', value: 'active' },
    { field: 'status', operator: 'eq', value: 'blocked' },
  ],
}

const condition = kendo.deserialize(filter, { fields: ['status'] }).where('tenantId').eq(7).build()
// { $and: [
//   { $or: [{ field: 'status', ... }, { field: 'status', ... }] },
//   { field: 'tenantId', op: '$eq', value: 7 },
// ] }
```

Do not add the server's condition by putting one more item into the client's filter before the call. Then it stands inside the client's group, and it must be in the list of fields, where the client could use it too.

> [!WARNING]
> Add your own condition with a call of the builder, as above, and not as data. `eq(tenantId)` throws when the value is `undefined` or `null`. `addCondition({ field: 'tenantId', op: '$eq', value: tenantId })` reads data, and in data `null` means `IS NULL`: with a `tenantId` that is `null`, the query selects the rows that belong to no tenant, without any error. A boolean and an empty text pass both ways, so check the value first when its type is not certain, for example `typeof tenantId === 'number'`.

## Answer a bad filter with a 400

A filter can be wrong for two reasons, and they need different answers. The client sent something that is not allowed: that is a 400. Or the code calls the library wrongly: that is a fault of the server, and the client cannot repair it.

The library has a class for wrong data, `ConditionInputError`, and the package exports it. The class says that data is wrong. Whose data it is depends on where the error comes from. Around the reading of a request it is the data of the client:

```typescript
import { type Condition, ConditionInputError } from '@cleverjs/condition-builder'

let condition: Condition
try {
  condition = toCondition(body.filter, USER_FIELDS, session.tenantId)
} catch (error) {
  if (error instanceof ConditionInputError) {
    response.status(400).json({ message: error.message })
    return
  }
  throw error
}

response.json(await findUsers(condition))
```

Only the reading of the request stands in the `try`. `serialize()` throws a `ConditionInputError` too, but there the wrong data is a condition that the service wrote itself. That is a bug of the service. So the query stays outside the `try`, and such an error is a 500.

| The filter | Thrown |
|---|---|
| has a field that is not in the list, or a field name that no condition may hold | `ConditionInputError` |
| has an operator that does not exist, or a value that the operator does not take | `ConditionInputError` |
| is not an object, or its groups are built wrongly | `ConditionInputError` |
| is larger than `maxDepth` or `maxValues` allow | `ConditionInputError` |
| is fine, but `fields` is missing or wrong, `fieldMapping` is passed, or a limit is not a number in its range | `Error` |

The message that `deserialize()` and `resolveField()` give names a field only as the client sent it, so you can pass it on. It repeats the client's field, operator and text at full length: escape it where you show it as HTML. `ConditionInputError` extends `Error`, and its `name` is `'ConditionInputError'`.

Do not turn every error of this function into a 400. A forgotten list would then look like a mistake of the user, and nobody would repair it.

The same holds for the condition that the function adds itself. `.where('tenantId').eq(tenantId)` is a call in your code, and every such call of the builder throws a plain `Error`, for example when `tenantId` is `undefined` or `null`. A missing tenant is a bug of the service. As a 400 it would look like a mistake of the user, nobody would search for it, and its text would show the client a name of your own. So what reads data throws `ConditionInputError`, and what you write in code throws `Error`.

One case is an `Error` although the text of the client causes it. The MikroORM adapter cannot write an escaped pattern for SQLite, so with `dialect: 'sqlite'` it throws for a text filter whose text holds `%`, `_`, `[` or a backslash. See [Text search through MikroORM](adapters.md#text-search-through-mikroorm).

> [!WARNING]
> An error of the database does not come from this library. The query library throws it when the query runs. Write its full text to the log, and answer the client without it: the text can hold a value of a row, also of another tenant. SQL Server writes such a text when a filter compares a column of text with a number.

## Limit the size of a filter

Two options of `deserialize()` limit what a client can send. Both are checked while the filter is read, and a larger filter throws a `ConditionInputError`.

**`maxDepth`** is the number of groups that may lie inside each other. A filter without a group has no level:

```text
{ field, operator, value }                                        no level
{ logic, filters: [{ field, ... }, { field, ... }] }              1 level
{ logic, filters: [{ field, ... }, { logic, filters: [...] }] }   2 levels
```

It is 50 when you do not set it, and it cannot be higher. At 50, a filter whose outer group is an `or` may have 49 levels, because the builder puts such a group into an AND of its own. Below 50 this costs nothing: with `maxDepth: 5`, a filter with an outer `or` may have five levels too. A grid seldom needs more than a few.

**`maxValues`** is the number of values that the filter compares with. Every test counts at least one, also a test without a value, such as `isnull`. An `in` list counts one for each of its values, and one when it is empty. So a filter of ten thousand tests cannot pass a limit by having no values. There is no limit when you do not set it.

Each value becomes a parameter of the query, and a database takes only so many. SQL Server allows 2100 in a query, and its driver uses two of them itself, so 2098 are left. PostgreSQL allows 65535. Two things make the real number larger than `maxValues`:

- With Knex and Kysely a text filter, such as `contains`, sends two parameters: the pattern and the escape character. On SQL Server, 1049 of them fill a query.
- Your own query and your own conditions add theirs.

So for SQL Server, choose `maxValues` below 1000 if the filter can consist of text filters only.

A limit that is not a whole number in its range, such as `maxDepth: 0`, throws a plain `Error`.

## The Kendo operators

The operator names are read without regard to letter case.

| Kendo operator | Becomes | Value |
|---|---|---|
| `eq` | `$eq`. With `null`: `$isnull` | text, number, boolean, `null` |
| `neq` | `$ne`. With `null`: `$notnull` | text, number, boolean, `null` |
| `gt`, `gte`, `lt`, `lte` | `$gt`, `$gte`, `$lt`, `$lte` | text, number |
| `in` | `$in` | a list of text or numbers, which may be empty |
| `contains` | `$ilike` with `%text%` | text, number, boolean |
| `doesnotcontain` | `$notilike` with `%text%` | the same |
| `startswith` | `$ilike` with `text%` | the same |
| `doesnotstartwith` | `$notilike` with `text%` | the same |
| `endswith` | `$ilike` with `%text` | the same |
| `doesnotendwith` | `$notilike` with `%text` | the same |
| `isnull`, `isnotnull` | `$isnull`, `$notnull` | none |
| `isempty`, `isnotempty` | `$eq ''`, `$ne ''` | none |
| `isnullorempty` | `$isnull` or `$eq ''` | none |
| `isnotnullorempty` | `$notnull` and `$ne ''` | none |

- **A value that the operator does not take throws.** A missing value, an object, and a list for any operator but `in` are refused. `null` is a value only for `eq` and `neq`.
- **An empty text is a value.** `contains` with `''` finds every row whose field is not `NULL`.
- **The text of a text filter is escaped.** `%`, `_`, `[` and the backslash in it are searched as they are. `contains` with `100%` becomes the pattern `%100\%%`.
- **Text filters ignore letter case on PostgreSQL.** On other databases the column decides. The `ignoreCase` of a Kendo filter is not read. With the MikroORM adapter there are more limits. Both are in [Text search](adapters.md#text-search).
- **An `in` with an empty list finds no row.**

## What counts as a group

- **A filter with `logic` and `filters` is a group.** `logic` must be `'and'` or `'or'`, and `filters` a list.
- **A filter with `field` or `operator` is one test.** If it has only one of `logic` and `filters` beside them, that one is ignored.
- **A filter with `field` or `operator` and also both `logic` and `filters` is refused.** Code that looks only at `field` would not see the group in it.
- **A member that holds `null` or `undefined` counts as absent.** So a test with `logic: null` and `filters: null` beside its field is an ordinary test.
- **An empty group limits nothing.** `{ logic: 'and', filters: [] }` gives a condition that selects every row, before your own conditions are added.

## Use the real adapter in tests

The adapter is plain code: it needs no database and no network. So do not replace it with a mock in the unit tests of a service. A mock that returns an empty builder hides exactly the faults that matter here: a forgotten `fields`, a field that is missing in the list, and a filter that should be refused.

With the real adapter, a test can prove the list:

```typescript
it('refuses a field outside the list', () => {
  const filter: KendoFilter = { field: 'passwordHash', operator: 'startswith', value: 'a' }

  expect(() => toCondition(filter, USER_FIELDS, 7)).toThrow(ConditionInputError)
})

it('keeps the tenant outside an or of the client', () => {
  const filter: KendoFilter = { logic: 'or', filters: [{ field: 'name', operator: 'eq', value: 'Ann' }, { field: 'EntryId', operator: 'eq', value: 1 }] }

  expect(toCondition(filter, USER_FIELDS, 7)).toEqual({
    $and: [
      { $or: [{ field: 'name', op: '$eq', value: 'Ann' }, { field: 'id', op: '$eq', value: 1 }] },
      { field: 'tenantId', op: '$eq', value: 7 },
    ],
  })
})
```
