# @cleverjs/condition-builder — AI Reference

> Compact reference for AI assistants that work in a service. Read this instead of exploring the source tree. The pages in `docs/` explain the same with examples. `CHANGELOG.md` and `docs/upgrading-to-3.0.md` say what a new version changes for a service.

## Package overview

Builds a `WHERE` condition as a plain object (`Condition`), checks it, and turns it into a query of Knex, Kysely or MikroORM. Reads Kendo UI grid filters from a client. CommonJS; named imports also work from ES modules. Node.js 22.17 or later. Optional peers, a service needs only the one it uses: `knex` >=3.0.1, `kysely` ^0.28.18 or >=0.29.7, `@mikro-orm/core` ^6.6.22 or >=7.2.17. GitHub Packages does not pass the word "optional" on, so npm and pnpm install all three unless a setting stops them: `docs/library-workarounds.md`, "An optional peer package arrives as a required one". `mysql2`, where the service has it, must be >=3.26.7. It is no peer, so no install reports an older one: check with `npm ls mysql2` or `pnpm why mysql2`. Lower versions have known faults. With MikroORM on MySQL, override `mysql2` in the service (npm: `overrides` in `package.json`; pnpm 10.5 or later: `overrides` in `pnpm-workspace.yaml`; an older pnpm: `pnpm.overrides` in `package.json`): MikroORM brings an older one. One entry point:

```ts
import {
  ConditionBuilder, CB, FieldBuilder, // CB is a second name for ConditionBuilder
  KendoFilterAdapter, KnexConditionAdapter, KyselyConditionAdapter, MikroOrmConditionAdapter,
  ConditionAdapterRegistry, createConditionAdapterRegistry, AdapterType, EKendoOperator,
  ConditionInputError, anyCase, resolveField, resolveValue, escapeLikeValue,
  validateCondition, validateConditionItem, pruneEmptyGroups, isConditionGroup, mapFieldName,
} from '@cleverjs/condition-builder'
import type {
  Condition, ConditionGroup, ConditionItem, WhereDescriptor, Operator, OperatorValueType,
  SimpleValue, BasicValue, SimpleValueArray, BetweenValue, ComparisonValue, Range, // BasicValue: SimpleValue without null
  AllowedFields, AnyCaseFields, FieldNameMapping, FieldNormalizers, FieldType, FieldTypes, IDeserializationLimits, IDeserializationOptions, ISerializationOptions, ISqlAdapterOptions, SqlDialect,
  IConditionSerializer, IConditionDeserializer, IConditionAdapter, IAdapterPlugin,
  KendoFilter, IKendoItem, IKendoGroup, KendoOperator, KnexConditionApplier, KyselyConditionApplier,
} from '@cleverjs/condition-builder'
```

## Rules that prevent the usual mistakes

