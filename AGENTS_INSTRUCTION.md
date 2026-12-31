# @cleverjs/condition-builder — AI Reference

> Compact reference for AI assistants that work in a service. Read this instead of exploring the source tree. The pages in `docs/` explain the same with examples. `CHANGELOG.md` and `docs/upgrading-to-3.0.md` say what a new version changes for a service.

## Package overview

Builds a `WHERE` condition as a plain object (`Condition`), checks it, and turns it into a query of Knex, Kysely or MikroORM. Reads Kendo UI grid filters from a client. CommonJS; named imports also work from ES modules. Node.js 22.17 or later. Optional peers, install only what the service uses: `knex` >=3.0.0, `kysely` >=0.27.0, `@mikro-orm/core` >=6.0.0. One entry point:

```ts
import {
  ConditionBuilder, CB, FieldBuilder, // CB is a second name for ConditionBuilder
  KendoFilterAdapter, KnexConditionAdapter, KyselyConditionAdapter, MikroOrmConditionAdapter,
  ConditionAdapterRegistry, createConditionAdapterRegistry, AdapterType, EKendoOperator,
  ConditionInputError, resolveField, escapeLikeValue,
  validateCondition, validateConditionItem, pruneEmptyGroups, isConditionGroup, mapFieldName,
} from '@cleverjs/condition-builder'
import type {
  Condition, ConditionGroup, ConditionItem, WhereDescriptor, Operator, OperatorValueType,
  SimpleValue, BasicValue, SimpleValueArray, BetweenValue, ComparisonValue, Range, // BasicValue: SimpleValue without null
  AllowedFields, FieldNameMapping, IDeserializationOptions, ISerializationOptions, ISqlAdapterOptions, SqlDialect,
  IConditionSerializer, IConditionDeserializer, IConditionAdapter, IAdapterPlugin,
  KendoFilter, IKendoItem, IKendoGroup, KendoOperator, KnexConditionApplier, KyselyConditionApplier,
} from '@cleverjs/condition-builder'
```

## Rules that prevent the usual mistakes

