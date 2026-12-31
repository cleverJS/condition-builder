# Upgrading to 3.0

A service that uses the adapters does not compile against 3.0: three constructors and `deserialize()` need a new argument. That part is easy: the compiler shows the places in TypeScript, and the start of the service shows the others. The rest shows only when a request comes. Some conditions that 2.x accepted throw now, and some text filters select other rows, because they selected the wrong ones before.

This page takes you through the upgrade in the order in which the faults show. It is written for 2.0.1. If you come from 2.0.0 or from 1.x, read [Coming from 2.0.0 or 1.x](#coming-from-200-or-1x) as well.

**Security: do not put this upgrade off.** Version 2.x leaves two things open, and 3.0 closes both:

- **A client can filter by any column,** also by one that the response never shows, and read its value from the rows that come back. Every service that gives a client's filter to `deserialize()` without checking its field names first is affected. [Step 3](#give-deserialize-the-list-of-fields) closes it. Until the upgrade, compare every field name of the filter with a list before the call.
- **On MySQL, a client can write SQL,** when the service uses the driver `mysql`, or `mysql2` before 3.17, with the Knex or Kysely adapter. These drivers fill a `?` also inside a quoted column name. A filter on a field such as `name??` then puts the client's value into the query as SQL, and can cut off the conditions that the server added. Every service on 2.x that runs with one of these drivers, and in which a client may name a field, is affected. Version 3.0 refuses a field name with a `?`. Until the upgrade, raise `mysql2` to 3.17 or later, or refuse such names before the library gets them.

1. [Raise what the library needs](#raise-what-the-library-needs)
2. [Name the database in every adapter](#name-the-database-in-every-adapter)
3. [Give `deserialize()` the list of fields](#give-deserialize-the-list-of-fields)
4. [Replace `null` in calls of the builder](#replace-null-in-calls-of-the-builder)
5. [Find the conditions that are refused now](#find-the-conditions-that-are-refused-now)
6. [Check the conditions that are stored](#check-the-conditions-that-are-stored)
7. [Check how the service handles errors](#check-how-the-service-handles-errors)
8. [Remove your own escaping of `[`](#remove-your-own-escaping-of-)
9. [Know which text filters select other rows](#know-which-text-filters-select-other-rows)
10. [Adapters of your own](#adapters-of-your-own)
11. [See that it worked](#see-that-it-worked)

## Raise what the library needs

- **Node.js 22.17 or later.** Version 2 allowed Node.js 18. The package manager warns on an older version, or refuses the install if it is strict.
- **Every package that stands between your service and this library.** A repository library or a framework module can create the adapters for you, and it names the versions of this library that it accepts. Take a version of it that knows 3.0. With an older one, the package manager reports a peer conflict, or the application stops when it starts, with `needs the option 'dialect'`.

The versions of Knex, Kysely and MikroORM that the library accepts are the same as in 2.x.

## Name the database in every adapter

The adapters for Knex, Kysely and MikroORM need the kind of database:

```typescript
new KnexConditionAdapter({ dialect: 'postgres' }) // 'postgres' | 'mysql' | 'sqlite' | 'mssql'
```

`serialize()` and the registry are called as before. `new KendoFilterAdapter()` takes no name, because this adapter writes no query. Its `deserialize()` changes in the next step.

- **Find the places with the compiler.** `new KnexConditionAdapter()` is a type error. In JavaScript, and where a container creates the adapter without arguments, it throws when the service starts.
- **Tests on another database than production** must take the name from the configuration, as the connection does. The Knex adapter throws when its name does not fit the client of the query.
- **Two kinds of database in one service** need an adapter for each, and a registry for each.
- **Oracle through Knex is no longer supported.** There is no name for it.

The Kysely and MikroORM adapters cannot notice a wrong name. Add [one test on the real database](adapters.md#find-a-wrong-database-name-with-one-test) to each service. [Name the database](adapters.md#name-the-database) has the table of names.

## Give `deserialize()` the list of fields

`KendoFilterAdapter.deserialize()` no longer accepts every field that a filter names. It needs the option `fields`, the names that this client may filter by. Without it, a client can filter by any column of the table and read hidden values from the rows that come back.

| 2.x | 3.0 |
|---|---|
| `kendo.deserialize(filter)` | `kendo.deserialize(filter, { fields: ['name', 'status'] })` |
| `kendo.deserialize(filter, { fieldMapping: map })`, and the map names every field | `kendo.deserialize(filter, { fields: map })` |
| the same, and the map names only the fields that are renamed | `kendo.deserialize(filter, { fields: ['name', 'status', map] })` |

- **Find the places with the compiler.** The interface `IConditionDeserializer` requires the option too, so a call through the registry is reported as well. A call that still passes `fieldMapping` throws at run time and says what to write.
- **Pass the list from the route.** Most services read every filter in one shared function. Give that function a parameter for the list, and let each caller pass the names of its own grid.

> [!WARNING]
> Do not write `fields: '*'` in a function that all routes share. `'*'` allows any field. The code compiles, the tests stay green, and every route stays as open as it was in 2.x.

- **The keys of a map are the names that the client sends.** With `{ EntryId: 'id' }` a client may send `EntryId`. In 2.x it could also send `id`, because unknown names passed through. Now `id` is refused, unless you list it: `['id', { EntryId: 'id' }]`.
- **The names are compared exactly.** A client that sends `Status` for `status` gets an error now. In 2.x the name went to the database as it came.
- **A condition of the server no longer belongs into the filter.** Some code puts an item of its own, such as the customer of the caller, into the client's filter before `deserialize()`. That field would now have to be in the list, where the client can use it too. Add the condition afterwards: `kendo.deserialize(filter, { fields }).where('tenantId').eq(tenantId)`.
- **Check the field of a sort with the same list.** `resolveField(sort.field, fields)` is new for this. It returns the name for the query, or throws.

If the unit tests replace the Kendo adapter with a mock, they stay green whatever you pass. [Use the real adapter in tests](client-filters.md#use-the-real-adapter-in-tests) says why and how. [Say which fields a client may use](client-filters.md#say-which-fields-a-client-may-use) has every form of the list.

## Replace `null` in calls of the builder

In 2.x, `eq(null)` and `{ deletedAt: null }` meant `IS NULL`. Now every call of the builder throws a plain `Error` for `null` with `$eq` and `$ne`. The builder cannot tell a search for empty rows from a value that was forgotten: `.where('tenantId').eq(tenantId)` with a `tenantId` that was `null` by mistake selected the rows without a tenant, and nothing reported it.

| 2.x | Write instead |
|---|---|
| `.where('deletedAt').eq(null)`, `where('deletedAt', '$eq', null)` | `.where('deletedAt').isNull()` |
| `.where('deletedAt').ne(null)`, `where('deletedAt', '$ne', null)` | `.where('deletedAt').isNotNull()` |
| `{ deletedAt: null }`, `{ deletedAt: { $eq: null } }` | `{ deletedAt: { $isnull: true } }` |
| `{ deletedAt: { $ne: null } }` | `{ deletedAt: { $notnull: true } }` |
| `.where({ categoryId })` with a variable that is `null` on purpose, such as `string \| null` where `null` stands for "without a category" | `.where({ categoryId: categoryId ?? { $isnull: true } })` |

`??` also takes `undefined`. Use the last form only where the type of the variable has no `undefined`. Otherwise a value that was forgotten becomes `IS NULL` again. Where it can be `undefined`, write `categoryId === null ? { $isnull: true } : categoryId`, so that `undefined` reaches the builder and throws.

How to find the places:

- **Under `strict`, the compiler shows them.** The types take no `null` there, with or without a type parameter of the builder. So `tsc` reports every call whose value can be `null` by its type. Look at each report before you change it: a variable that can be `null` where the code expects a tenant is the mistake that this change is made for.
- **`{ op: '$eq', value: x }` in the object form no longer takes an `x` of the type `unknown`.** Give the value its type, or check it first.
- **A value of the type `any` passes the compiler,** for example the result of `JSON.parse()` or a row without a type. The compiler also reports nothing in JavaScript and in a project without `strictNullChecks`. There the call throws at run time. Search the code for `eq(null`, `ne(null` and `: null` inside `create(` and `where(`, and let the tests run.

Conditions that are data keep their meaning. A stored item `{ "field": "deletedAt", "op": "$eq", "value": null }` and a Kendo filter `eq` with `null` still mean `IS NULL`, through `from()`, `addCondition()` and every adapter. [Why `null` in code is an error](adr/0005-null-in-code-is-an-error.md) has the reasons.

## Find the conditions that are refused now

These show only at run time, so look for them before your users do.

**No condition at all.** `ConditionBuilder.from(undefined)` and `from(null)` gave an empty condition in 2.x, and an empty condition selects every row. So a typing error such as `from(body.conditon)` made a delete take every row. Now `from()` throws a `ConditionInputError` for `undefined`, `null`, `''`, `0` and `false`, and `create(undefined)` throws a plain `Error`. Where "no condition" is a real case, say so in the code:

```typescript
const builder = stored ? ConditionBuilder.from(stored) : ConditionBuilder.create()
```

**Mistakes in a call that 2.x passed over.** Each of these throws a plain `Error` now:

- **A forgotten operator:** `where('tenantId', operator, 7)` or `where('tenantId', operator)` with an `operator` that is `undefined`. In 2.x no condition was added.
- **A forgotten flag:** `{ deletedAt: { $isnull: flag } }` with a `flag` that is `undefined`, also for `$notnull`. In 2.x it meant `IS NULL`.
- **An operator key beside `op`:** `{ age: { op: '$gte', value: 18, $lte: 65 } }`. In 2.x `$lte` was dropped. Write `{ age: { $gte: 18, $lte: 65 } }`.
- **A wrapper or a subclass that always passes `(field, op, value)` on to `where()`.** It now throws for `where('f')`, with `Unknown operator: undefined (field 'f')`, because the builder counts the arguments. The compiler does not show this. Pass the arguments on as they came: `super.where(...args)`.

**Conditions that are written by hand.** `serialize()` now checks a condition with the rules of `ConditionBuilder.from()`. It does not rewrite an operator as `from()` does, so it refuses `EQ`. A condition from the builder, from `from()` or from the Kendo adapter passes. Search for objects with `op:` that go straight to `serialize()`, to `addCondition()` or to a repository. The most frequent cases:

| Refused now | Write instead |
|---|---|
| `null` in a list | for `$in`: an `$or` group with an `$isnull`. For `$notin`: the list without it |
| a boolean or a `Date` in a list | an `$or` group of `$eq`, or an `$and` group of `$ne` |
| a `bigint` | `String(value)` |
| `undefined` as a value | no item, or `$isnull` |
| `{ $and: undefined }` | `{ $and: [] }`, if no limit is meant |
| a hole in the list of a group, `{ $and: [a, , b] }` | the list without the hole. In 2.x it was skipped |
| `{ field, op, value, $or: [...] }` | an `$and` group of the item and the group |
| an entity as a value | its id |

[Values a condition cannot hold](condition-format.md#values-a-condition-cannot-hold) has the full table. Before, some of these selected wrong rows without an error. `$in` with `null`, for example, missed the rows that are `NULL`. So the replacement can select other rows than the old code did, and that is the correction.

**Field names.** A field that starts with `$`, contains `*` or `?`, or is `__proto__` is refused everywhere, also in `create()` and `where()`. A column whose name starts with `$` or contains `*` is reached through `fieldMapping` of `serialize()`: give the field another name in the condition, and map it to the column. A name with `?` has [a limit on MySQL](library-workarounds.md#names-that-a-library-reads-in-its-own-way).

**Deep conditions.** More than 50 levels of groups are refused at every entrance. Before, only the builder had this limit.

**Kendo filters.** Three shapes changed:

- A filter with `logic` and `filters` and also `field` or `operator` throws. In 2.x the test was dropped, and with an empty `filters` every row came back.
- A filter that is `null`, also inside `filters`, throws an error of the library.
- A test with `logic: null` and `filters: null` beside its field is accepted. In 2.x it threw.

## Check the conditions that are stored

Skip this step if the service stores no conditions. A saved filter, or a condition that waits in a queue, was written by the old version and will be read by the new one. Before the release, run each of them through `ConditionBuilder.from()`:

```typescript
for (const { id, json } of await loadStoredConditions()) {
  try {
    ConditionBuilder.from(JSON.parse(json))
  } catch (error) {
    console.log(id, (error as Error).message)
  }
}
```

- **A message about a value or about an item that is also a group:** rewrite the stored condition as the table of the last step says.
- **A message about a field name:** give the field another name in the stored condition, and map that name to the column with `fieldMapping`. A name with `?` is the exception: it has [a limit on MySQL](library-workarounds.md#names-that-a-library-reads-in-its-own-way).
- **No message for an operator in an old spelling,** such as `EQ`. `from()` accepts it and writes `$eq`, but an adapter alone refuses it. So go on reading stored conditions through `from()`, or store what `from(...).build()` returns.
- **No message for a pattern that was escaped by 2.x.** It has no backslash before `[`. [Conditions stored by an older version](condition-format.md#conditions-stored-by-an-older-version) says what that means.

## Check how the service handles errors

- **There is a class for bad input.** What reads data throws `ConditionInputError`, which the package exports and which extends `Error`: `deserialize()`, `resolveField()`, `from()`, `addCondition()`, `validateCondition()` and `serialize()`. What stands in your code throws a plain `Error`, as before: `create()`, `where()` and the methods of `where(field)`, and a missing `fields` or `dialect`. Code that tests `instanceof Error` goes on working.
- **If the service answers every error of `deserialize()` with a 400,** change that. A forgotten `fields` would otherwise reach the user as "your request is wrong". [Answer a bad filter with a 400](client-filters.md#answer-a-bad-filter-with-a-400) shows the new form. Catch the class only around the reading of the request, because `serialize()` throws it too.
- **Some messages changed.** The errors of the builder now name the field: `Value is required for operator $eq` became `condition (field 'id'): value is required for operator $eq`. `Unsupported Kendo operator: x` and `Unknown operator: x` now end with the field. Search your code and your tests for these texts.

## Remove your own escaping of `[`

`escapeLikeValue()` now also puts a backslash before `[`, which SQL Server reads as the start of a set of characters. If your code escapes `[` itself, before or after this function, remove that. With both, a search for `[a]` finds nothing.

A pattern that was stored with an older version has no backslash before `[`. See [Conditions stored by an older version](condition-format.md#conditions-stored-by-an-older-version).

## Know which text filters select other rows

These filters were wrong in 2.x. After the upgrade they return other rows, or rows at all:

- **Knex on PostgreSQL, when the Knex client is given as a class.** That is the case for a query from MikroORM 6. `$ilike` and the Kendo text filters were a case-sensitive `LIKE` there, and are `ILIKE` now.
- **Kysely and MikroORM outside PostgreSQL.** `$ilike` and `$notilike` were an SQL error. They are `LIKE` now, so Kendo text filters work on SQL Server and MySQL.
- **MikroORM with `$notlike` and `$notilike` on escaped text.** 2.0.1 threw for a `$notlike` pattern with a backslash or `[`. Now it works on PostgreSQL, MySQL and SQL Server.
- **MikroORM on SQL Server with escaped text.** Before, a search for text with `_` or `%` missed its rows there. Now the adapter writes the pattern in the form of SQL Server.
- **MikroORM on SQLite** throws for every pattern with a backslash, also for `$like`. Before, such a filter selected the wrong rows.

## Adapters of your own

- **A deserializer** must take the new required options. `IConditionDeserializer.deserialize(input, options)` has no optional second argument any more. Take each field name from `resolveField(name, options.fields)`: see [What a deserializer must keep](custom-adapters.md#what-a-deserializer-must-keep).
- **A serializer** that uses `isConditionGroup()` or `pruneEmptyGroups()` sees one change. A group key that holds `undefined` counts as absent. So `isConditionGroup({ $and: undefined })` is `false`, and `pruneEmptyGroups()` returns such an object as it is. In 2.x it was treated as an empty group and dropped.
- **Call `validateCondition()` first,** as the built-in adapters now do.

## See that it worked

1. `tsc` passes, tests included.
2. The service starts. A missing `dialect` in a place that the compiler does not see shows here.
3. The [test with `A_B`](adapters.md#find-a-wrong-database-name-with-one-test) passes on the real database.
4. A request with a filter on a field outside the list gets a 400, and a request with a listed field gets its rows.
5. In a service that runs as ES modules, `import { ConditionBuilder } from '@cleverjs/condition-builder'` works. In 2.x it failed at start with `Named export 'ConditionBuilder' not found`, and services imported the default export in its place. That detour can go.

## Coming from 2.0.0 or 1.x

**From 2.0.0.** Version 2.0.1 changed these things, and 3.0 has them too:

- **A condition that is added after `from()` or after a deserializer narrows an `$or` filter.** Before, it was joined with OR, so a client that sent `logic: 'or'` got around a condition of the server. If your code collected alternatives with `from({ $or: [] }).where(a).where(b)`, it gets AND now. Use `orGroup()`.
- **`{ $gte: 18, $lte: 65 }` on one field inside `orGroup()` is a range.** Before, the two were joined with OR and matched every row that has a value. `{ $lt: 18, $gt: 65 }` there matches nothing now. For "outside the range" use `notBetween()`.
- **Kendo text filters throw for a missing value, `null`, an object, a list and a `Date`.** Before, `contains` searched for the text `undefined` or `null`.

**From 1.x.** Version 2.0.0 changed these things:

- **`$eq` with `null` is `IS NULL`, and `$ne` with `null` is `IS NOT NULL`.** In 1.x both compared with `NULL` and matched no row.
- **Empty groups are left out.** An `orGroup()` that adds nothing no longer changes the query.
- **`from()`, the constructor and `addCondition()` check the condition** and throw at once for a faulty one.
- **`create(condition)` and `where(condition)` with a built condition throw.** Use `from()`.
- **The Kendo operators `doesnotcontain`, `doesnotstartwith` and `doesnotendwith` ignore letter case on PostgreSQL,** as `contains` does.

The [changelog](../CHANGELOG.md) has the full list for each version.
