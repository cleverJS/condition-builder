# Apply a condition to a query

A condition is only data: it describes rows and runs nothing. An adapter turns it into the `WHERE` part of a query. The library has one adapter each for [Knex](https://knexjs.org), [Kysely](https://kysely.dev) and [MikroORM](https://mikro-orm.io). This page shows how to create and use them, and where they differ.

Two words are used below. To **serialize** a condition is to turn it into the form of one of these libraries. For Knex and Kysely that form is a function that adds the `WHERE` part to a query. This page calls it the **applier**.

- [Name the database](#name-the-database)
- [Knex](#knex), [Kysely](#kysely), [MikroORM](#mikroorm)
- [When the columns have other names](#when-the-columns-have-other-names)
- [What differs between the databases](#what-differs-between-the-databases)
- [Text search](#text-search)
- [What goes into the query and not into the condition](#what-goes-into-the-query-and-not-into-the-condition)
- [What `serialize()` refuses](#what-serialize-refuses)
- [Two databases in one service](#two-databases-in-one-service)
- [The registry](#the-registry)
- [Find a wrong database name with one test](#find-a-wrong-database-name-with-one-test)

## Name the database

Each of the three adapters writes for one kind of database. You name it when you create the adapter:

```typescript
import { KnexConditionAdapter } from '@cleverjs/condition-builder'

const toKnex = new KnexConditionAdapter({ dialect: 'postgres' })
```

| Database | `dialect` |
|---|---|
| PostgreSQL, CockroachDB, Redshift | `'postgres'` |
| MySQL, MariaDB | `'mysql'` |
| SQLite | `'sqlite'` |
| SQL Server | `'mssql'` |

The name is required, because an adapter cannot find it out by itself. The MikroORM adapter only builds a filter object and never sees a connection, and Kysely offers no public way to ask a query for its database. The name decides how text search is written: see [Text search](#text-search). [ADR 0001](adr/0001-the-database-is-named-in-the-constructor.md) has the full reasoning.

- **A missing or unknown name throws in the constructor.** `'postgresql'` is not a name of the table above.
- **The Knex adapter compares the name with the query** when the applier runs. It throws when the Knex client of the query is for another database. It cannot check a client whose database it does not know, such as a client from another package.
- **The Kysely and MikroORM adapters do not check the name.** A wrong one can select the wrong rows without an error. With `'mssql'` on PostgreSQL, for example, `$ilike` becomes a case-sensitive `LIKE`. [One test](#find-a-wrong-database-name-with-one-test) finds it.
- **Take the name from the same configuration as the connection** when a service runs on one database and is tested on another: `{ dialect: process.env.DB_DIALECT as SqlDialect }`. `SqlDialect` is a type that the package exports. The constructor refuses a value that is not a name.

An adapter keeps nothing but this name. Create it once, when the service starts, and use it for every query.

The Knex and Kysely adapters are tested on PostgreSQL, MySQL, SQL Server and SQLite. The MikroORM adapter is tested with MikroORM 6 and 7 on PostgreSQL, MySQL and SQL Server. Oracle is not supported. The lowest versions of the three libraries that the package accepts are in the [README](../README.md#install).

## Knex

`serialize()` returns the applier. Give it to `.modify()` of any query:

```typescript
import { ConditionBuilder, KnexConditionAdapter } from '@cleverjs/condition-builder'

const toKnex = new KnexConditionAdapter({ dialect: 'postgres' })
const condition = ConditionBuilder.create({ status: 'active', age: { $gte: 18 } }).build()

const rows = await knex('users').modify(toKnex.serialize(condition))
// select * from "users" where "status" = 'active' and "age" >= 18
```

- **It works for `update` and `delete` too:** `knex('users').modify(toKnex.serialize(condition)).delete()`.
- **It is joined with AND to what the query has already.** An `$or` condition gets brackets of its own, so it cannot widen the rest.
- **A field can be `table.column`,** for a query with a join.
- **Do not change the condition object after you applied it.** Knex writes nested groups only when the query is sent, and a later change of the object is not checked again.
- **An applier can serve several queries.** Called twice on the same query, it writes the condition twice.

**An OR of the query itself needs brackets of its own.** Knex puts none around what the query has already. After `.where('role', 'admin').orWhere('role', 'owner')` the query reads `role = 'admin' or role = 'owner' and <the condition>`. SQL reads the AND first, so the condition no longer limits the admins. If it holds the tenant, they come back from every tenant. Write the alternatives of the query inside a function:

```typescript
const staff = await knex('users')
  .where((own) => own.where('role', 'admin').orWhere('role', 'owner'))
  .modify(toKnex.serialize(condition))
// select * from "users" where ("role" = 'admin' or "role" = 'owner') and "status" = 'active' and "age" >= 18
```

An `orWhere()` after the applier widens the result in the same way. With Kysely this cannot happen: `eb.or([...])` has brackets of its own.

`knex` is an optional peer package. The constructor throws when it is not installed.

## Kysely

`serialize()` returns the applier. Call it with a query, and go on with what it returns:

```typescript
import { ConditionBuilder, KyselyConditionAdapter } from '@cleverjs/condition-builder'

const toKysely = new KyselyConditionAdapter({ dialect: 'postgres' })
const condition = ConditionBuilder.create({ status: 'active', age: { $gte: 18 } }).build()

const applyCondition = toKysely.serialize(condition)
const rows = await applyCondition(db.selectFrom('users').selectAll()).execute()
// select * from "users" where ("status" = $1 and "age" >= $2)
```

- **The applier returns the type of query that it got,** so it works with `selectFrom()`, `updateTable()` and `deleteFrom()`.
- **It is joined with AND to what the query has already.**
- **A field can be `table.column`.** Kysely does not check the field names of a condition against your database types.
- **On SQLite, a boolean or a `Date` as a value fails** with `SQLite3 can only bind numbers, strings, bigints, buffers, and null`. [Library workarounds](library-workarounds.md#kysely-on-sqlite-cannot-send-a-boolean-or-a-date) says what to do.

`kysely` is an optional peer package. The constructor throws when it is not installed.

## MikroORM

`serialize()` returns a filter object, the `FilterQuery` of MikroORM. Pass it to `em.find()` and the other calls that take one:

```typescript
import { ConditionBuilder, MikroOrmConditionAdapter } from '@cleverjs/condition-builder'

const toMikroOrm = new MikroOrmConditionAdapter({ dialect: 'postgres' })
const condition = ConditionBuilder.create({ status: 'active', age: { $between: [18, 65] } }).build()

const where = toMikroOrm.serialize<User>(condition)
// { $and: [{ status: 'active' }, { age: { $gte: 18, $lte: 65 } }] }

const users = await em.find(User, where)
```

- **The fields are property names of the entity,** not column names.
- **An empty condition gives `{}`,** which MikroORM reads as "every row".
- **For a relation, the value is the id.** An entity or a `Reference` is not a value of a condition. To filter by a field of the related entity, put a MikroORM filter beside the result: `em.find(Book, { $and: [where, { author: { name: 'Ann' } }] })`.
- **Text search depends on the database more than with Knex and Kysely,** because MikroORM cannot write an escape character into the query. Read [Text search through MikroORM](#text-search-through-mikroorm) before you use `$like` or a text filter from a client.

`@mikro-orm/core` is an optional peer package. The constructor throws when it is not installed.

### The Knex and Kysely adapters inside MikroORM

You can also apply a condition to a query that MikroORM gives you, for a search that the MikroORM adapter cannot write. These queries use column names, so translate the fields with [`fieldMapping`](#when-the-columns-have-other-names).

With MikroORM 6, take the Knex query of a query builder, and await that query itself:

```typescript
import type { Knex } from 'knex'

const query = em.createQueryBuilder(User).select('id').getKnexQuery() as unknown as Knex.QueryBuilder
const rows = await query.modify(new KnexConditionAdapter({ dialect: 'mssql' }).serialize(condition))
```

Do not run it with `em.getConnection().execute(query)`. On SQL Server that call sends text as `varchar`, and characters outside the code page of the database are lost.

The cast is there because MikroORM 6 brings a Knex of its own. When the service has another version of Knex, the types of the two do not fit each other, and TypeScript refuses the `modify()` without the cast. The queries fit.

MikroORM 7 has no `getKnexQuery()`. Use its Kysely instance:

```typescript
const applyCondition = new KyselyConditionAdapter({ dialect: 'mssql' }).serialize(condition)
const rows = await applyCondition(em.getKysely().selectFrom('users').select('id')).execute()
```

On MySQL and MariaDB, call `await orm.connect()` once before the first `getKysely()`. MikroORM 7 connects with its first query, and `getKysely()` throws before that.

## When the columns have other names

The fields of a condition are the names of your application. When the query needs other names, give `serialize()` a map from the first to the second:

```typescript
const condition = ConditionBuilder.create({ userId: 123, status: 'active' }).build()

const applyCondition = toKnex.serialize(condition, { fieldMapping: { userId: 'user_id' } })
// where "user_id" = 123 and "status" = 'active'
```

- **A field that is not in the map keeps its name.** The map does not limit which fields a condition may use. For a filter from a client, the list of allowed fields is the [`fields` option of `deserialize()`](client-filters.md#say-which-fields-a-client-may-use). That option turns the names of the client into the names of your application, and `fieldMapping` turns those into the names of the database.
- **With MikroORM, map to property names.** MikroORM also accepts a column name in a filter, but not in `orderBy`. So a map with column names fails as soon as the same map is used for sorting.
- **A name that neither the map nor the database knows** reaches the database, or MikroORM, and fails there with their error.
- **The targets of the map are not checked.** So this is the way to a column whose name a condition may not hold, such as a name that starts with `$`: give the field another name in the condition, and map it to the column.

## What differs between the databases

A condition selects the same rows through every adapter on every database, with these exceptions:

- **Letter case in text** follows the database, also for `$eq`: see the table in [Text search](#text-search).
- **Accents and a space at the end** follow the database too. With the default settings, `$eq 'cafe'` also finds `café` on MySQL, and `$eq 'abc'` also finds `abc` with a space after it on SQL Server.
- **A `[` in a pattern that you write yourself** starts a set of characters on SQL Server. There `$like '[draft]%'` means "starts with one of the letters d, r, a, f and t". It finds `final plan` and not `[draft] plan`, and `$notlike` returns the row that it should leave out. Write `\[draft]%`: that means the same on every database.
- **Emoji and some other characters on SQL Server.** A collation there ignores the characters that it does not know. When a text has only such characters, the text filter `contains` finds every row that has a text, and `$eq` finds the empty text. This is so through every library. The default `SQL_Latin1_General_CP1_CI_AS` ignores most emoji and many other characters, such as `₽`. A newer collation with `_100_` in its name knows `😀`, but it still ignores `✅`, `⭐` and `₽`. Only a binary collation, such as `Latin1_General_100_BIN2`, compares every character, and it tells upper and lower case apart. So on a column with another collation, do not let the text filter of a client choose the rows of an update or a delete.
- **A backslash before a line break in a value, through MikroORM on SQL Server,** is lost. `$eq` with such a text then finds another row than through Knex and Kysely: see [Text search through MikroORM](#text-search-through-mikroorm).
- **An escaped pattern through MikroORM** is not read alike everywhere: see [Text search through MikroORM](#text-search-through-mikroorm).
- **A value whose type does not fit the column,** such as text for a column of numbers, is left to the database. PostgreSQL and SQL Server answer with an error. MySQL reads text that is no number as 0. The empty text is read as 0 by SQL Server and by MySQL, so `$eq ''` selects the rows with 0 there. A pattern for a column of numbers is an error on PostgreSQL only. A number for a column of text is the case to avoid: SQL Server then converts the column, row by row. The builder takes a value with the type that your code gives it, so give it the type of the column. For a filter of a client, the Kendo adapter decides the type: [Give a value its type](client-filters.md#give-a-value-its-type).
- **A boolean or a `Date` through Kysely on SQLite** fails in the driver: see [Kysely](#kysely).
- **A `Date` with single milliseconds through Knex and Kysely on SQL Server** [is rounded](library-workarounds.md#a-date-goes-to-sql-server-in-steps-of-1300-of-a-second). Use whole seconds, as in `>=` one midnight and `<` the next.

## Text search

**Letter case.** With the default settings of each server, letter case counts or is ignored as follows. The table was run on the four databases, with Latin letters:

| Operators on text | PostgreSQL | MySQL | SQL Server | SQLite |
|---|---|---|---|---|
| `$eq`, `$ne`, `$in`, `$notin` | counts | ignored | ignored | counts |
| `$like`, `$notlike` | counts | ignored | ignored | ignored |
| `$ilike`, `$notilike` | ignored | ignored | ignored | ignored |

So a search with `$eq` for `A_B` finds the stored text `a_b` on MySQL and SQL Server, and not on PostgreSQL and SQLite. SQLite ignores letter case in a pattern only for the letters a to z: a search for `ИМЯ` does not find `имя` there.

The library decides one thing here. `$ilike` and `$notilike` are written as `ILIKE` for `'postgres'`, and as `LIKE` for the other names, which have no `ILIKE`. The rest is decided by the collation of the column, which is its rule for comparing text, so a column with another collation can answer differently. The text filters of the [Kendo adapter](client-filters.md#the-kendo-operators) use `$ilike`. Its `eq` and `in` use `$eq` and `$in`, so they follow the first row.

**Literal text.** In a pattern, `%` and `_` are wildcards, and on SQL Server `[...]` is a set of characters. Text that a user typed must be searched as it is, so escape it:

```typescript
import { ConditionBuilder, escapeLikeValue } from '@cleverjs/condition-builder'

const typed = '50%_[a]'
const condition = ConditionBuilder.create().where('title').like(`%${escapeLikeValue(typed)}%`).build()
// { field: 'title', op: '$like', value: '%50\\%\\_\\[a]%' }
```

`escapeLikeValue()` puts a backslash before `%`, `_`, `[` and `\`. The Kendo adapter does this for every text filter.

A pattern that you write yourself can end with a single backslash, which escapes nothing. Every adapter reads it as a backslash at the end, on every database: `%Computer\` finds the text that ends with `Computer\`. This does not replace the escaping: around text that a person typed, still use `escapeLikeValue()`.

**The Knex and Kysely adapters** tell the database that the backslash is the escape character: they write `LIKE ? ESCAPE ?`. For `'mssql'` they write `LIKE ? ESCAPE '\'`, because SQL Server [takes only 2100 parameters](client-filters.md#limit-the-size-of-a-filter) in a query. So all four databases read the escapes of a pattern alike. Which characters count as equal is still decided by the collation: [What differs between the databases](#what-differs-between-the-databases) has the cases.

One thing depends on the driver. In the MySQL mode `NO_BACKSLASH_ESCAPES` the driver must know the mode, as `mysql2` does from 3.25.0. [Library workarounds](library-workarounds.md#the-mysql-mode-no_backslash_escapes-needs-a-driver-that-knows-it) has the details.

### Text search through MikroORM

MikroORM writes no `ESCAPE` part. What an escaped pattern does then depends on the database:

| `dialect` | What the adapter does | What to know |
|---|---|---|
| `'postgres'` | passes the pattern on | PostgreSQL reads the backslash as the escape character by default |
| `'mysql'` | passes the pattern on | MySQL does so too. MikroORM does not support the SQL mode `NO_BACKSLASH_ESCAPES`: [do not give it a connection with that mode](library-workarounds.md#the-mysql-mode-no_backslash_escapes-needs-a-driver-that-knows-it) |
| `'mssql'` | writes the escapes in the form of SQL Server: `a\_b` becomes `a[_]b`, and an escaped backslash becomes `[\]` | see below |
| `'sqlite'` | throws a plain `Error` for a pattern with a backslash | SQLite would read the backslash as an ordinary character. Use the Knex or Kysely adapter |

On SQL Server three more things hold:

- **The rewritten pattern is literal for text that MikroORM sends as `nvarchar`.** That is its default for string properties. A property with a custom `Type`, or a `varchar` column with a collation of its own, is sent as `varchar`. A character that the code page of the database does not have then arrives as `?` or as a similar letter, and the filter can match too few or too many rows. Do not use such a filter for an update or a delete. A custom type can extend `UnicodeStringType` of `@mikro-orm/mssql` and return `super.convertToDatabaseValue(value)`. Its values then go out as `nvarchar`.
- **A pattern that you write yourself must not have an escape inside a set,** such as `[\_x]`. The adapter throws a plain `Error` for it. A `[` without a closing `]` also starts a set on SQL Server. Text from `escapeLikeValue()` never starts a set, because every `[` in it is escaped.
- **A backslash before a line break is lost in a value,** as in `$eq` with a text of several lines. A pattern keeps it. With `$eq`, `dir\`, a line break and `next` finds the row `dirnext`, so do not choose the rows of an update or a delete by such a value. MikroORM loses the two characters also when it stores a text: [Library workarounds](library-workarounds.md#a-backslash-before-a-line-break-is-lost-on-sql-server) says why, and what to do.

[Library workarounds](library-workarounds.md#mikroorm) explains why the adapter does it this way.

## What goes into the query and not into the condition

A condition holds only values that mean the same everywhere: see [Values a condition cannot hold](condition-format.md#values-a-condition-cannot-hold). A `Buffer`, an expression of the query builder, a subquery or a filter on a related table is not one of them. Put it into the query itself, next to the adapter:

```typescript
// Knex
const files = await knex('files').modify(toKnex.serialize(condition)).where('hash', buffer)

// Kysely
const sameFiles = await toKysely.serialize(condition)(db.selectFrom('files').selectAll()).where('hash', '=', buffer).execute()

// MikroORM
const books = await em.find(Book, { $and: [toMikroOrm.serialize<Book>(condition), { author: { name: 'Ann' } }] })
```

## What `serialize()` refuses

Every adapter checks the condition before it writes anything, with the same rules as `ConditionBuilder.from()`. A faulty condition throws a `ConditionInputError`:

```typescript
toKnex.serialize({ $and: [{ field: 'age', op: '$gt', value: null }] })
// ConditionInputError: condition.$and[0] (field 'age'): $gt requires a comparable value (string|number|Date)
```

A condition from the builder or from `from()` always passes. The check matters for a condition that you write by hand or load from a store and pass on directly. [What the check refuses](condition-format.md#what-the-check-refuses) has the rules.

Two differences from `from()`:

- **An adapter does not rewrite operators.** `$EQ` is refused. Read a stored condition through `from()` first.
- **An adapter refuses `undefined` and `null` in place of a condition,** as `from()` does.

The Knex and Kysely adapters check twice: in `serialize()`, so that the error comes early, and again when the applier runs, because the object can have changed in between.

## Two databases in one service

The name belongs to one adapter, not to the whole service. With two kinds of database, create an adapter for each:

```typescript
const forUsers = new MikroOrmConditionAdapter({ dialect: 'postgres' })
const forOrders = new MikroOrmConditionAdapter({ dialect: 'mssql' })
```

If the adapters are kept in a [registry](#the-registry), create a registry for each database too, or register the two adapters under two keys of your own. A registry holds one adapter for each key.

## The registry

`ConditionAdapterRegistry` keeps adapters under a key. You need it when the code that applies a condition must not know which adapter it gets. The repositories of [`@cleverjs/toolkit`](https://github.com/cleverJS/toolkit), for example, ask a registry for the adapter of their library. In a service that creates its adapters where it uses them, you do not need one.

```typescript
import {
  AdapterType,
  ConditionAdapterRegistry,
  KendoFilterAdapter,
  KnexConditionAdapter,
  type KendoFilter,
  type KnexConditionApplier,
} from '@cleverjs/condition-builder'

const registry = new ConditionAdapterRegistry([
  { type: AdapterType.KNEX, serializer: new KnexConditionAdapter({ dialect: 'postgres' }) },
  { type: AdapterType.KENDO, deserializer: new KendoFilterAdapter() },
])

const toKnex = registry.getSerializer<KnexConditionApplier>(AdapterType.KNEX)
const kendo = registry.getDeserializer<KendoFilter>(AdapterType.KENDO)
```

A key is any text. `AdapterType` has the keys of the built-in adapters: `KNEX`, `KYSELY`, `MIKROORM` and `KENDO`. A new registry is empty.

| Method | What it does |
|---|---|
| `new ConditionAdapterRegistry(plugins?)` | creates a registry, with the given adapters in it |
| `register(type, serializer?, deserializer?)` | puts one or both under the key. An adapter that is there already is replaced |
| `registerPlugin({ type, serializer?, deserializer? })` | the same, as one object |
| `getSerializer(type)`, `getDeserializer(type)` | return the adapter. They throw `Serializer '<type>' not registered` when there is none |
| `hasSerializer(type)`, `hasDeserializer(type)` | say whether one is there |
| `getRegisteredTypes()` | lists the keys |
| `unregister(type)`, `clear()` | remove one key, or all |

`createConditionAdapterRegistry(plugins?)` does the same as the constructor. `ConditionAdapterRegistry.getInstance()` returns one shared registry for the whole process. It is deprecated: create a registry and pass it to the code that needs it.

**In NestJS,** provide the registry with a factory, and inject it where conditions are applied:

```typescript
import { Module } from '@nestjs/common'
import { AdapterType, ConditionAdapterRegistry, KendoFilterAdapter, MikroOrmConditionAdapter } from '@cleverjs/condition-builder'

@Module({
  providers: [
    {
      provide: ConditionAdapterRegistry,
      useFactory: () =>
        new ConditionAdapterRegistry([
          { type: AdapterType.MIKROORM, serializer: new MikroOrmConditionAdapter({ dialect: 'postgres' }) },
          { type: AdapterType.KENDO, deserializer: new KendoFilterAdapter() },
        ]),
    },
  ],
  exports: [ConditionAdapterRegistry],
})
export class ConditionsModule {}
```

For two databases, provide two registries under two tokens of your own.

## Find a wrong database name with one test

The Kysely and MikroORM adapters cannot notice a wrong `dialect`. One test against the real database does. Search for text with an underscore, in other letter case than the stored text:

```typescript
// The table holds the names 'a_b' and 'axb'
const condition = kendo.deserialize({ field: 'name', operator: 'contains', value: 'A_B' }, { fields: ['name'] }).build()

const names = await findNames(condition) // your own query through the adapter
expect(names).toEqual(['a_b'])
```

The row `a_b` must be found. With a wrong name the query fails, or the search becomes case-sensitive, or the database does not read the escape. In the last two cases the row is missing. The row `axb` must stay out: it shows that the underscore is searched as a character and not as a wildcard. A test with plain text such as `john` can stay green with a wrong name.

If the column has a case-sensitive collation on MySQL or SQL Server, search for `a_b`. The MikroORM adapter with `'sqlite'` throws for this text, as [Text search through MikroORM](#text-search-through-mikroorm) says.

With Kysely the test can stay green for a wrong name when neither the name nor the database is PostgreSQL. The rows are right in these cases. But on SQL Server with the name `'mysql'` or `'sqlite'`, a text filter sends two parameters in place of one, and [a large filter](client-filters.md#limit-the-size-of-a-filter) fails. So if your database is SQL Server, also check by eye that the name is `'mssql'`.
