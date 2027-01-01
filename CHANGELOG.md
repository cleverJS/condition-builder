# Changelog

This file is for developers who raise the version of `@cleverjs/condition-builder` in a service. It says what changes for the service and what to do about it. Refactoring and tests are left out; `git log` has them.

"Before" always means the previous release. An entry that is marked **Breaking** can stop code that worked.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [3.1.0] - Unreleased

A client may write field names in any letter case, where the service allows it, and a service can bring a value of a filter into the form in which its column stores it. An error for a filter no longer shows the inside of a condition. In a service that uses neither of the two, every filter gives the same condition as with 3.0.0, or is refused as before.

Two things in a service can need a change. A test that compares one of the changed error texts must expect the new one. And TypeScript that takes an `AllowedFields` apart, for example with `Array.isArray(fields)`, may no longer compile, because the type has one more form.

### Added

- **`anyCase(fields)` marks a list of fields whose names a client may write in any letter case.** Before, the names were always compared exactly, so `fields: ['firstName']` refused `FirstName`, and a service with such clients kept a check of its own. Now `anyCase(['firstName', { EntryId: 'id' }])` takes `FIRSTNAME` and `entryid`. The condition gets the name as the list writes it: `firstName` and `id`. The marked list goes where a list goes: to `deserialize()`, `resolveField()` and `resolveValue()`, so one constant serves the filter and the sort. It is read and checked when `anyCase()` is called. A list that is not marked is compared exactly, as before. The type of a marked list, `AnyCaseFields`, is exported, and `AllowedFields` includes it, so code that takes an `AllowedFields` apart must know this form too. See [Take the names in any letter case](docs/client-filters.md#take-the-names-in-any-letter-case) and [ADR 0009](docs/adr/0009-a-mark-on-the-list-for-names-in-any-letter-case.md).
- **`normalize` is an option of `deserialize()` that brings a value into the form in which its column stores it.** Before, no option changed a value: `email eq ' Ann@Example.com '` compared with that very text, and a service that stores addresses in lower case changed the filter itself before the call. Now `normalize: { email: (value) => value.trim().toLowerCase() }` gives `'ann@example.com'`. The function runs for `eq`, `neq` and each value of `in`, and only for a field without a type or with the type `'text'`. The key is the name in the condition, as in `types`. A wrong `normalize`, and a function that returns what is no text, throw a plain `Error`. `resolveValue()` does not run the function. The type of the map, `FieldNormalizers`, is exported. See [Bring a value into the form in which it is stored](docs/client-filters.md#bring-a-value-into-the-form-in-which-it-is-stored) and [ADR 0010](docs/adr/0010-a-function-brings-a-clients-value-into-its-stored-form.md).

### Changed

- **Some error texts changed.** A text of `deserialize()` that began with `condition` now names the place in the filter, and the operator as the client wrote it. Such a text is about a value that the operator does not take, or about a field name that no condition may hold. Before, it named a place inside the condition and its operator: `condition.$and[0] (field 'id'): value is required for operator $eq`. Now that is `filters[0] (field 'id'): value is required for operator 'eq'`. A test in a group of a group is `filters[1].filters[0]`, and a filter that is one test is `filter (field 'id'): …`. Every other text of `deserialize()` and of `resolveField()` is as before, such as `Kendo 'contains' filter for field 'id' requires a value (string|number|boolean)`, which writes the operator in small letters, and `Field 'x' is not allowed`. So are the texts of `from()`, the builder and `serialize()`. When a filter has several faults, another one than before can be the one that is reported. A test of a service that compares one of the changed texts must change.
- **`mysql2` is no peer package any more.** Before, it was an optional one, only to demand a version: no code of the library loads the driver. GitHub Packages does not pass the word "optional" on, so npm and pnpm installed `mysql2`, with six packages of its own, in services that have no MySQL. A service with `mysql2` still needs 3.26.7 or later, but no install reports an older one now. Look yourself, with `npm ls mysql2` or `pnpm why mysql2`. Knex, Kysely and MikroORM still arrive in a service that uses only one of them: [An optional peer package arrives as a required one](docs/library-workarounds.md#an-optional-peer-package-arrives-as-a-required-one) says what stops that. See [ADR 0008](docs/adr/0008-mysql2-is-no-peer-package.md).

## [3.0.0] - 2026-12-31

This version closes the ways in which a filter from a browser could reach more than it should. The Kendo adapter demands the list of fields that a client may use, it gives every value a type that the server chose, and every adapter checks a condition before it writes a query. The adapters are told which database they write for, so text filters work on SQL Server and MySQL through all three. Named imports work in ES modules.

**A service does not compile against this version without changes.** Follow [Upgrading to 3.0](docs/upgrading-to-3.0.md): it has the steps in the order in which the faults show.

### Security

- **Breaking: `KendoFilterAdapter.deserialize()` requires the option `fields`,** the names that the client may filter by. A filter with another field throws. Before, every field name was accepted, and a client could filter by a column that the response does not show. The old option `fieldMapping` let unknown names through. See [Say which fields a client may use](docs/client-filters.md#say-which-fields-a-client-may-use).
- **On MySQL, a field name with `?` was not safe** with the driver `mysql`, or `mysql2` before 3.17, through the Knex and Kysely adapters. Version 2.x with one of these drivers is affected wherever a client may name a field. Now such a name is refused: see the next entry. If you cannot upgrade at once, raise `mysql2`, or refuse a field name with `?` before the library gets it.
- **Breaking: a field name that starts with `$`, contains `*` or `?`, or is `__proto__` is refused** by the builder, `from()`, `addCondition()`, `validateCondition()`, the Kendo adapter, `resolveField()` and `serialize()`. Before, Knex, MikroORM and some MySQL drivers read such a name as something else, and a filter on it was not applied as written. A column that has such a name is reached through `fieldMapping` of `serialize()`. See [Names that a library reads in its own way](docs/library-workarounds.md#names-that-a-library-reads-in-its-own-way).
- **Breaking: a number or a boolean of a Kendo filter reaches the condition as text,** unless the new option `types` of `deserialize()` names the type of its field. Before, a value kept the type that the client chose. For a column of text, a number made SQL Server convert the column, and MySQL too in an `update` or a `delete`, so the answer could depend on rows that the caller may not see. On SQL Server, give a type to each numeric column that a user can filter by, `'integer'` for `int`, `'bigint'` for `bigint` and `'number'` for a column with decimal places: without it, a number that does not fit the column is an error of the database, also where 2.x returned its rows. See [Give a value its type](docs/client-filters.md#give-a-value-its-type) and [ADR 0006](docs/adr/0006-the-server-chooses-the-type-of-a-clients-value.md).
- **Breaking: the versions of MikroORM, Kysely, Knex and `mysql2` in which the known faults are fixed are demanded,** with two exceptions in line 6 of MikroORM: `@mikro-orm/core` 6.6.22 or later in line 6 and 7.2.17 or later in line 7, `kysely` 0.28.18 or later in line 0.28 and 0.29.7 or later, `knex` 3.0.1 or later, and `mysql2` 3.26.7 or later, which is a new optional peer package. Before, the ranges began at 6.0.0, 0.27.0 and 3.0.0, and the driver was not named. A service with MikroORM on MySQL must override `mysql2`, because MikroORM brings an older one. [Raise what the library needs](docs/upgrading-to-3.0.md#raise-what-the-library-needs) names the faults and the override.
- **Breaking: an object that is an item and a group at once is refused,** such as `{ field, op, value, $or: [...] }`. Before, code that looked only at `field` did not see the group, and the adapters ran it. The same holds for a Kendo filter that has `logic` or `filters` beside `field` or `operator`.
- **Breaking: a Kendo filter may compare with 2000 values,** unless `maxValues` says another number. Before, there was no limit.
- **Breaking: a text with the character NUL in a Kendo filter is refused.** Before, PostgreSQL answered it with an error, so the client got a 500, and the other databases searched for it.
- **More than 50 levels of groups are refused at every entrance.** Before, only the builder had this limit. `from()`, `deserialize()` and `serialize()` took any depth and ended in a stack overflow at about 1000 levels.
- **`resolveField(name, fields)` is new.** It checks one name against the list that `deserialize()` takes, for the field of a sort. The order of rows gives a hidden value away as a filter does.

### Added

- **`fields` takes a list, a `Set`, a map or `'*'`.** A map renames: with `['name', { EntryId: 'id' }]` the client sends `EntryId`, and the condition gets `id`. `'*'` allows any field.
- **`ConditionInputError`** is thrown by what reads data: `deserialize()`, `resolveField()`, `resolveValue()`, `from()`, `addCondition()`, `validateCondition()` and `serialize()`. A call that stands in the code of a service, such as `where('id').eq(value)`, and a missing option throw a plain `Error`, as before. So a service can answer bad input with a 400, and its own bugs stay a 500. A pattern that the MikroORM adapter cannot write is a plain `Error` too. See [Answer a bad filter with a 400](docs/client-filters.md#answer-a-bad-filter-with-a-400).
- **`maxDepth` and `maxValues`** limit the size of a client's filter. Set them in the constructor of `KendoFilterAdapter` for every call, and in `deserialize()` for one call, where they win. See [Limit the size of a filter](docs/client-filters.md#limit-the-size-of-a-filter).
- **`types`** is an option of `deserialize()` that names the type of a field: `'text'`, `'number'`, `'integer'`, `'bigint'`, `'boolean'` or `'date'`. A value that does not fit is refused, so the client gets a 400 in place of an error of the database. `'integer'` takes what a column of 32 bits holds, and `'bigint'` what a column of 64 bits holds, with every digit. `'date'` leaves a day a text and makes a `Date` of a moment with its time zone, so a filter by a moment finds the rows that the query library stored, whatever the time zone of the process. On SQL Server, Knex and Kysely [round a `Date`](docs/library-workarounds.md#a-date-goes-to-sql-server-in-steps-of-1300-of-a-second) to 1/300 of a second. With `'text'` a flag is written as the word `'true'` or `'false'`, for a column of text that keeps the words. `resolveValue()` reads one value in the same way, for a deserializer of your own.
- **The types `AllowedFields`, `SqlDialect`, `ISqlAdapterOptions`, `ISerializationOptions`, `IDeserializationOptions`, `IDeserializationLimits`, `FieldNameMapping`, `FieldType`, `FieldTypes` and `BasicValue`** are exported. `BasicValue` is `SimpleValue` without `null`.
- **The package holds its documents:** the pages of `docs/` and this file.

### Changed

- **Breaking: Node.js 22.17 or later is required.** Before, it was 18.
- **Breaking: the constructors of `KnexConditionAdapter`, `KyselyConditionAdapter` and `MikroOrmConditionAdapter` require `{ dialect }`,** one of `'postgres'`, `'mysql'`, `'sqlite'` and `'mssql'`. A missing or unknown name throws. Before, the Knex adapter read the database from its client, and the other two did not know it. See [Name the database](docs/adapters.md#name-the-database).
- **Breaking: the Knex adapter throws when its `dialect` does not fit the Knex client of the query.** It cannot check a client that it does not know, such as `oracledb`.
- **Breaking: Oracle through Knex is no longer supported.** There is no name for it.
- **Breaking: `null` in a call of the builder throws.** `.eq(null)`, `.ne(null)`, `{ field: null }`, `{ field: { $eq: null } }` and `where(field, '$eq', null)` throw a plain `Error`, and the types take no value that can be `null`. Before, they meant `IS NULL` and `IS NOT NULL`, so a value that was `null` by mistake, such as a tenant, selected the rows without one. Write `isNull()` and `isNotNull()`, or `{ field: { $isnull: true } }`. A condition that is data keeps its meaning: `{ field, op: '$eq', value: null }` is still `IS NULL` through `from()`, `addCondition()`, the adapters and a Kendo filter. See [Replace `null` in calls of the builder](docs/upgrading-to-3.0.md#replace-null-in-calls-of-the-builder).
- **Breaking: `ConditionBuilder.from()` throws for a missing condition.** `from(undefined)`, `from(null)`, `from('')`, `from(0)` and `from(false)` throw a `ConditionInputError`, and so does `new ConditionBuilder()` with such an argument. `create(undefined)` throws a plain `Error`. Before, all of them gave an empty condition, which selects every row: a typing error such as `from(body.conditon)` made a delete take every row. `create()` and `new ConditionBuilder()` without an argument still start an empty builder. Where "no condition" is a real case, write `stored ? ConditionBuilder.from(stored) : ConditionBuilder.create()`.
- **Breaking: a forgotten operator throws, and so does a forgotten flag in the object form.** `where('tenantId', undefined, 7)`, `where('tenantId', undefined)` and `{ deletedAt: { $isnull: undefined } }`, also with `$notnull`, throw a plain `Error`. Before, the first two added no condition, and the last meant `IS NULL`. `where('deletedAt', '$isnull', undefined)` does not throw and still means `IS NULL`. A wrapper that always passes `(field, op, value)` on to `where()` now throws for `where('f')`: pass the arguments on as they came.
- **Breaking: an operator key beside `op` throws:** `{ age: { op: '$gte', value: 18, $lte: 65 } }`. Before, `$lte` was dropped without an error.
- **Breaking: a hole in the list of a group, `{ $and: [a, , b] }`, is refused.** Before, it was skipped.
- **Breaking: `serialize()` of the three adapters checks the condition** with the rules of `ConditionBuilder.from()`, and throws a `ConditionInputError` for a faulty one. Before, the adapters wrote what they got. A value that the operator does not take reached the query: `null` in a list, `undefined`, a `bigint`, an object. Some of these selected wrong rows without an error. A condition from the builder, from `from()` or from the Kendo adapter passes. See [Values a condition cannot hold](docs/condition-format.md#values-a-condition-cannot-hold).
- **Breaking: `fieldMapping` is gone from `deserialize()`.** Pass the map as `fields`. A call that still passes it throws and says so. `serialize()` keeps its `fieldMapping`.
- **Breaking: `IConditionDeserializer.deserialize()` requires its second argument.** A deserializer of your own must take it.
- **Breaking: `{ $and: undefined }` and `{ $or: undefined }` are refused.** A group key that holds `undefined` counts as absent, so that a forgotten list never means "every row". `isConditionGroup()` answers `false` for such an object, and `pruneEmptyGroups()` returns it as it is. Before, both took it for an empty group, and `serialize()` did too: its query had no limit. `from()` and `addCondition()` threw already. Write `{ $and: [] }` for "no limit".
- **Breaking: a list with a hole, such as `[1, , 2]`, is refused,** also by `from()`.
- **Breaking: `NaN`, an infinity and an invalid `Date` are refused** at every entrance, also in a list and in a Kendo text filter. Before, each database treated them in its own way, and JSON turned them into `null`, which means `IS NULL`.
- **Breaking: `escapeLikeValue()` also escapes `[`,** which SQL Server reads as the start of a set of characters. If your code escapes `[` itself, remove that. With both, a search for `[a]` finds nothing.
- **The SQL text for SQL Server changed.** For `'mssql'`, the Knex and Kysely adapters write the escape character of a pattern into the query: `LIKE ? ESCAPE '\'`. Before, it was a second parameter, and SQL Server takes only 2100 of them, so a filter with more than about 1050 text tests failed. The rows are the same. A test of a service that compares the whole SQL text or the list of its values must change.
- **The errors of `from()`, `addCondition()`, `validateCondition()` and `deserialize()` are `ConditionInputError`.** The class extends `Error`, so a test on `Error` goes on working.
- **Some error texts changed.** The errors of the builder name the field: `Value is required for operator $eq` is now `condition (field 'id'): value is required for operator $eq`. `Unsupported Kendo operator: x` and `Unknown operator: x` end with the field. `Unsupported operator: EQ` of an adapter is now `condition (field 'a'): unknown operator 'EQ' (string)`. A text of the client that an error repeats is cut after 1000 characters, and the message then gives its length.
- **A Kendo test with `logic: null` and `filters: null` beside its field is read as a test.** Before, it threw.
- **The license is MIT.** `package.json` said "Commercial" before.

### Fixed

- **Named imports work in a native ES module.** Before, `import { ConditionBuilder } from '@cleverjs/condition-builder'` failed when the service started, with `Named export 'ConditionBuilder' not found`.
- **Kendo text filters work on SQL Server and MySQL through Kysely and MikroORM.** `$ilike` and `$notilike` are written as `LIKE` outside PostgreSQL. Before, they were an SQL error there.
- **`$ilike` through Knex is `ILIKE` on PostgreSQL also when the Knex client is given as a class,** as in a query from MikroORM 6. Before, it was a case-sensitive `LIKE`, and rows were missing without an error.
- **Escaped text through MikroORM on SQL Server finds its rows.** The adapter writes `a\_b` as `a[_]b`. Before, a search for text with `_` or `%` missed its rows there, and an update or delete with such a filter changed nothing.
- **`$notlike` and `$notilike` through MikroORM work for escaped text** on PostgreSQL, MySQL and SQL Server. Before, `$notlike` threw for a pattern with a backslash or `[`.
- **`where(field, op, value)` with an operator that is no text,** such as an object from JSON, throws `Unknown operator` with the field. Before, it threw a `TypeError` of JavaScript.
- **A pattern that ends with a single backslash means a backslash at the end,** through every SQL adapter. Before, PostgreSQL refused such a pattern, SQL Server and SQLite found no row, and a negated pattern returned every row there.
- **`$ilike` through Knex with the client `'pgnative'` is `ILIKE`.** Before, it was `LIKE`.
- **An escape inside a set, such as `[\_x]`, throws a plain `Error` through MikroORM with `'mssql'`.** Before, the pattern was passed on as it was.
- **A Kendo text filter writes a number without an exponent:** `contains` with `5e-7` searches for `0.0000005`. Before, it searched for `5e-7`.
- **The MikroORM adapter with `'sqlite'` throws for a pattern with a backslash.** Before, such a pattern selected the wrong rows. Use the Knex or Kysely adapter there.

## [2.0.1] - 2026-12-29

### Security

- **A condition that is added after `from()` or after a deserializer narrows an `$or` condition.** Before, it was joined with OR. A client that sent a Kendo filter with `logic: 'or'` could get around a condition that the server added with `.where()`. Version 1.x has the same fault.

### Changed

- **`from({ $or: [] }).where(a).where(b)` gives AND.** Use `orGroup()` to collect alternatives.
- **Kendo text filters throw for a missing value, `null`, an object, a list and a `Date`.** Before, `contains` searched for the text `undefined` or `null`, and `contains` with `['abc']` worked as `'abc'`.
- **`{ $lt: 18, $gt: 65 }` on one field inside `orGroup()` matches nothing.** Use `notBetween()` for "outside the range".
- **`$notlike` through MikroORM throws for a pattern with a backslash or `[`.**

### Fixed

- **"Does not contain", "does not start with" and "does not end with" work through the MikroORM adapter.** Before, they failed with `The operator "not" is not permitted`.
- **`orGroup((g) => g.where({ age: { $gte: 18, $lte: 65 } }))` is a range.** Before, the two bounds were joined with OR and matched every row that has a value.

A condition that 2.0.0 built and that was stored as JSON keeps its old meaning.

## [2.0.0] - 2026-07-08

### Changed

- **Breaking: `$eq` with `null` means `IS NULL`, and `$ne` with `null` means `IS NOT NULL`,** in every adapter. Before, they compared with `NULL`, which matches no row.
- **Breaking: empty groups are left out.** `build()` removes them, and the adapters ignore them at any depth. Before, an `orGroup()` that added nothing stayed in the condition.
- **Breaking: `ConditionBuilder.from()`, the constructor and `addCondition()` check the condition** and write the operators in their standard form (`EQ` becomes `$eq`). A faulty condition throws at once. Before, it failed later, inside an adapter.
- **Breaking: `create(condition)` and `where(condition)` with a built condition throw,** with a hint to use `from()`. Before, they produced a wrong condition without an error.
- **The Kendo operators `doesnotcontain`, `doesnotstartwith` and `doesnotendwith` become `$notilike`.** Before, they were `$notlike`, so they regarded letter case on PostgreSQL while `contains` did not.
- **The Knex and Kysely adapters write `LIKE ? ESCAPE ?`,** so that an escaped pattern means the same on every database.
- **`$in` with an empty list selects no row, and `$notin` with an empty list selects every row,** when such a condition comes through `from()` or a deserializer.
- **Node.js 18 or later is required.**

### Added

- **The operator `$notilike`,** and `notIlike()` in the builder.
- **Several operators on one field,** as in `{ age: { $gte: 18, $lte: 65 } }`. They are joined with AND. Before, only the first one was read.
- **`validateCondition()`, `validateConditionItem()` and `pruneEmptyGroups()`** are exported.

### Security

- **A field name such as `constructor` or `toString` is no longer looked up in the prototype of the `fieldMapping` object.** Before, such a name could be replaced by something that is not a name.

## Older versions

For versions before 2.0.0, see the [git tags](https://github.com/cleverJS/condition-builder/tags) and `git log`.

[Unreleased]: https://github.com/cleverJS/condition-builder/compare/3.1.0...HEAD
[3.1.0]: https://github.com/cleverJS/condition-builder/compare/3.0.0...3.1.0
[3.0.0]: https://github.com/cleverJS/condition-builder/compare/2.0.1...3.0.0
[2.0.1]: https://github.com/cleverJS/condition-builder/compare/2.0.0...2.0.1
[2.0.0]: https://github.com/cleverJS/condition-builder/compare/1.1.0...2.0.0
