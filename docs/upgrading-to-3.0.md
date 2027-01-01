# Upgrading to 3.0

A service that uses the adapters does not compile against 3.0: three constructors and `deserialize()` need a new argument. That part is easy: the compiler shows the places in TypeScript, and the start of the service shows the others. The rest shows only when a request comes. Some conditions that 2.x accepted throw now, and some text filters select other rows, because they selected the wrong ones before.

This page takes you through the upgrade in the order in which the faults show. It is written for 2.0.1. If you come from 2.0.0 or from 1.x, read [Coming from 2.0.0 or 1.x](#coming-from-200-or-1x) as well.

**Security: do not put this upgrade off.** Version 2.x leaves three things open, and 3.0 closes them:

- **A client can filter by any column,** also by one that the response never shows. Every service that gives a client's filter to `deserialize()` without checking its field names first is affected. [Step 3](#give-deserialize-the-list-of-fields) closes it. Until the upgrade, compare every field name of the filter with a list before the call.
- **On MySQL, a field name with a `?` is not safe** with the driver `mysql`, or `mysql2` before 3.17, through the Knex or Kysely adapter. Every service on 2.x that runs with one of these drivers, and in which a client may name a field, is affected. Version 3.0 refuses such a name, and a service with `mysql2` needs 3.26.7 or later. Until the upgrade, raise `mysql2`, or refuse a field name with a `?` before the library gets it. [Library workarounds](library-workarounds.md#names-that-a-library-reads-in-its-own-way) has the reason.
- **A client chooses the type of a value.** On SQL Server, and on MySQL in an `update` and a `delete`, a number for a column of text makes the database convert the column, and its answer can then depend on rows that the caller may not see. Every service that gives a client's filter to `deserialize()` on one of these databases is affected. Version 3.0 closes it for every new filter without a change in your code. Conditions that 2.x stored need [step 7](#check-the-conditions-that-are-stored), and [step 4](#give-a-type-to-the-fields-that-need-one) says which filters select other rows because of it. Until the upgrade, check that the value of each filter has the type of its column before `deserialize()`.

1. [Raise what the library needs](#raise-what-the-library-needs)
2. [Name the database in every adapter](#name-the-database-in-every-adapter)
3. [Give `deserialize()` the list of fields](#give-deserialize-the-list-of-fields)
4. [Give a type to the fields that need one](#give-a-type-to-the-fields-that-need-one)
5. [Replace `null` in calls of the builder](#replace-null-in-calls-of-the-builder)
6. [Find the conditions that are refused now](#find-the-conditions-that-are-refused-now)
7. [Check the conditions that are stored](#check-the-conditions-that-are-stored)
8. [Check how the service handles errors](#check-how-the-service-handles-errors)
9. [Remove your own escaping of `[`](#remove-your-own-escaping-of-)
10. [Know which text filters select other rows](#know-which-text-filters-select-other-rows)
11. [Adapters of your own](#adapters-of-your-own)
12. [See that it worked](#see-that-it-worked)

## Raise what the library needs

- **Node.js 22.17 or later.** Version 2 allowed Node.js 18. The package manager warns on an older version, or refuses the install if it is strict. The library also needs `Intl`, which every official build of Node.js has.
- **Every package that stands between your service and this library.** A shared package of your own, such as one with base repositories or a module for your framework, can create the adapters for the services, and it names the versions of this library that it accepts. Take a version of it that knows 3.0. With an older one, the package manager reports a peer conflict, or the application stops when it starts, with `needs the option 'dialect'`.

- **The query libraries and the MySQL driver, in versions without the known faults.** 2.x accepted every version from 6.0.0 of MikroORM and from 0.27.0 of Kysely, and it did not name the driver. 3.0 demands the versions in which the known faults are fixed, with two exceptions in line 6 of MikroORM. The table names the faults that reach a query or its connection. Each link has all of them, and some of the others are rated High too:

| Package | 3.0 demands | Faults that are fixed from that version on |
|---|---|---|
| `@mikro-orm/core` | 6.6.22 or later in line 6, 7.2.17 or later in line 7 | SQL injection: CVE-2026-34220, CVE-2026-44680, CVE-2026-84993, GHSA-g84f-3cfw-8wx9, GHSA-3qjc-mqvq-rch9, GHSA-vfwq-6q2v-h8mh. Entity filters that are not applied: GHSA-vrvp-5qx2-7xcm, GHSA-fx6f-3wp3-2p8q, GHSA-rfx2-5q2c-wq4q, GHSA-qxj6-qq68-5q2q. A connection that is not encrypted although `clientUrl` asks for it: GHSA-q9vm-j85m-rqpf, GHSA-j4pj-2xg4-35f6. [All advisories](https://github.com/mikro-orm/mikro-orm/security/advisories) |
| `kysely` | 0.28.18 or later in line 0.28, and 0.29.7 or later | SQL injection: CVE-2026-32763, CVE-2026-33442, CVE-2026-33468, CVE-2026-44635, GHSA-fv63-qcqv-fg6m. [All advisories](https://github.com/kysely-org/kysely/security/advisories) |
| `mysql2` | 3.26.7 or later | SQL injection: GHSA-f763-mv98-7rv9 in the MySQL mode `NO_BACKSLASH_ESCAPES`, GHSA-jxvc-9hcf-fw42, GHSA-g674-6p6p-289q. [All advisories](https://github.com/sidorares/node-mysql2/security/advisories) |
| `knex` | 3.0.1 or later | Version 3.0.0 was published without one of its files and opens no database |

Two limits of this table:

- **The mode `NO_BACKSLASH_ESCAPES` is cured for Knex and Kysely only.** MikroORM 6 and 7 do not support this mode. Do not give MikroORM a connection with it: see [Library workarounds](library-workarounds.md#the-mysql-mode-no_backslash_escapes-needs-a-driver-that-knows-it).
- **Two advisories of `@mikro-orm/core` have no fixed version in line 6:** GHSA-jv98-hgvp-xwx7 and GHSA-93qp-gfm8-3hc7. A service that stays on 6.6.22 keeps them. Line 7 has the fixes.

Knex, Kysely and MikroORM are optional peer packages: this library only names the versions that it accepts, and it does not look at a version when it runs. A service that names one of them below its range in its own `package.json` learns it at the install:

- **npm stops** with `ERESOLVE could not resolve`. It names the package, the version that it found and the range, as in `peerOptional kysely@"^0.28.18 || >=0.29.7"`.
- **pnpm installs and warns:** `✕ unmet peer kysely@"^0.28.18 || >=0.29.7": found 0.28.17`.

Raise the package then. The flags `--force` and `--legacy-peer-deps`, which npm offers in its message, would install the version with the faults.

**No install reports an older `mysql2`.** From 3.1.0 on the driver is no peer package, because no code of the library loads it: [ADR 0008](adr/0008-mysql2-is-no-peer-package.md). Version 3.0.0 named it as one. So look yourself: `npm ls mysql2`, or `pnpm why mysql2`, must show 3.26.7 or later.

**From GitHub Packages, the query libraries that you do not use arrive too.** The registry does not pass the word "optional" on, so npm and pnpm install all three. [Library workarounds](library-workarounds.md#an-optional-peer-package-arrives-as-a-required-one) says how a service stops that.

**A service with MikroORM on MySQL must override `mysql2`,** with npm and with pnpm. No released MikroORM brings a `mysql2` of 3.26.7 or later: MikroORM 6.6.22 brings 3.20.0, and MikroORM 7.2.17 brings 3.25.0. This driver is no package of the service, so no install reports it, and MikroORM goes on with its own older one. Name the version yourself. Every version from 3.26.7 on fits. The library is tested with 3.27.0.

With npm, in `package.json`:

```json
{
  "overrides": {
    "mysql2": "3.27.0"
  }
}
```

If the service names `mysql2` in its own `dependencies` too, write the same version text in both places, or `"mysql2": "$mysql2"` in `overrides`. For two different texts npm stops with `EOVERRIDE`.

With pnpm 10.5 or later, in `pnpm-workspace.yaml`:

```yaml
overrides:
  mysql2: 3.27.0
```

An older pnpm ignores the setting there, without a message, and keeps the old driver. It reads `"pnpm": { "overrides": { "mysql2": "3.27.0" } }` in the `package.json` of the root, which pnpm 11 no longer reads.

**A missing override stops nothing.** The service installs, starts and connects, through the older driver of MikroORM with its faults. This was run with npm, MikroORM 6.6.22 and version 3.1.0. Do not rely on `npm audit` here. With MikroORM 6 it names `mysql2`, but its advice, `npm audit fix --force`, installs MikroORM 7, whose driver is below 3.26.7 too. With MikroORM 7.2.17 it reported nothing. The override itself was tried with npm and with pnpm, for MikroORM 6 and 7.

To see which `mysql2` is installed and which package brought it, run `npm ls mysql2`, or `pnpm why mysql2`, in a workspace with `-r`. After the override both show one version.

- **`tedious`, the driver for SQL Server, is not demanded.** With Knex and Kysely the service installs it itself: take 20.6.0 or later. MikroORM brings its own. MikroORM 7.2.17 brings 20.6.0, and MikroORM 6.6.22 brings 19.2.1, which has the faults of [these advisories](https://github.com/tediousjs/tedious/security/advisories).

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
- **The names are compared exactly.** A client that sends `Status` for `status` gets an error now. In 2.x the name went to the database as it came. From 3.1.0 on, [`anyCase()`](client-filters.md#take-the-names-in-any-letter-case) marks a list whose names a client may write in any letter case.
- **A condition of the server no longer belongs into the filter.** Some code puts an item of its own, such as the customer of the caller, into the client's filter before `deserialize()`. That field would now have to be in the list, where the client can use it too. Add the condition afterwards: `kendo.deserialize(filter, { fields }).where('tenantId').eq(tenantId)`.
- **Check the field of a sort with the same list.** `resolveField(sort.field, fields)` is new for this. It returns the name for the query, or throws.

If the unit tests replace the Kendo adapter with a mock, they stay green whatever you pass. [Use the real adapter in tests](client-filters.md#use-the-real-adapter-in-tests) says why and how. [Say which fields a client may use](client-filters.md#say-which-fields-a-client-may-use) has every form of the list.

## Give a type to the fields that need one

Nothing in this step is needed for safety: the protection is on without it. The step is about the few filters that now select other rows.

In 2.x a value of a filter reached the condition with the type that the client chose. A client could send a number for a column of text, and SQL Server then converts the column and not the value, as MySQL does in an `update` and a `delete`. Their answer can depend on rows that the caller may not see. So 3.0 gives every value a type that the server chose. Without a word from you, a number or a boolean of the client becomes text:

| The client sends | 2.x | 3.0 | 3.0 with `types: { id: 'integer' }` |
|---|---|---|---|
| `EntryId eq 15` | `value: 15` | `value: '15'` | `value: 15` |
| `EntryId eq '15'` | `value: '15'` | `value: '15'` | `value: 15` |
| `EntryId eq 'abc'` | `value: 'abc'` | `value: 'abc'` | a `ConditionInputError` |

```typescript
const condition = kendo.deserialize(filter, { fields: ['name', { EntryId: 'id' }], types: { id: 'integer' } }).build()
```

For a column of numbers, of flags or of dates, a filter selects the same rows as before as long as its value fits the column, because the database converts the text to the type of the column. **On SQL Server, give a type to each numeric column that a user can filter by: `'integer'` for `int`, `'bigint'` for `bigint`, and `'number'` for a column with decimal places. On PostgreSQL, give `'integer'` and `'bigint'` in the same way.** A primary key is such a column too. The first place of this list is the reason. Look for these places, and give their fields a type:

- **A number that does not fit its column** is an error of the database, so a 500, with every operator. On SQL Server that is a fraction or a number that is too large for a column of whole numbers, as in `qty gt 1.5`, and a number that is too large for a `decimal` column, as in `rate lt 1000` for a `decimal(5,2)`. On PostgreSQL it is the first of the two. On SQL Server, and on PostgreSQL through MikroORM, this is new: 2.x compared the number as it is, so `qty gt 1.5` returned its rows. With the type `'number'` it does so again. On PostgreSQL through Knex and Kysely, and for a `bigint` column through MikroORM, it was an error before, and `'number'` does not change that. `'integer'` and `'bigint'` refuse such a number, so the client gets a 400 on every database. Do not give `'integer'` to a `bigint` column: it refuses every id above 2147483647.
- **A test that compares the built condition** fails where it expects a number. `'number'` and `'integer'` bring the number back. With `'bigint'` the condition holds a text, so expect `'15'` in the test.
- **Code that reads the built condition** and expects a number in it. With `'bigint'` it must read a text.
- **A service that turns the values of a filter into numbers itself, before `deserialize()`.** They become text again. Name these fields in `types`, and your own conversion can go.
- **A text column that holds the words `true` and `false`,** on every database. In 2.x a client's `true` found these rows on PostgreSQL and SQL Server through Knex and Kysely. Now it is compared with `'1'` and finds none, and `neq true` returns them all, without an error. Give the field the type `'text'`.
- **Money and other fractions on SQL Server.** A column with a fixed number of decimal places rounds a text to that number. With two places, `price = 1.499` finds `1.50`.
- **A moment, when the process does not run in UTC.** Its text can miss a row that your own code stored, as in 2.x. With the type `'date'` it becomes a `Date` in the condition, and finds the row. If the service stores through MikroORM and searches the same table through Knex or Kysely, read [Give a value its type](client-filters.md#give-a-value-its-type) first: the type can then lose rows. With MikroORM 7 this happens on PostgreSQL and MySQL, and with MikroORM 6 on PostgreSQL and SQL Server. On SQL Server through Knex and Kysely, leave the field without a type when the client sends single milliseconds: both libraries [round a `Date`](library-workarounds.md#a-date-goes-to-sql-server-in-steps-of-1300-of-a-second) there, and the text is exact, as in 2.x.

For a column of days, name `'date'` only when the client sends days such as `2026-03-01`. A date picker can send a moment, the midnight of its user. On SQL Server through Knex and Kysely, `eq` then finds nothing, and `gte` loses the day that the user picked.

A type can also refuse a value that 2.x passed on:

- **The type `'bigint'` refuses a JSON number beyond 2^53,** such as `9007199254740993` without quotes. JavaScript has rounded it before the library sees it. The client must send such an id as text.
- **The type `'date'` takes a day, `2026-03-01`, or a moment with its time zone, `2026-03-01T10:30:00Z`.** It refuses a time without a zone, as in `2026-03-01T10:30:00`, and other forms, such as `2026-03-01 10:30:00`, `03/01/2026` and `March 1, 2026`, with a `ConditionInputError`, although the database may read them. It refuses a year before 1753 and a moment in a list of `in` too. Look at what your clients send before you name this type. Without it, the text goes to the database as in 2.x. [Give a value its type](client-filters.md#give-a-value-its-type) says what the type does with a day and with a moment.

One value is refused with and without a type:

- **A text with the character NUL,** which JSON writes as `\u0000`. In 2.x PostgreSQL answered it with an error, and the other databases searched for it.

One place has no cure in `types`:

- **A column of text that holds numbers.** A number of the client is now compared with it as text: `code gt 5` no longer finds `'10'`, and `code eq 1.5` no longer finds `'1.50'`. In 2.x, SQL Server and MySQL compared such a column as numbers. Do not give it the type `'number'`, which would open the risk again for this field.

The key of `types` is the name that the condition gets: `id`, and not `EntryId`. [Give a value its type](client-filters.md#give-a-value-its-type) has the types, what each accepts, and the cases for each database. [ADR 0006](adr/0006-the-server-chooses-the-type-of-a-clients-value.md) has the reasons.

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
| `NaN`, an infinity, an invalid `Date` | nothing. Check the number or the date before you build the condition. In 2.x each database treated them in its own way |
| `undefined` as a value | no item, or `$isnull` |
| `{ $and: undefined }` | `{ $and: [] }`, if no limit is meant |
| a hole in the list of a group, `{ $and: [a, , b] }` | the list without the hole. In 2.x it was skipped |
| `{ field, op, value, $or: [...] }` | an `$and` group of the item and the group |
| an entity as a value | its id |

[Values a condition cannot hold](condition-format.md#values-a-condition-cannot-hold) has the full table. Before, some of these selected wrong rows without an error. `$in` with `null`, for example, missed the rows that are `NULL`. So the replacement can select other rows than the old code did, and that is the correction.

**Field names.** A field that starts with `$`, contains `*` or `?`, or is `__proto__` is refused everywhere, also in `create()` and `where()`. A column whose name starts with `$` or contains `*` is reached through `fieldMapping` of `serialize()`: give the field another name in the condition, and map it to the column. A name with `?` has [a limit on MySQL](library-workarounds.md#names-that-a-library-reads-in-its-own-way).

**Deep conditions.** More than 50 levels of groups are refused at every entrance. Before, only the builder had this limit.

**Kendo filters.** Four things changed:

- A filter that has `field` or `operator` and also `logic` or `filters` throws. In 2.x a filter with both was read as a group, its test was dropped, and with an empty `filters` every row came back. With only one of the two it was read as a test.
- A filter with more than 2000 values throws, unless you set `maxValues`. 2.x had no limit. The case that a service meets is a long list of ids in one `in`, for example when a user selects every row of a large grid: each id counts. [Limit the size of a filter](client-filters.md#limit-the-size-of-a-filter) says how to set it for the service and for one route.
- A filter that is `null`, also inside `filters`, throws an error of the library.
- A test with `logic: null` and `filters: null` beside its field is accepted. In 2.x it threw.

## Check the conditions that are stored

Skip this step if the service stores no conditions. A condition that was saved, for example as the filter of a saved view, or that waits in a queue, was written by the old version and will be read by the new one. Before the release, run each of them through `ConditionBuilder.from()`:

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
- **No message for a value with the type that a client chose.** A condition that 2.x made from a client's filter and stored keeps the client's number, also for a column of text, and `from()` reads it as it is. So the risk that [step 4](#give-a-type-to-the-fields-that-need-one) closes for new filters stays in these conditions. Read their values again through `resolveValue()`, as [Read a condition that comes from outside](condition-format.md#read-a-condition-that-comes-from-outside) shows, and store the result. Or check them once: no item for a column of text may hold a number or a boolean.

## Check how the service handles errors

- **There is a class for bad input.** What reads data throws `ConditionInputError`, which the package exports and which extends `Error`: `deserialize()`, `resolveField()`, `resolveValue()`, `from()`, `addCondition()`, `validateCondition()` and `serialize()`. What stands in your code throws a plain `Error`, as before: `create()`, `where()` and the methods of `where(field)`, and a missing `fields` or `dialect`. Code that tests `instanceof Error` goes on working.
- **If the service answers every error of `deserialize()` with a 400,** change that. A forgotten `fields` would otherwise reach the user as "your request is wrong". [Answer a bad filter with a 400](client-filters.md#answer-a-bad-filter-with-a-400) shows the new form. Catch the class only around the reading of the request, because `serialize()` throws it too.
- **Some messages changed.** The errors of the builder now name the field: `Value is required for operator $eq` became `condition (field 'id'): value is required for operator $eq`. `Unsupported Kendo operator: x` and `Unknown operator: x` now end with the field. `Unsupported operator: EQ` of an adapter became `condition (field 'a'): unknown operator 'EQ' (string)`. Search your code and your tests for these texts. A text of the client that a message repeats is cut after 1000 characters, and the message then gives its length. From 3.1.0 on, a message of `deserialize()` that began with `condition` names the place in the filter instead: `filters[0] (field 'id'): value is required for operator 'eq'`. [Answer a bad filter with a 400](client-filters.md#answer-a-bad-filter-with-a-400) has the forms.
- **The SQL text for SQL Server changed too.** The Knex and Kysely adapters now write `LIKE ? ESCAPE '\'` there, and the backslash is no longer among the values. The rows are the same. A test that compares the whole SQL text or the list of its values must change.

## Remove your own escaping of `[`

`escapeLikeValue()` now also puts a backslash before `[`, which SQL Server reads as the start of a set of characters. If your code escapes `[` itself, before or after this function, remove that. With both, a search for `[a]` finds nothing.

A pattern that was stored with an older version has no backslash before `[`. See [Conditions stored by an older version](condition-format.md#conditions-stored-by-an-older-version).

## Know which text filters select other rows

These filters were wrong in 2.x. After the upgrade they return other rows, or rows at all. Filters on numbers, on flags and on columns with decimal places are not in this list: they are in [step 4](#give-a-type-to-the-fields-that-need-one).

- **A Kendo text filter whose text holds `[`, on SQL Server.** 2.x did not escape the bracket, so it started a set of characters there. Now it is searched as a character.
- **Knex on PostgreSQL, when the Knex client is given as a class.** That is the case for a query from MikroORM 6. `$ilike` and the Kendo text filters were a case-sensitive `LIKE` there, and are `ILIKE` now.
- **Kysely and MikroORM outside PostgreSQL.** `$ilike` and `$notilike` were an SQL error. They are `LIKE` now, so Kendo text filters work on SQL Server and MySQL.
- **MikroORM with `$notlike` and `$notilike` on escaped text.** 2.0.1 threw for a `$notlike` pattern with a backslash or `[`. Now it works on PostgreSQL, MySQL and SQL Server.
- **MikroORM on SQL Server with escaped text.** Before, a search for text with `_` or `%` missed its rows there. Now the adapter writes the pattern in the form of SQL Server.
- **MikroORM on SQLite** throws for every pattern with a backslash, also for `$like`. Before, such a filter selected the wrong rows.
- **A pattern that ends with a single backslash** means a backslash at the end, through every SQL adapter. Before, PostgreSQL refused such a pattern, SQL Server and SQLite found no row, and a negated pattern returned every row there.

## Adapters of your own

- **A deserializer** must take the new required options. `IConditionDeserializer.deserialize(input, options)` has no optional second argument any more. Take each field name from `resolveField(name, options.fields)`, and each value from `resolveValue(name, value, options)`: see [What a deserializer must keep](custom-adapters.md#what-a-deserializer-must-keep). Remove `mapFieldName(name, options)` from a deserializer: it serves `serialize()` only, and it does not read `fields`.
- **A serializer** that uses `isConditionGroup()` or `pruneEmptyGroups()` sees one change. A group key that holds `undefined` counts as absent. So `isConditionGroup({ $and: undefined })` is `false`, and `pruneEmptyGroups()` returns such an object as it is. In 2.x it was treated as an empty group and dropped.
- **Call `validateCondition()` first,** as the built-in adapters now do.

## See that it worked

1. `tsc` passes, tests included.
2. The service starts. A missing `dialect` in a place that the compiler does not see shows here.
3. The [test with `A_B`](adapters.md#find-a-wrong-database-name-with-one-test) passes on the real database.
4. A request with a filter on a field outside the list gets a 400, and a request with a listed field gets its rows. Try each route once with a filter: a mistake in `fields` or `types` shows only then.
5. With `mysql2`: `npm ls mysql2`, or `pnpm why -r mysql2`, shows one version, 3.26.7 or later. No install checks this for you.
6. In a service that runs as ES modules, `import { ConditionBuilder } from '@cleverjs/condition-builder'` works. In 2.x it failed at start with `Named export 'ConditionBuilder' not found`, and services imported the default export in its place. That detour can go.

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