1. **`deserialize()` needs `{ fields }`: the names this client may filter by on this route.** Never write `fields: '*'` in a helper that several routes share: it compiles, tests pass, and every route lets a client name any column. Pass the list from the route.
2. **A value from a request goes through `.where('id').eq(value)`,** not through `create({ id: value })`. The object form reads an object as operators: `{ "$ne": 0 }` as the id means "every other row". `eq()` refuses an object with a plain `Error`, so a 500. For a 400, check the value first, or use `addCondition({ field: 'id', op: '$eq', value })`, which refuses it with `ConditionInputError`. Neither refuses a boolean, and `addCondition()` reads `null` as `IS NULL`: the rows without an id. So check that the value is what you expect, such as an integer.
3. **Add the server's conditions after `deserialize()` or `from()`, with `.where()`.** They always narrow, also when the client's filter is an `or`. Do not put them into the client's filter.
4. **The SQL adapters need `{ dialect }`,** the same database as the connection. Kysely and MikroORM cannot notice a wrong name.
5. **Catch `ConditionInputError` for a 400, and rethrow everything else.** What reads data throws it: `deserialize()`, `resolveField()`, `resolveValue()`, `from()`, `addCondition()`, `validateCondition()`, `serialize()`. What is written in code throws a plain `Error`: `create()`, `where()` and the methods of `where(field)`, the groups, a missing `fields` or `dialect`. So `.where('tenantId').eq(tenantId)` with `undefined` or `null` is a 500: a bug, not bad input. Put only the reading of the request into the `try`: `serialize()` throws `ConditionInputError` too, for a faulty condition that the service wrote.
6. **`null` is no value in code.** `.eq(null)`, `.ne(null)`, `{ field: null }`, `{ field: { $eq: null } }` and `where(field, '$eq', null)` throw a plain `Error`, and the types refuse a value that can be `null`. Write `.isNull()` / `.isNotNull()`, or `{ field: { $isnull: true } }` / `{ field: { $notnull: true } }`. A value that is `null` on purpose: `{ field: x ?? { $isnull: true } }`, only where the type of `x` has no `undefined`, because `??` takes that too. A missing operator in `where(field, op, value)`, `undefined` in `{ $isnull: flag }` / `{ $notnull: flag }` and an operator key beside `op` throw as well. Data keeps it: `{ field, op: '$eq', value: null }` through `from()`, `addCondition()`, `serialize()` and a Kendo `eq` with `null` mean `IS NULL`.
7. **Check the field of a sort with `resolveField(sort.field, fields)`,** with the list of the filter, plus the fields that may only be sorted. It returns the name for the query. Check the direction yourself, against `asc` and `desc`.
8. **Do not mock `KendoFilterAdapter` in tests.** It is pure code. A mock hides a forgotten `fields` and a refused filter.
9. **An empty condition (`{ $and: [] }`) limits nothing:** a query with it reads, updates or deletes every row. `pruneEmptyGroups(condition) === null` detects it. `from()` throws for a missing condition (`undefined`, `null`, `''`, `0`, `false`); where "no condition" is a real case, write `stored ? ConditionBuilder.from(stored) : ConditionBuilder.create()`.
10. **A number or a boolean of a client's filter is text in the built condition,** unless `types` names its field: `deserialize(filter, { fields, types: { id: 'integer' } })`, keyed by the name in the condition. So a test without a type expects `value: '15'`. Never write `'number'`, `'integer'`, `'boolean'` or `'date'` for a column that holds text: that takes the protection away from the field.
11. **`create({ a: 1 }).where('b')` does not compile without a type parameter** (TypeScript infers the schema from the first object). Write `create<T>({ a: 1 })` or start with `create()`.

## 1. Building conditions

```ts
ConditionBuilder.create<T>() // an empty builder
ConditionBuilder.create<T>({ id: 7, status: ['a', 'b'], age: { $gte: 18, $lte: 65 } }) // object form
ConditionBuilder.create<T>('age', '$gte', 18) // field, operator, value
ConditionBuilder.from<T>(condition) // copies an existing condition, normalizes its operators, validates it

builder.where('age').gte(18) // a FieldBuilder method; it returns the builder
builder.where('age', '$gte', 18)
builder.where({ status: 'active' })
builder.orGroup((g) => g.where('age').lt(18).where('age').gt(65)) // alternatives
builder.andGroup((g) => g.where('id').gt(1).where('status').eq('a')) // AND, for use inside an orGroup
builder.addCondition({ field: 'role', op: '$in', value: ['admin'] }) // one item, validated; takes no group
builder.build() // a Condition; a new copy on each call
```

- Every `where()` on the builder is AND. Inside `orGroup()` the conditions are alternatives.
- Object form: plain value → `$eq`; array → `$in`; object → operator keys (all must hold, also inside `orGroup()`), or `{ op, value }`.
- `build()`: one condition → the item itself; several → `{ $and: [...] }`; nothing → `{ $and: [] }`. Empty groups are left out.
- Groups nest up to 50 levels (`ConditionBuilder.MAX_NESTING_DEPTH`). A group callback must not be `async`: what it adds after an `await` lands outside the group.
- To join two built conditions: `ConditionBuilder.from({ $and: [a, b] })`.