1. **`deserialize()` needs `{ fields }`: the names this client may filter by on this route.** Never write `fields: '*'` in a helper that several routes share: it compiles, tests pass, and every route lets a client name any column. Pass the list from the route.
2. **A value from a request goes through `.where('id').eq(value)`,** not through `create({ id: value })`. The object form reads an object as operators: `{ "$ne": 0 }` as the id means "every other row". `eq()` refuses an object with a plain `Error`, so a 500. For a 400, check the value first, or use `addCondition({ field: 'id', op: '$eq', value })`, which refuses it with `ConditionInputError`. Neither refuses a boolean, and `addCondition()` reads `null` as `IS NULL`: the rows without an id. So check that the value is what you expect, such as an integer.
3. **Add the server's conditions after `deserialize()` or `from()`, with `.where()`.** They always narrow, also when the client's filter is an `or`. Do not put them into the client's filter.
4. **The SQL adapters need `{ dialect }`,** the same database as the connection. Kysely and MikroORM cannot notice a wrong name.
5. **Catch `ConditionInputError` for a 400, and rethrow everything else.** What reads data throws it: `deserialize()`, `resolveField()`, `from()`, `addCondition()`, `validateCondition()`, `serialize()`. What is written in code throws a plain `Error`: `create()`, `where()` and the methods of `where(field)`, the groups, a missing `fields` or `dialect`. So `.where('tenantId').eq(tenantId)` with `undefined` or `null` is a 500: a bug, not bad input. Put only the reading of the request into the `try`: `serialize()` throws `ConditionInputError` too, for a faulty condition that the service wrote.
6. **`null` is no value in code.** `.eq(null)`, `.ne(null)`, `{ field: null }`, `{ field: { $eq: null } }` and `where(field, '$eq', null)` throw a plain `Error`, and the types refuse a value that can be `null`. Write `.isNull()` / `.isNotNull()`, or `{ field: { $isnull: true } }` / `{ field: { $notnull: true } }`. A value that is `null` on purpose: `{ field: x ?? { $isnull: true } }`, only where the type of `x` has no `undefined`, because `??` takes that too. A missing operator in `where(field, op, value)`, `undefined` in `{ $isnull: flag }` / `{ $notnull: flag }` and an operator key beside `op` throw as well. Data keeps it: `{ field, op: '$eq', value: null }` through `from()`, `addCondition()`, `serialize()` and a Kendo `eq` with `null` mean `IS NULL`.
7. **Check the field of a sort with `resolveField(sort.field, fields)`,** with the list of the filter, plus the fields that may only be sorted. It returns the name for the query. Check the direction yourself, against `asc` and `desc`.
8. **Do not mock `KendoFilterAdapter` in tests.** It is pure code. A mock hides a forgotten `fields` and a refused filter.
9. **An empty condition (`{ $and: [] }`) limits nothing:** a query with it reads, updates or deletes every row. `pruneEmptyGroups(condition) === null` detects it. `from()` throws for a missing condition (`undefined`, `null`, `''`, `0`, `false`); where "no condition" is a real case, write `stored ? ConditionBuilder.from(stored) : ConditionBuilder.create()`.
10. **`create({ a: 1 }).where('b')` does not compile without a type parameter** (TypeScript infers the schema from the first object). Write `create<T>({ a: 1 })` or start with `create()`.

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
| `like`, `notLike`, `ilike`, `notIlike` | `$like`, `$notlike`, `$ilike`, `$notilike` | `string` pattern: `%`, `_`, `\` as escape |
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

- a value the operator does not take: `undefined`, a `bigint`, an object, a `Buffer`, an entity; `null`, a boolean or a `Date` in a list; a boolean with `$gt`; a number with `$like`; a list with a hole, also the list of a group; a value beside `$isnull`
- an unknown operator; a group with both keys; an item that also holds `$and` or `$or`; `{ $and: undefined }` or `{ $and: null }`
- a field name that is empty, starts with `$`, contains `*` or `?`, or is `__proto__` (a column with such a name: another field name plus `fieldMapping` in `serialize()`, whose targets are not checked)
- more than 50 levels (49 under an `$or` root in `from()` and in `deserialize()`)

Replacements: `bigint` → `String(value)`; `null` in `$in` → `$or` of the `$in` and an `$isnull`; booleans or dates in a list → `$or` of `$eq` (`$and` of `$ne` for `$notin`); a list that can be empty → keep `$in: []`, through `from()` or `addCondition()`, because `.in([])` of the builder throws; an entity → its id; a `Buffer`, an expression, a subquery → into the query, next to the adapter.

- `from()` also accepts other spellings of an operator (`EQ`, `$EQ`); the adapters and `validateCondition()` do not. Read stored conditions through `from()`.
- No condition at all (`undefined`, `null`) throws in `from()`, `validateCondition()` and `serialize()`: `ConditionInputError`. `create(undefined)` throws a plain `Error`. Only `create()` without arguments starts an empty builder.
- The check looks at the shape, not at the field names. For a condition from a client in this format, check each name with `resolveField(item.field, fields)`.
- JSON: a `Date` becomes text; `NaN`, `Infinity` and an invalid `Date` become `null`, which then means `IS NULL`.

## 3. Filters from a client (Kendo)

```ts
const kendo = new KendoFilterAdapter() // no settings, no state