| Method | Operator | Value |
|---|---|---|
| `eq`, `ne` | `$eq`, `$ne` | `string \| number \| boolean \| Date`. The builder refuses `null`; the format accepts it as `IS NULL` / `IS NOT NULL` |
| `gt`, `gte`, `lt`, `lte` | `$gt`, `$gte`, `$lt`, `$lte` | `string \| number \| Date` |
| `in`, `notIn` | `$in`, `$notin` (`$nin` in JSON) | `Array<string \| number>`. The builder refuses `[]`, the format accepts it |
| `between`, `notBetween` | `$between`, `$notbetween` | two of `string \| number \| Date`; both ends included |
| `like`, `notLike`, `ilike`, `notIlike` | `$like`, `$notlike`, `$ilike`, `$notilike` | `string` pattern: `%`, `_`, `\` as escape. Write `\[` for a bracket: a `[` alone starts a set of characters on SQL Server, so `[draft]%` finds other rows there |
| `isNull`, `isNotNull` | `$isnull`, `$notnull` | none |

- A row whose field is `NULL` is selected only by `$isnull` (and by `$eq null` in data), never by `$ne`, `$notin`, `$notbetween` or a negated pattern.
- User text in a pattern: `` `%${escapeLikeValue(text)}%` `` (escapes `%`, `_`, `[`, `\`).
- TypeScript checks field names and plain values against `T`. An operator's value is checked against the operator only: `.where('age').gt('ten')` compiles.

## 2. The condition format

```ts
type Condition = ConditionGroup | ConditionItem
// item:  { field: string, op: Operator, value?: ... }   no `value` for $isnull / $notnull
// group: { $and: Condition[] } or { $or: Condition[] }  exactly one key
```

Meaning, the same through every adapter: an empty group limits nothing (it does not mean "no row"); `$in []` selects no row; `$notin []` selects every row; `$eq null` is `IS NULL`.

One check runs in `from()`, `addCondition()`, `validateCondition()`, `validateConditionItem()` and `serialize()` of the three SQL adapters. It throws `ConditionInputError` with the place and the field (`condition.$and[0] (field 'age'): ...`). The builder's own calls refuse the same things with a plain `Error`, and two more: `null` with `$eq` / `$ne`, and an empty list. Refused by the check:

- a value the operator does not take: `undefined`, `NaN`, an infinity, an invalid `Date`, a `bigint`, an object, a `Buffer`, an entity; `null`, a boolean or a `Date` in a list; a boolean with `$gt`; a number with `$like`; a list with a hole, also the list of a group; a value beside `$isnull`
- an unknown operator; a group with both keys; an item that also holds `$and` or `$or`; `{ $and: undefined }` or `{ $and: null }`
- a field name that is empty, starts with `$`, contains `*` or `?`, or is `__proto__` (a column with such a name: another field name plus `fieldMapping` in `serialize()`, whose targets are not checked; for a column `a?b` the target is `'a\\?b'` through Knex on PostgreSQL and SQL Server, and `'a?b'` through Knex on MySQL and SQLite and through Kysely; never with the package `mysql`; a filter of MikroORM 6 cannot use such a column)
- more than 50 levels (49 under an `$or` root in `from()` and in `deserialize()`)

Replacements: `bigint` → `String(value)`; `null` in `$in` → `$or` of the `$in` and an `$isnull`; booleans or dates in a list → `$or` of `$eq` (`$and` of `$ne` for `$notin`); a list that can be empty → keep `$in: []`, through `from()` or `addCondition()`, because `.in([])` of the builder throws; an entity → its id; a `Buffer`, an expression, a subquery → into the query, next to the adapter.

- `from()` also accepts other spellings of an operator (`EQ`, `$EQ`); the adapters and `validateCondition()` do not. Read stored conditions through `from()`.
- No condition at all (`undefined`, `null`) throws in `from()`, `validateCondition()` and `serialize()`: `ConditionInputError`. `create(undefined)` throws a plain `Error`. Only `create()` without arguments starts an empty builder.
- The check looks at the shape, not at the field names. For a condition from a client in this format, check each name with `resolveField(item.field, fields)`.
- JSON: a `Date` becomes text. A condition that 2.x stored can hold `null` where the code had `NaN`; with `$eq` that means `IS NULL`.

## 3. Filters from a client (Kendo)

```ts
const kendo = new KendoFilterAdapter({ maxDepth: 5, maxValues: 500 }) // the limits for every call; no other state

function toCondition(filter: KendoFilter | undefined, fields: AllowedFields, tenantId: number, types?: FieldTypes): Condition {
  const builder = filter ? kendo.deserialize(filter, { fields, types }) : ConditionBuilder.create()
  return builder.where('tenantId').eq(tenantId).build()
}
```

`deserialize(filter, options)` returns a `ConditionBuilder`. Options:

- **`fields`** (required): `['name', 'status']`, `['name', { EntryId: 'id' }]` (the client sends `EntryId`, the condition gets `id`), a map `{ EntryId: 'id' }`, a `ReadonlySet<string>`, `'*'` (any name), `['*', { EntryId: 'id' }]`. The names are the client's, compared exactly. With `{ EntryId: 'id' }` the client may not send `id` unless it is listed too. An empty list allows no field. **`anyCase(<any of these forms>)`** marks a list whose names a client may write in any letter case: `const FIELDS = anyCase(['firstName', { EntryId: 'id' }])`. The condition gets the spelling of the list (`FIRSTNAME` → `firstName`, `entryid` → `id`); with `'*'`, a name outside the list passes as the client sent it. A key of `types` stays the exact name in the condition. The list is read and checked in the call of `anyCase()` (plain `Error`), and a later change of it has no effect. Two names that differ only in letter case need one target. A marked list (type `AnyCaseFields`) cannot stand inside a list or be spread: mark the longer list, `anyCase([...NAMES, 'lastLogin'])`. Give the same marked list to `deserialize()`, `resolveField()` and `resolveValue()`.
- **`types`** (optional): `{ id: 'integer', price: 'number', paid: 'boolean', createdAt: 'date' }`. The key is the name in the condition (`id`, not `EntryId`). Without an entry, a number or boolean of the client becomes text: `15` → `'15'` (never with an exponent), `true` → `'1'`, `false` → `'0'` (for `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, each value of `in`). `'text'` does the same, but writes the words: `true` → `'true'`. `'number'` takes a finite number or a plain decimal text and gives a number; `'integer'` does the same for a whole number from -2147483648 to 2147483647, for a column `integer`, `int`, `smallint` or `tinyint` (it does not know the smaller range: 40000 for a `smallint` stays an error of PostgreSQL through Knex and Kysely); `'bigint'` takes a whole number of 64 bits for a column `bigint` and gives a text of digits (`15` → `'15'`), and beyond 2^53 it takes only the text, because `JSON.parse()` rounds a larger number; `'boolean'` takes `true`, `false`, `'true'`, `'false'`; `'date'` takes a day `YYYY-MM-DD`, which stays text, and a moment with a zone, `2026-03-01T10:30:00Z` or with an offset, which becomes a `Date`. It refuses a time without a zone, a year before 1753 or after 9999, and a moment in a list of `in`. A field with one of these five types refuses the text operators and `isempty` and its kin. Never give `'number'`, `'integer'`, `'boolean'` or `'date'` to a column of text: on SQL Server, and on MySQL in an update or a delete, the query can then fail because of a row that the caller may not see, and so tell the caller about it. `null` with `eq` / `neq` works for every type. A text with the character NUL is refused with and without a type.
- **`normalize`** (optional): `{ email: (value) => value.trim().toLowerCase() }`, a function that brings a text of the client into the form in which the column stores it. The key is the name in the condition, as in `types`. With `'*'`, a type and a function hold only for the exact spelling of the key, unless the list names the field and is marked: `anyCase(['*', 'email'])`. It runs for `eq`, `neq` and each value of `in`, on the value as the condition would hold it (`15` comes as `'15'`): `email eq ' Ann@Example.com '` → `value: 'ann@example.com'`. It does not run for `null`, and not for `contains` and its kin or `gt`, `gte`, `lt`, `lte`: a part of a value has no stored form. Only a field without a type or with `'text'` takes one. It takes a text and returns a text, synchronously. It runs once for each value, after the filter was checked; a filter can still be refused after it ran (a field outside the list), so keep it free of side effects. `resolveValue()` does not run it.
- **`maxDepth`** (1 to 50, default 50): groups inside groups. A filter without a group has no level. At 50, a filter with an outer `or` may have 49.
- **`maxValues`** (default 2000): values the filter compares with. Every test counts at least one, also `isnull` and an empty list; an `in` list counts its length. SQL Server leaves 2098 parameters for a query, and through Knex and Kysely a value costs one at most, so the default leaves 98 for the service's own query and conditions. SQLite refuses about 1000 tests, also when nested groups add up to them: set `maxValues: 900` there. The limit is no protection from load: 2000 `contains` took 20 seconds on 20,000 rows of PostgreSQL. Set it as low as the grid allows, and higher for a route that takes long lists. Both limits can also stand in the constructor, for every call; an option of `deserialize()` wins.

Throws `ConditionInputError` for: a field not in the list (the message names the client's field, never the target); a field name that no condition may hold (see section 2); an unknown operator; a value the operator does not take, or one that does not fit the type of its field; a text with the character NUL; a text operator for a typed field; a filter that is not an object or has a wrong group; a filter over a limit. Throws plain `Error` for: missing or wrong `fields` (also for an empty filter); a key of `types` that `fields` cannot give, or a word that is no type; a `normalize` with a key that `fields` cannot give, an entry that is no function or an entry for a field with another type than `'text'`; a function of `normalize` that returns what is no text, such as a Promise; `fieldMapping` in the options; a wrong limit; a list entry with a name that no condition may hold; one client name with two targets. A message cuts a text of the client after 1000 characters. A message for a filter shows nothing of the built condition. A value that the operator does not take, and a field name that no condition may hold, name the place in the filter and the operator as the client wrote it: `filter (field 'id'): value is required for operator 'eq'` for a filter that is one test, `filters[0] (field 'age'): 'gt' requires a comparable value (string|number|Date)` in a group, `filters[1].filters[0] (...)` in a group of a group. The other messages name no place, such as `Kendo 'contains' filter for field 'name' requires a value (string|number|boolean)` (the operator in small letters, also for `CONTAINS`), `Field 'x' is not allowed` and `Unsupported Kendo operator: x (field 'f')`. `resolveField()` writes `request (field '$x'): ...`.

`resolveField(name, fields): string` makes the same check for one name and returns the target. Use it for a sort: `resolveField(sort.field, [...FIELDS, 'lastLogin'])`, or `resolveField(sort.field, anyCase([...NAMES, 'lastLogin']))` for names in any letter case.

**On SQL Server, give a type to each numeric column that a user can filter by: `'integer'` for `int`, `'bigint'` for `bigint`, `'number'` for a column with decimal places. On PostgreSQL, give `'integer'` and `'bigint'` in the same way.** A primary key gets the type of its column: `'integer'` on a `bigint` key refuses every id above 2147483647. Without a type, a number that does not fit the column is an error of the database (a 500) with every operator: `qty gt 1.5` for an `int`, on SQL Server also `rate lt 1000` for a `decimal(5,2)`. `'integer'` and `'bigint'` make it a 400. `'number'` compares the number as it is, so `qty gt 1.5` returns its rows, but not on PostgreSQL through Knex and Kysely, and not for a `bigint` column through MikroORM: there the error stays. `'bigint'` on an `int` column lets an id above 2147483647 through, which is an error on PostgreSQL and SQL Server. MySQL `int unsigned` gets `'bigint'`.

**Give the type `'date'` to a column that holds moments,** with two exceptions: a column that holds wall-clock times on purpose, and SQL Server through Knex or Kysely when the client sends single milliseconds. Outside UTC, the text of a moment can miss a row that the library itself stored; a `Date` finds it. But Knex and Kysely send a `Date` to SQL Server in steps of 1/300 of a second: in a `datetime2` or `datetimeoffset` column, `eq` with `.123` finds nothing, and `lte` with `23:59:59.999` returns the next midnight too. Whole seconds are exact, so write a range as `gte` / `lt`, also with a `Date` in your own code. Without a type the text is exact there; the client then sends UTC with seconds and a `Z`. MikroORM is exact in these two column types. In a `datetime` column, `lte` with `23:59:59.999` returns the next midnight through every library, also as text: use `lt` with the next midnight.

**For a column of days, name `'date'` only when the client sends `YYYY-MM-DD`.** A moment, as some date pickers send it, can miss the picked day. The other way round, a day for a column of moments means its midnight: `lte 2026-03-01` leaves out the rest of that day, and in a `timestamptz` column of PostgreSQL it is midnight in the time zone of the database session. Send moments there, `gte` / `lt`. Rows that the database wrote itself, such as a default `now()` in a `timestamp` column of PostgreSQL, hold the clock of the database, and a process outside UTC can miss them; they can also hold microseconds, so use a range and not `eq`. The same holds for two libraries on one table. Outside UTC, a `Date` in a Knex or Kysely query of the service's own misses, without an error, the rows that MikroORM 7 stored in a `timestamp` column of PostgreSQL or in any column for a moment on MySQL, and the rows that MikroORM 6 stored in a `timestamp` column of PostgreSQL or in any column for a moment on SQL Server. On PostgreSQL this holds also for the Knex or Kysely query that MikroORM makes. Cures: run the process in UTC (all three databases); `timestamptz` (PostgreSQL); `forceUtcTimezone: true` in the options of MikroORM 6 (SQL Server; rows stored before must be converted). A field without a type also finds the rows, except those of MikroORM 6 on SQL Server.

**Name a type also where one of these holds:** the column holds money or another fraction on SQL Server (without a type, `price = 1.499` finds `1.50` in a column with two decimal places); code or a test reads a number out of the built condition (`'number'` or `'integer'`; with `'bigint'` the condition holds a text, so expect `'15'`); a wrong value should be a 400 (without a type, `EntryId eq 'abc'` is an error of the database on PostgreSQL and SQL Server, and MySQL reads the text as 0); the result of an expression on SQLite; a text column that holds the words `true` and `false`, on every database (type `'text'`, or `flag eq true` misses these rows without an error). Leave a field without a type when its fractions have more than about 15 digits, for a `real` column, for a `money` column on PostgreSQL through MikroORM, and for a flag or a date column on SQLite through Kysely (its driver takes no boolean and no `Date`). The types cover `deserialize()` only: a condition from a client through `from()`, and a value that your code gives to the builder, keep the type that they have. A deserializer of your own reads each value with `resolveValue(name, value, options)`. Rows are limited by the server's own `where()`.

An error of the database comes from the query library, not from this one. Log its full text, and answer the client without it: it can hold values of rows that the caller may not see.

| Kendo operator | Becomes |
|---|---|
| `eq`, `neq` | `$eq`, `$ne`; with `null`: `$isnull`, `$notnull` |
| `gt`, `gte`, `lt`, `lte`, `in` | `$gt`, `$gte`, `$lt`, `$lte`, `$in` |
| `contains`, `startswith`, `endswith` | `$ilike` with `%text%`, `text%`, `%text` (text escaped) |
| `doesnotcontain`, `doesnotstartwith`, `doesnotendwith` | `$notilike`, the same patterns |
| `isnull`, `isnotnull`, `isempty`, `isnotempty` | `$isnull`, `$notnull`, `$eq ''`, `$ne ''` |
| `isnullorempty`, `isnotnullorempty` | `$isnull` or `$eq ''`; `$notnull` and `$ne ''` |

Operator names ignore letter case. A text operator takes text, a number or a boolean. A missing value, an object, a list (except for `in`) and `null` (except for `eq`, `neq`) throw. A filter with `logic` and `filters` is a group; with `field` or `operator` and also `logic` or `filters` it throws; a member that is `null` counts as absent.

## 4. Adapters

```ts
const toKnex = new KnexConditionAdapter({ dialect: 'postgres' })
const rows = await knex('users').modify(toKnex.serialize(condition, { fieldMapping: { userId: 'user_id' } }))

const toKysely = new KyselyConditionAdapter({ dialect: 'postgres' })
const same = await toKysely.serialize(condition)(db.selectFrom('users').selectAll()).execute()

const toMikroOrm = new MikroOrmConditionAdapter({ dialect: 'postgres' })
const users = await em.find(User, toMikroOrm.serialize<User>(condition)) // a FilterQuery; {} for an empty condition
```

- **`dialect`** (required, in the constructor only): `'postgres'` (also CockroachDB, Redshift), `'mysql'` (also MariaDB), `'sqlite'`, `'mssql'`. Oracle is not supported. A missing name, and a name that is not in this list, throws in the constructor. A name from the list that does not fit the database: the Knex adapter throws when the query is built; Kysely and MikroORM cannot notice it (rule 4). Two databases: two adapters, and two registries.
- **`fieldMapping`** (option of `serialize()`): application name → column name. A name that is not in the map passes unchanged, so it is no list of allowed fields. With MikroORM map to property names.
- The applier of Knex and Kysely works on select, update and delete, and is joined with AND to what the query has. A field can be `table.column`.
- **Knex: an `orWhere()` of the query itself is not bracketed.** `.where(a).orWhere(b).modify(applier)` reads `a or b and <condition>`, so the condition (the tenant) does not limit `a`. Write `.where((q) => q.where(a).orWhere(b)).modify(applier)`, and add no `orWhere()` after the applier.
- **`$ilike` / `$notilike`:** `ILIKE` for `'postgres'`, `LIKE` for the others (the collation of the column decides about letter case). Kendo text filters use them.
- **Escaped patterns:** Knex and Kysely write `LIKE ? ESCAPE ?`, and `LIKE ? ESCAPE '\'` for `'mssql'`. The pattern means the same on every database. A single backslash at the end of a pattern means a backslash, through every adapter. MikroORM writes no `ESCAPE`: fine on PostgreSQL and MySQL; for `'mssql'` the adapter rewrites `a\_b` to `a[_]b`, and throws a plain `Error` for an escape inside a set (`[\_x]`); for `'sqlite'` it throws a plain `Error` for every pattern with a backslash, so use Knex or Kysely there.
- **Emoji and some other characters on SQL Server:** every collation except a binary one (`_BIN2`) ignores some characters, through every library: the default one `😀`, `✅`, `₽` and many more, a `_100_` one still `✅`, `⭐` and `₽`. A text filter `contains` with only such characters finds every row that has a text. So do not let the text filter of a client choose the rows of an update or a delete there.
- **MikroORM on SQL Server, a backslash before a line break:** MikroORM loses the two characters in every value that it stores or compares, without an error, so `$eq` can find another row. A pattern keeps them. Write such text (Markdown, code) through Knex or Kysely.
- **MikroORM on SQL Server, `varchar`:** text of a property with a custom `Type`, or for a `varchar` column with its own collation, goes out as `varchar` and loses characters outside the code page. Do not use a text filter on it for an update or delete. For a relation the value is the id.
- **Knex or Kysely inside MikroORM** (column names, use `fieldMapping`): v6 `em.createQueryBuilder(Entity).select('id').getKnexQuery().modify(applier)`, awaited itself, never through `em.getConnection().execute()`. Cast the query with `as unknown as Knex.QueryBuilder` when the service has another Knex than MikroORM 6 brings: the types of two Knex versions do not fit; v7 `em.getKysely()`, after `await orm.connect()` on MySQL.
- **Kysely on SQLite** cannot send a boolean or a `Date`.
- **The MySQL mode `NO_BACKSLASH_ESCAPES`** works through Knex and Kysely with `mysql2` 3.26.7 or later (the driver knows the mode from 3.25.0). MikroORM 6 and 7 do not support the mode: never give MikroORM a connection with it. The package `mysql` does not know it either.
- `serialize()` throws `ConditionInputError` for a faulty condition, and for `undefined` or `null`. Do not change a condition object after you applied it to a Knex query.

## 5. Registry

`new ConditionAdapterRegistry(plugins?)` or `createConditionAdapterRegistry(plugins?)`, with plugins `{ type, serializer?, deserializer? }`. Methods: `register(type, serializer?, deserializer?)`, `registerPlugin(plugin)`, `getSerializer<T>(type)`, `getDeserializer<T>(type)` (both throw when nothing is registered), `hasSerializer`, `hasDeserializer`, `getRegisteredTypes()`, `unregister(type)`, `clear()`. Keys: `AdapterType.KNEX` (`'knex'`), `KYSELY`, `MIKROORM`, `KENDO`, or any text. A new registry is empty. `getInstance()` is deprecated.

## 6. Adapters of your own

```ts
interface IConditionSerializer<TOutput> { serialize(condition: Condition, options?: ISerializationOptions): TOutput }
interface IConditionDeserializer<TInput> { deserialize(input: TInput, options: IDeserializationOptions): ConditionBuilder }
```

- Serializer: first `validateCondition(condition)`, then `pruneEmptyGroups(condition)` (`null` = no limit). Tell groups from items with `isConditionGroup()`. Translate names with `mapFieldName(field, options)`. Keep the meaning of section 2. Throw for an operator you cannot write.
- Deserializer: take every field name from `resolveField(name, options.fields)`, and every value from `resolveValue(name, value, options)`, which reads `options.types` and turns a number or boolean without a type into text. It runs no function of `options.normalize`: run it yourself, for your operators that compare with a whole value, on each value of a list, under the name that `resolveField()` returns (`Object.hasOwn(options.normalize, name)`), and throw a plain `Error` when the result is no text. Build plain items and pass them to `ConditionBuilder.from()`, which checks operators and values. Leave `value` out of an item with `isnull` or `notnull`: `from()` refuses `null` there too. Throw `ConditionInputError` for wrong input. Return the builder.