function toCondition(filter: KendoFilter | undefined, fields: AllowedFields, tenantId: number): Condition {
  const builder = filter ? kendo.deserialize(filter, { fields, maxDepth: 5, maxValues: 500 }) : ConditionBuilder.create()
  return builder.where('tenantId').eq(tenantId).build()
}
```

`deserialize(filter, options)` returns a `ConditionBuilder`. Options:

- **`fields`** (required): `['name', 'status']`, `['name', { EntryId: 'id' }]` (the client sends `EntryId`, the condition gets `id`), a map `{ EntryId: 'id' }`, a `ReadonlySet<string>`, `'*'` (any name), `['*', { EntryId: 'id' }]`. The names are the client's, compared exactly. With `{ EntryId: 'id' }` the client may not send `id` unless it is listed too. An empty list allows no field.
- **`maxDepth`** (1 to 50, default 50): groups inside groups. A filter without a group has no level. At 50, a filter with an outer `or` may have 49.
- **`maxValues`** (no default): values the filter compares with. Every test counts at least one, also `isnull` and an empty list; an `in` list counts its length. Through Knex and Kysely a text filter sends two parameters. SQL Server leaves 2098 parameters for a query.

Throws `ConditionInputError` for: a field not in the list (the message names the client's field, never the target); a field name that no condition may hold (see section 2); an unknown operator; a value the operator does not take; a filter that is not an object or has a wrong group; a filter over a limit. Throws plain `Error` for: missing or wrong `fields` (also for an empty filter); `fieldMapping` in the options; a wrong limit; a list entry with a name that no condition may hold; one client name with two targets.

`resolveField(name, fields): string` makes the same check for one name and returns the target. Use it for a sort: `resolveField(sort.field, [...FIELDS, 'lastLogin'])`.

The list limits names only. Values are passed on as they came (text stays text): `EntryId eq 'abc'` passes, and then PostgreSQL and SQL Server answer with an error (a 500), and MySQL reads the text as 0. Where a field takes only numbers or dates, check the values before `deserialize()`. Rows are limited by the server's own `where()`.

An error of the database comes from the query library, not from this one. Log its full text, and answer the client without it: it can hold a value of another row (SQL Server, a number for a column of text).

| Kendo operator | Becomes |
|---|---|
| `eq`, `neq` | `$eq`, `$ne`; with `null`: `$isnull`, `$notnull` |
| `gt`, `gte`, `lt`, `lte`, `in` | `$gt`, `$gte`, `$lt`, `$lte`, `$in` |
| `contains`, `startswith`, `endswith` | `$ilike` with `%text%`, `text%`, `%text` (text escaped) |
| `doesnotcontain`, `doesnotstartwith`, `doesnotendwith` | `$notilike`, the same patterns |
| `isnull`, `isnotnull`, `isempty`, `isnotempty` | `$isnull`, `$notnull`, `$eq ''`, `$ne ''` |
| `isnullorempty`, `isnotnullorempty` | `$isnull` or `$eq ''`; `$notnull` and `$ne ''` |

Operator names ignore letter case. A text operator takes text, a number or a boolean. A missing value, an object, a list (except for `in`) and `null` (except for `eq`, `neq`) throw. A filter with `logic` and `filters` is a group; with `field` or `operator` and both of them it throws; a member that is `null` counts as absent.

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
- **Escaped patterns:** Knex and Kysely write `LIKE ? ESCAPE ?`, the same on every database. MikroORM writes no `ESCAPE`: fine on PostgreSQL and MySQL; for `'mssql'` the adapter rewrites `a\_b` to `a[_]b`; for `'sqlite'` it throws a plain `Error` for every pattern with a backslash, so use Knex or Kysely there.
- **MikroORM on SQL Server:** text of a property with a custom `Type`, or for a `varchar` column with its own collation, goes out as `varchar` and loses characters outside the code page. Do not use a text filter on it for an update or delete. For a relation the value is the id.
- **Knex or Kysely inside MikroORM** (column names, use `fieldMapping`): v6 `em.createQueryBuilder(Entity).select('id').getKnexQuery().modify(applier)`, awaited itself, never through `em.getConnection().execute()`; v7 `em.getKysely()`, after `await orm.connect()` on MySQL.
- **Kysely on SQLite** cannot send a boolean or a `Date`.
- **Do not use the MySQL mode `NO_BACKSLASH_ESCAPES`** with a driver that writes values into the SQL text (`query()` of `mysql2`): any value can write SQL there, with or without this library, and every pattern fails with error 1210.
- `serialize()` throws `ConditionInputError` for a faulty condition, and for `undefined` or `null`. Do not change a condition object after you applied it to a Knex query.

## 5. Registry

`new ConditionAdapterRegistry(plugins?)` or `createConditionAdapterRegistry(plugins?)`, with plugins `{ type, serializer?, deserializer? }`. Methods: `register(type, serializer?, deserializer?)`, `registerPlugin(plugin)`, `getSerializer<T>(type)`, `getDeserializer<T>(type)` (both throw when nothing is registered), `hasSerializer`, `hasDeserializer`, `getRegisteredTypes()`, `unregister(type)`, `clear()`. Keys: `AdapterType.KNEX` (`'knex'`), `KYSELY`, `MIKROORM`, `KENDO`, or any text. A new registry is empty. `getInstance()` is deprecated.

## 6. Adapters of your own

```ts
interface IConditionSerializer<TOutput> { serialize(condition: Condition, options?: ISerializationOptions): TOutput }
interface IConditionDeserializer<TInput> { deserialize(input: TInput, options: IDeserializationOptions): ConditionBuilder }
```

- Serializer: first `validateCondition(condition)`, then `pruneEmptyGroups(condition)` (`null` = no limit). Tell groups from items with `isConditionGroup()`. Translate names with `mapFieldName(field, options)`. Keep the meaning of section 2. Throw for an operator you cannot write.
- Deserializer: take every field name from `resolveField(name, options.fields)`. Build plain items and pass them to `ConditionBuilder.from()`, which checks operators and values. Throw `ConditionInputError` for wrong input. Return the builder.
