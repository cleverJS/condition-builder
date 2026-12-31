# Condition Builder

A small, type-safe TypeScript library for building **ORM-agnostic**, portable, JSON-serializable condition
objects for queries and filters. Write your query logic once and use it with any database layer — Knex, MikroORM,
or your custom implementation.

## Key Features
- **ORM/Database Agnostic** — unified abstraction layer, write conditions once, use with any query builder or ORM
- **No Vendor Lock-In** — switch between Knex, MikroORM, or implement custom adapters
- **Type-Safe Operators** — all operators (`$eq`, `$gt`, `$like`, etc.) are strictly typed with their allowed value types
- **Typed Schema Support** — optional generic type parameter for field name autocomplete and type checking
- **Fluent Builder API** — chainable builder pattern for constructing condition trees
- **JSON Serializable** — store, transmit, and cache conditions; perfect for APIs, saved filters, and dynamic queries
- **Allowed Fields** — the Kendo UI adapter accepts only the field names that you list
- **Field Mapping** — rename fields during serialization/deserialization (e.g., camelCase to snake_case)
- **AND/OR Groups** — create nested condition groups with proper type inference
- **Built-in Adapters** — out-of-the-box support for Knex, Kysely, MikroORM, and Kendo UI filters

## Installation
```bash
npm install @cleverjs/condition-builder
# or
pnpm install @cleverjs/condition-builder
```

Peer dependencies (install only what you need):
```bash
# For Knex adapter
pnpm install knex

# For Kysely adapter
pnpm install kysely

# For MikroORM adapter
pnpm install @mikro-orm/core
```

## Quick Start

All top-level `.where()` calls are combined with AND logic. Use `.orGroup()` when you need OR. This also holds for a builder made by `from()` or by a deserializer: `.where()` narrows the existing condition, even when that condition is an `$or` group.

### Fluent API
```typescript
import { ConditionBuilder } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create()
  .where('age').gt(21)
  .where('name').like('%John%')
  .where('tags').in(['A', 'B'])
  .where('range').between(1, 10)
  .build()
```

### Direct Operator Shorthand
```typescript
const condition = ConditionBuilder.create('status', '$eq', 'active').build()
// → { field: 'status', op: '$eq', value: 'active' }
```

### Object Notation
```typescript
const condition = ConditionBuilder.create()
  .where({
    status: 'active',               // simple value → $eq
    age: { $gt: 21 },               // typed operators
    tags: ['A', 'B'],               // array → $in
    search: { $like: '%term%' },    // pattern match
    range: { $between: [1, 10] },   // typed tuples
    salary: { $gte: 1000, $lte: 5000 }, // multiple operators on one field → AND
  })
  .build()
```

### Object Notation on Create
```typescript
const condition = ConditionBuilder.create({
  status: 'active',
  age: { $gt: 21 },
  tags: ['A', 'B'],
}).build()
```

### With Typed Schema
```typescript
interface UserSchema {
  name: string
  age: number
  email: string
  isActive: boolean
}

const condition = ConditionBuilder.create<UserSchema>()
  .where('name').eq('John')             // 'name' is autocompleted
  .where('age').gt(21)                  // 'age' is autocompleted
  .where('email').ilike('%@example.com')
  .build()

// TypeScript catches typos:
// .where('nam').eq('John')             // ❌ Error: 'nam' does not exist
```

### CB Shorthand Alias

`CB` is exported as a shorthand alias for `ConditionBuilder`:

```typescript
import { CB } from '@cleverjs/condition-builder'

const condition = CB.create()
  .where('status').eq('active')
  .build()
```

## API Reference

### ConditionBuilder

#### Static Methods

| Method | Description |
|--------|-------------|
| `create()` | Start a new empty builder |
| `create(field, op, value)` | Start with a single condition |
| `create(descriptor)` | Start with multiple conditions from an object |
| `from(condition)` | Create a builder from an existing `ConditionGroup` or `ConditionItem` |

#### Instance Methods

| Method | Returns | Description |
|--------|---------|-------------|
| `where(field)` | `FieldBuilder` | Start a field chain for the given field |
| `where(field, op, value)` | `ConditionBuilder` | Add a condition directly |
| `where(descriptor)` | `ConditionBuilder` | Add multiple conditions from an object |
| `andGroup(callback)` | `ConditionBuilder` | Create a nested AND group |
| `orGroup(callback)` | `ConditionBuilder` | Create a nested OR group |
| `addCondition(item)` | `ConditionBuilder` | Add a raw `ConditionItem` directly |
| `build()` | `Condition` | Build the final JSON condition object |

**`ConditionBuilder.from()` example:**
```typescript
// Resume building from an existing condition (e.g., loaded from DB or API)
const existing = { $and: [{ field: 'status', op: '$eq', value: 'active' }] }
const builder = ConditionBuilder.from(existing)
builder.where('age').gt(18)

// Works with a single ConditionItem too
const item = { field: 'name', op: '$eq', value: 'John' }
const builder2 = ConditionBuilder.from(item)
builder2.where('deletedAt').isNull()
```

**`addCondition()` example:**
```typescript
// Useful for programmatically adding pre-built condition items
const builder = ConditionBuilder.create()
  .where('status').eq('active')
  .addCondition({ field: 'role', op: '$in', value: ['admin', 'editor'] })
  .build()
```

### FieldBuilder

Returned by `builder.where(field)`. Provides typed operator methods, all returning `ConditionBuilder` for chaining.

#### Comparison
| Method | Operator | Accepts |
|--------|----------|---------|
| `eq(value)` | `$eq` | `string \| number \| Date \| boolean \| null` |
| `ne(value)` | `$ne` | `string \| number \| Date \| boolean \| null` |
| `gt(value)` | `$gt` | `string \| number \| Date` |
| `gte(value)` | `$gte` | `string \| number \| Date` |
| `lt(value)` | `$lt` | `string \| number \| Date` |
| `lte(value)` | `$lte` | `string \| number \| Date` |

#### Pattern
| Method | Operator | Accepts |
|--------|----------|---------|
| `like(value)` | `$like` | `string` |
| `ilike(value)` | `$ilike` | `string` |
| `notLike(value)` | `$notlike` | `string` |
| `notIlike(value)` | `$notilike` | `string` |

#### Array
| Method | Operator | Accepts |
|--------|----------|---------|
| `in(values)` | `$in` | `Array<string \| number>` |
| `notIn(values)` | `$notin` | `Array<string \| number>` |

#### Range
| Method | Operator | Accepts |
|--------|----------|---------|
| `between(start, end)` | `$between` | `string \| number \| Date` each |
| `notBetween(start, end)` | `$notbetween` | `string \| number \| Date` each |

#### Null
| Method | Operator | Accepts |
|--------|----------|---------|
| `isNull()` | `$isnull` | — |
| `isNotNull()` | `$notnull` | — |

#### Chaining Helper
| Method | Returns | Description |
|--------|---------|-------------|
| `and()` | `ConditionBuilder` | Returns the parent builder (useful in single-expression chains) |

`and()` is useful when you have a `FieldBuilder` reference and want to return to the parent builder:
```typescript
const builder = ConditionBuilder.create()
const fieldBuilder = builder.where('name') // returns FieldBuilder

// Later, get back to the parent builder without applying an operator
fieldBuilder.and().where('age').gt(18)
```

### Operators

All operators are prefixed with `$` and strictly typed:

| Category | Operators | Value Type |
|----------|-----------|------------|
| **Basic** | `$eq`, `$ne` | `string \| number \| Date \| boolean \| null` |
| **Comparison** | `$gt`, `$gte`, `$lt`, `$lte` | `string \| number \| Date` |
| **Pattern** | `$like`, `$ilike`, `$notlike`, `$notilike` | `string` |
| **Array** | `$in`, `$notin` (`$nin` alias) | `Array<string \| number>` |
| **Between** | `$between`, `$notbetween` | `[start, end]` where each is `string \| number \| Date` |
| **Null** | `$isnull`, `$notnull` | no value |

## Type Safety

The library provides compile-time type checking for operators and their values — both with a typed schema and with the default untyped builder:

```typescript
// ✅ These compile — correct value types
ConditionBuilder.create().where({
  name: { $like: '%John%' },           // string for $like
  age: { $gt: 18 },                    // number for $gt
  tags: { $in: ['active', 'vip'] },    // string[] for $in
  range: { $between: [1, 10] },        // [number, number] for $between
  status: { $eq: null },               // null allowed for $eq
})
```

```typescript
// ❌ These show TypeScript errors
ConditionBuilder.create().where({
  name: { $like: 123 },                // Error: number not allowed for $like
  age: { $gt: true },                  // Error: boolean not allowed for $gt
  tags: { $in: 'not-array' },          // Error: string not allowed for $in
  range: { $between: [true, false] },  // Error: boolean not allowed in $between
})
```

## Nested Conditions

```typescript
const condition = ConditionBuilder.create()
  .where('status').eq('active')
  .andGroup(group => group
    .where('age').gt(18)
    .where('type').in(['user', 'admin'])
  )
  .orGroup(group => group
    .where('vip').eq(true)
    .where('level').gte(5)
  )
  .build()

// Output:
// {
//   $and: [
//     { field: 'status', op: '$eq', value: 'active' },
//     {
//       $and: [
//         { field: 'age', op: '$gt', value: 18 },
//         { field: 'type', op: '$in', value: ['user', 'admin'] }
//       ]
//     },
//     {
//       $or: [
//         { field: 'vip', op: '$eq', value: true },
//         { field: 'level', op: '$gte', value: 5 }
//       ]
//     }
//   ]
// }
```

Groups can be nested to any depth (up to 50 levels):

```typescript
const condition = ConditionBuilder.create()
  .where('active').eq(true)
  .orGroup(outer => outer
    .andGroup(inner => inner
      .where('role').eq('admin')
      .where('department').in(['engineering', 'security'])
    )
    .andGroup(inner => inner
      .where('role').eq('manager')
      .where('level').gte(3)
    )
  )
  .build()
```

## Null Checks

Use `.isNull()` and `.isNotNull()` for explicit null checks. These produce conditions with no `value` property:

```typescript
const condition = ConditionBuilder.create()
  .where('deletedAt').isNull()          // Find non-deleted records
  .where('email').isNotNull()           // Find records with email
  .where('status').eq('active')
  .build()

// Output:
// {
//   $and: [
//     { field: 'deletedAt', op: '$isnull' },
//     { field: 'email', op: '$notnull' },
//     { field: 'status', op: '$eq', value: 'active' }
//   ]
// }
```

**Note:** `.eq(null)` produces `{ op: '$eq', value: null }`. At serialization time every adapter treats it as SQL `IS NULL` (and `$ne null` as `IS NOT NULL`) — a literal `= NULL` comparison never matches anything in SQL, so the library normalizes the useful semantics instead. `{ deletedAt: null }` in object notation therefore works as an IS NULL check on every adapter. Prefer `.isNull()` / `.isNotNull()` when you want the intent to be explicit in the JSON.

## Validation & Semantics

`ConditionBuilder.from()` (and the constructor) deep-clone the condition, normalize its operators and **validate** the whole tree. The Knex, Kysely and MikroORM adapters run the same check in `serialize()`, before they write anything. Knex and Kysely run it again when the applier builds the query, because the condition can change in between. The message names the place in the tree and the field:

```typescript
ConditionBuilder.from({ field: 'age', op: '$foo', value: 1 })
// Error: condition (field 'age'): unknown operator '$foo' (string)

ConditionBuilder.from({ $and: [...], $or: [...] })
// Error: condition: a condition group must contain either '$and' or '$or', not both

new KnexConditionAdapter({ dialect: 'postgres' }).serialize({ $and: [{ field: 'age', op: '$gt', value: null }] })
// Error: condition.$and[0] (field 'age'): $gt requires a comparable value (string|number|Date)
```

What is refused:

- **A value that the operator does not take.** The table in [Operators](#operators) is complete. So `undefined`, a `bigint`, a `Buffer`, an object, and `null`, a boolean or a `Date` in a list are refused. Write a `bigint` as text: `String(value)`. Write a list of dates for `$in` as an `$or` group of `$eq`, and for `$notin` as an `$and` group of `$ne`. Keep `$in: []` for a list that is empty: an empty `$or` group selects every row.
- **An object that is an item and a group at once,** such as `{ field, op, value, $or: [...] }`. Code that checks only `field` would not see the group.
- **A field name that starts with `$` or contains `*`.** MikroORM reads `$exists`, `$some`, `$none` and `$every` as its own operators and would ignore the condition. Knex writes `*` without quotes, so a filter on `users.*` would test every column of the table.
- **More than 50 levels of groups.** `from()` puts an `$and` around a condition that starts with `$or`, and counts it.
- **An operator in another spelling,** only in the adapters. `from()` normalizes it (`$EQ`/`eq` → `$eq`).

A group key that holds `undefined` counts as absent. So `{ $and: conditions }` with a forgotten `conditions` throws, and does not select every row. `{ $and: [] }` is an empty group.

Wrong content of a condition or a filter throws a `ConditionInputError`, which extends `Error`. A mistake in the call throws a plain `Error`: a missing `fields` or `dialect`, an adapter that is not registered, wrong arguments of `create()`. So a service can answer the first with 400 and the second with 500. The [API example](#complete-example--api-endpoint) shows it.

No condition at all is different: `from(undefined)` and `from(null)` start an empty builder, which selects every row. `serialize()` and `validateCondition()` refuse both.

A condition is a portable format, so it cannot hold an expression, a subquery or an entity of one query builder. Put such a value into the query, next to the adapter:

```typescript
const rows = await knex('files').modify(applyConditions).where('hash', buffer)
```

`validateCondition()` and `validateConditionItem()` are exported for your own API boundaries. Like `from()`, they check the form of a condition. They do not know which fields a client may use: when a client sends you a `Condition`, check the field names yourself. For Kendo filters there is the option [`fields`](#the-fields-option).

Behavioral contract, identical across all adapters (covered by a cross-adapter parity test suite):

- **Empty groups are a no-op.** An `orGroup()` whose callback added nothing does not constrain the query at any nesting level; `.build()` prunes empty groups from the output.
- **`$eq null` means `IS NULL`**, `$ne null` means `IS NOT NULL`.
- **Empty `$in []` matches nothing; empty `$notin []` matches everything.** The fluent `.in([])` still throws (an empty literal array is almost always a bug in code), but deserialized input is serialized safely.
- **Pattern escaping is dialect-independent in Knex and Kysely**, which emit `LIKE ? ESCAPE ?`. `escapeLikeValue()` escapes `%`, `_`, `\` and `[` (SQL Server reads `[...]` as a character class). MikroORM writes no ESCAPE clause, so there it depends on the database. PostgreSQL and MySQL use `\` as the default escape character (MySQL not in the SQL mode `NO_BACKSLASH_ESCAPES`: there an escaped pattern selects the wrong rows). For SQL Server the adapter rewrites the pattern; [MikroORM Adapter](#mikroorm-adapter-serializer) says which properties are covered. For SQLite it throws for a pattern with an escaped character. Note: the escape character is passed as a bound parameter; MySQL's *server-side* prepared statements reject a placeholder in ESCAPE (error 1210), but the default Knex/Kysely MySQL drivers use the text protocol and are unaffected.
- **`$ilike`/`$notilike` use the native `ILIKE` on PostgreSQL and `LIKE` on the other databases**, where case-insensitivity depends on the column collation. The adapter decides by its [`dialect` option](#the-dialect-option). This is the one operator pair that is not fully dialect-portable.
- A group must contain exactly one of `$and`/`$or` — both at once is rejected.

Passing a built `Condition` where a field descriptor is expected (e.g. `create(condition)` or `where(condition)`) throws with a hint to use `ConditionBuilder.from()` — previously this silently produced garbage conditions.

## Adapters

Adapters convert between `Condition` objects and external formats. They implement `IConditionSerializer` (condition → external) or `IConditionDeserializer` (external → condition).

### The `dialect` option

The Knex, Kysely and MikroORM adapters write for one kind of database. Name it in the constructor:

```typescript
const adapter = new KnexConditionAdapter({ dialect: 'postgres' })
```

| Database | `dialect` |
|---|---|
| PostgreSQL, CockroachDB, Redshift | `'postgres'` |
| MySQL, MariaDB | `'mysql'` |
| SQLite | `'sqlite'` |
| SQL Server | `'mssql'` |

The Knex and Kysely adapters are tested on PostgreSQL, MySQL, SQLite and SQL Server, the MikroORM adapter with MikroORM 6 and 7 on PostgreSQL, MySQL and SQL Server. Oracle is not supported.

- The option is required. A missing or unknown name, such as `'postgresql'`, throws in the constructor.
- The Knex adapter compares the name with the Knex client of the query and throws when they differ. It cannot check a client it does not know.
- The Kysely and MikroORM adapters do not check the name. A wrong one can select the wrong rows without an error. With `'mssql'` on PostgreSQL, `$ilike` becomes a case-sensitive `LIKE`. With `'mysql'` on SQL Server, a negated MikroORM filter on escaped text returns the rows it must exclude.
- One test on the real database finds a wrong name: filter with Kendo `contains` and the text `A_B`, and expect the row `a_b` but not the row `axb`. A test with plain text such as `john` can stay green. (On a column with a case-sensitive collation in MySQL or SQL Server, search for `a_b`. MikroORM on SQLite throws for such a text.)
- A service that runs on one database and is tested on another takes the name from its configuration: `{ dialect: process.env.DB_DIALECT as SqlDialect }`. The constructor refuses an unknown name.

The name belongs to one adapter, not to the whole project. With two kinds of database, create an adapter for each. If the adapters are in a registry, create a registry for each too, because a registry holds one adapter per type:

```typescript
const registries = {
  users: new ConditionAdapterRegistry([
    { type: AdapterType.MIKROORM, serializer: new MikroOrmConditionAdapter({ dialect: 'postgres' }) },
  ]),
  orders: new ConditionAdapterRegistry([
    { type: AdapterType.MIKROORM, serializer: new MikroOrmConditionAdapter({ dialect: 'mssql' }) },
  ]),
}
```

### Knex Adapter (Serializer)

Converts a `Condition` to a function that applies WHERE clauses to a Knex QueryBuilder.

```typescript
import { ConditionBuilder, KnexConditionAdapter } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create()
  .where('status').eq('active')
  .where('age').gt(18)
  .orGroup(g => g
    .where('role').eq('admin')
    .where('vip').eq(true)
  )
  .build()

const adapter = new KnexConditionAdapter({ dialect: 'postgres' })
const applyConditions = adapter.serialize(condition)

// applyConditions is a function: (qb: Knex.QueryBuilder) => Knex.QueryBuilder
const results = await knex('users').modify(applyConditions)
```

`knex` is an optional peer dependency — the adapter throws a helpful error if it's not installed.

### Kysely Adapter (Serializer)

Converts a `Condition` to a function that applies `WHERE` clauses to a Kysely query builder.

```typescript
import { Kysely, PostgresDialect } from 'kysely'
import { ConditionBuilder, KyselyConditionAdapter } from '@cleverjs/condition-builder'

interface Database {
  users: { id: number; name: string; status: string; age: number }
}

const db = new Kysely<Database>({ dialect: new PostgresDialect({ /* ... */ }) })

const condition = ConditionBuilder.create()
  .where('status').eq('active')
  .where('age').gt(18)
  .orGroup(g => g
    .where('name').ilike('%John%')
    .where('name').ilike('%Jane%')
  )
  .build()

const adapter = new KyselyConditionAdapter({ dialect: 'postgres' })
const applyConditions = adapter.serialize(condition)

// applyConditions: <QB>(qb: QB) => QB — preserves the original builder type.
// Works with SelectQueryBuilder, UpdateQueryBuilder, and DeleteQueryBuilder.
const users = await applyConditions(db.selectFrom('users').selectAll()).execute()
```

**Operator mapping notes:**
- `$between` is converted to `eb.and([col >= start, col <= end])` (works on all dialects).
- `$notbetween` is converted to `eb.or([col < start, col > end])`.
- `$ilike` is written as `ilike` for `'postgres'` and as `like` for the other dialects. The same holds for `$notilike`.
- `$isnull` / `$notnull` use `is null` / `is not null`.

`kysely` is an optional peer dependency.

### MikroORM Adapter (Serializer)

Converts a `Condition` to a MikroORM `FilterQuery<T>` object.

```typescript
import { ConditionBuilder, MikroOrmConditionAdapter } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create()
  .where('status').eq('active')
  .where('age').between(18, 65)
  .build()

const adapter = new MikroOrmConditionAdapter({ dialect: 'postgres' })
const where = adapter.serialize<User>(condition)

const users = await em.find(User, where)
```

**Operator mapping notes:**
- `$between` is converted to `{ $gte: start, $lte: end }`
- `$notbetween` is converted to `{ $or: [{ $lt: start }, { $gt: end }] }`
- `$notlike` is converted to `{ $not: { field: { $like: value } } }`
- `$isnull` is converted to `{ field: null }`
- For a relation, the value is the id. An entity, a `Reference` or a filter on the other table, such as `{ name: 'Ann' }`, is not a value of a condition. Put it next to the converted condition: `em.find(Book, { $and: [where, { author: { name: 'Ann' } }] })`.

**What the `dialect` changes in a pattern:**
- `$ilike` and `$notilike` stay `$ilike` for `'postgres'` and become `$like` for the other dialects.
- With `'mssql'`, escaped characters in a pattern are written the way SQL Server reads them: `a\_b` becomes `a[_]b`. An escape inside a character class that you write yourself, such as `[\_x]`, throws. A `[` without a closing `]` also starts a class on SQL Server. Text escaped with `escapeLikeValue()` never starts a class, because every `[` in it is escaped.
- With `'mssql'`, escaped patterns are literal for string properties that MikroORM sends as `nvarchar`. That is its default for strings. A property with a custom `Type`, or a `varchar` column with its own collation, is sent as `varchar`. There a character that the database's code page does not have arrives as `?` or as a similar letter, and a filter can match too few or too many rows. Do not use such a filter for an update or delete. A custom type can extend `UnicodeStringType` from `@mikro-orm/mssql` and return `super.convertToDatabaseValue(value)`; its values are then sent as `nvarchar`.
- With `'sqlite'`, all four pattern operators throw for a pattern with an escaped character, because SQLite would read the `\` as an ordinary character. Use the Knex or Kysely adapter for such patterns, as shown below.

**The Knex and Kysely adapters also work inside MikroORM.** They use column names, not MikroORM property names; `fieldMapping` translates them.

On MikroORM 6, apply the Knex adapter to MikroORM's query builder and await the Knex query itself:

```typescript
const query = em.createQueryBuilder(User).select('id').getKnexQuery()
const rows = await new KnexConditionAdapter({ dialect: 'mssql' }).serialize(condition)(query)
```

Do not run it with `em.getConnection().execute(query)`. On SQL Server that call sends the text as `varchar`.

MikroORM 7 has no `getKnexQuery()`. Use the Kysely adapter there:

```typescript
const apply = new KyselyConditionAdapter({ dialect: 'mssql' }).serialize(condition)
const rows = await apply(em.getKysely().selectFrom('users').select('id')).execute()
```

On MySQL and MariaDB, call `await orm.connect()` once before the first `getKysely()`. MikroORM 7 connects on its first query, and `getKysely()` throws before that.

`@mikro-orm/core` is an optional peer dependency.

### Kendo UI Filter Adapter (Deserializer)

Converts Kendo UI DataSource filter objects into a `ConditionBuilder`, which you can continue building on.

```typescript
import { KendoFilterAdapter } from '@cleverjs/condition-builder'

const adapter = new KendoFilterAdapter()

// Simple filter
const builder = adapter.deserialize({
  field: 'name',
  operator: 'eq',
  value: 'John',
}, { fields: ['name'] })
const condition = builder.build()
// → { field: 'name', op: '$eq', value: 'John' }

// Continue building after deserialization
builder.where('age').gt(18)
```

**Composite filter with logic:**
```typescript
const builder = adapter.deserialize({
  logic: 'and',
  filters: [
    { field: 'category', operator: 'eq', value: 'electronics' },
    {
      logic: 'or',
      filters: [
        { field: 'price', operator: 'lt', value: 100 },
        { field: 'onSale', operator: 'eq', value: true },
      ],
    },
  ],
}, { fields: ['category', 'price', 'onSale'] })

const condition = builder.build()
// → {
//   $and: [
//     { field: 'category', op: '$eq', value: 'electronics' },
//     {
//       $or: [
//         { field: 'price', op: '$lt', value: 100 },
//         { field: 'onSale', op: '$eq', value: true }
//       ]
//     }
//   ]
// }
```

#### The `fields` option

`fields` is required. It lists the field names that a client may send. Any other name throws, and the error names the field.

Without a list, a client can filter by any column of the table. With `password_hash` and `startswith` it finds the value letter by letter from the rows that come back, even when the response does not contain that column.

```typescript
adapter.deserialize(filter, { fields: ['name', 'status'] })                      // these names
adapter.deserialize(filter, { fields: ['name', 'status', { EntryId: 'id' }] })   // three names, one is renamed
adapter.deserialize(filter, { fields: { EntryId: 'id', Name: 'name' } })         // the same as a map
adapter.deserialize(filter, { fields: ALLOWED })                                 // a ReadonlySet<string>
adapter.deserialize(filter, { fields: ['*', { EntryId: 'id' }] })                // any name, one is renamed
adapter.deserialize(filter, { fields: '*' })                                     // any name
```

- **The names are those that the client sends,** in the same letter case. With `{ EntryId: 'id' }` the client sends `EntryId`, and the condition gets `id`. A client that sends `id` is refused, unless the list names it too: `['id', { EntryId: 'id' }]`.
- **`'*'` switches the protection off.** The client can then filter by every column that the query can reach, through Knex and Kysely also by those of a joined table. Write it only when you want that, for example for an export that only administrators can call. Never build the list from what the client sent.
- **The list limits the fields, not the values and not the rows.** For an allowed field a client can send any value that the operator takes. Say which rows it may see with a condition after `deserialize()`, such as `builder.where('tenantId').eq(tenantId)`. It holds for a filter with `logic: 'or'` too. Put the conditions of the server there and not into the Kendo filter, because in the filter the list would have to allow their fields.
- **For a sort, call `resolveField()`.** It checks and renames one name in the same way. Pass another list when a sort may use other fields. It does not check the direction.

  ```typescript
  const column = resolveField(sort.field, ['name', { EntryId: 'id' }]) // 'id' for 'EntryId'
  const rows = await knex('products').orderBy(column, sort.dir === 'desc' ? 'desc' : 'asc')
  ```

- **A mistake in the list throws on every call,** also for an empty filter: a missing `fields`, `'*'` in a map, a map value that is not a field name, or two different targets for one name. An empty list allows no field.

#### Limits for a client's filter

```typescript
adapter.deserialize(filter, { fields: ['name', 'status'], maxDepth: 5, maxValues: 500 })
```

- **`maxDepth`** is the number of levels of groups, from 1 to 50. The default is 50. A filter without a group has no level. This filter has two:

  ```typescript
  const filter: KendoFilter = {
    logic: 'and',                                             // level 1
    filters: [
      { field: 'status', operator: 'eq', value: 'active' },
      { logic: 'or', filters: [/* ... */] },                  // level 2
    ],
  }
  ```

- **`maxValues`** is the number of values that the filter compares with. It has no default. Each value of an `in` list counts, because each becomes a parameter of the query, and SQL Server takes at most 2100 of them. Leave room: through Knex and Kysely a text filter such as `contains` counts as one value but needs two parameters.

A filter over a limit throws a `ConditionInputError`.

**Supported Kendo operators** (case-insensitive):

| Kendo Operator | Condition Operator | Notes |
|---|---|---|
| `eq`, `neq` | `$eq`, `$ne` | `eq(null)` → `$isnull`, `neq(null)` → `$notnull` |
| `gt`, `gte`, `lt`, `lte` | `$gt`, `$gte`, `$lt`, `$lte` | |
| `in` | `$in` | |
| `contains` | `$ilike` | wraps value: `%value%` |
| `doesnotcontain` | `$notilike` | wraps value: `%value%` |
| `startswith` | `$ilike` | wraps value: `value%` |
| `endswith` | `$ilike` | wraps value: `%value` |
| `doesnotstartwith` | `$notilike` | wraps value: `value%` |
| `doesnotendwith` | `$notilike` | wraps value: `%value` |
| `isnull`, `isnotnull` | `$isnull`, `$notnull` | |
| `isempty`, `isnotempty` | `$eq ''`, `$ne ''` | |
| `isnullorempty` | `$or` group | `$isnull` OR `$eq ''` |
| `isnotnullorempty` | `$and` group | `$notnull` AND `$ne ''` |

An operator that needs a value throws when the value is missing. Of these operators, only `eq` and `neq` accept `null`. Only `in` accepts an array, and none accepts a plain object. An empty string is a value: `contains` with `''` matches every row that is not `NULL`.

A filter with both `logic` and `filters` is a group. A group that also has `field` or `operator` throws, because code that checks only `field` would not see the group. A filter with `field` or `operator` and only one of `logic` and `filters` is read as a plain filter. If one of these four members is `null` or `undefined`, it counts as absent.

Pattern values are automatically escaped (`%`, `_`, `\` and `[`; SQL Server reads `[...]` as a character class), and the Knex/Kysely adapters emit an explicit `ESCAPE` clause, so escaping behaves identically on every dialect (including SQLite and MSSQL, which have no default escape character). The MikroORM adapter covers PostgreSQL, SQL Server, and MySQL without the SQL mode `NO_BACKSLASH_ESCAPES`; with `dialect: 'sqlite'` it throws for every text filter whose text has an escaped character. Negated pattern operators map to `$notilike` so an operator and its negation stay case-insensitive symmetrically. The `escapeLikeValue()` helper is exported for building your own patterns from user input.

### Adapter Registry

`ConditionAdapterRegistry` manages adapters by type key. Create instances directly (DI-friendly) or use the factory function:

```typescript
import {
  ConditionAdapterRegistry,
  createConditionAdapterRegistry,
  AdapterType,
  KnexConditionAdapter,
  KyselyConditionAdapter,
  MikroOrmConditionAdapter,
  KendoFilterAdapter,
} from '@cleverjs/condition-builder'

const dialect = 'postgres'

// Option 1: Constructor with plugins
const registry = new ConditionAdapterRegistry([
  { type: AdapterType.KNEX, serializer: new KnexConditionAdapter({ dialect }) },
  { type: AdapterType.KYSELY, serializer: new KyselyConditionAdapter({ dialect }) },
  { type: AdapterType.MIKROORM, serializer: new MikroOrmConditionAdapter({ dialect }) },
  { type: AdapterType.KENDO, deserializer: new KendoFilterAdapter() },
])

// Option 2: Factory function
const registry2 = createConditionAdapterRegistry([
  { type: AdapterType.KNEX, serializer: new KnexConditionAdapter({ dialect }) },
])

// Option 3: Empty registry + manual registration
const registry3 = new ConditionAdapterRegistry()
registry3.register(AdapterType.KNEX, new KnexConditionAdapter({ dialect }))
registry3.register(AdapterType.KENDO, undefined, new KendoFilterAdapter())

// Retrieve adapters
const knex = registry.getSerializer(AdapterType.KNEX)
const kendo = registry.getDeserializer(AdapterType.KENDO)

// Register custom adapters with any string key
registry.register('custom', myCustomAdapter)

// Other methods
registry.hasSerializer(AdapterType.KNEX)   // true
registry.hasDeserializer(AdapterType.KNEX) // false
registry.getRegisteredTypes()              // ['knex', 'kysely', 'mikroorm', 'kendo', 'custom']
registry.unregister(AdapterType.KNEX)
registry.clear()
```

A project with two kinds of database needs one registry for each, or two type keys in one registry.

#### NestJS Integration

The registry works seamlessly with NestJS dependency injection:

```typescript
import { Module } from '@nestjs/common'
import {
  ConditionAdapterRegistry,
  AdapterType,
  KnexConditionAdapter,
  KendoFilterAdapter,
} from '@cleverjs/condition-builder'

@Module({
  providers: [
    {
      provide: ConditionAdapterRegistry,
      useFactory: () =>
        new ConditionAdapterRegistry([
          { type: AdapterType.KNEX, serializer: new KnexConditionAdapter({ dialect: 'postgres' }) },
          { type: AdapterType.KENDO, deserializer: new KendoFilterAdapter() },
        ]),
    },
  ],
  exports: [ConditionAdapterRegistry],
})
export class ConditionBuilderModule {}
```

### Custom Adapters

To create a custom adapter, implement `IConditionSerializer` and/or `IConditionDeserializer`:

```typescript
import type { Condition, IConditionSerializer, IConditionDeserializer, IDeserializationOptions } from '@cleverjs/condition-builder'
import { ConditionBuilder, isConditionGroup, KendoFilterAdapter, pruneEmptyGroups, validateCondition } from '@cleverjs/condition-builder'

// Serializer: Condition → your target format
class MySerializer implements IConditionSerializer<MyQueryFormat> {
  public serialize(condition: Condition): MyQueryFormat {
    validateCondition(condition)                 // throws, as the built-in adapters do
    const pruned = pruneEmptyGroups(condition)   // null when nothing constrains the query
    // Convert the tree to your target format. Use isConditionGroup() to tell a group from an item
  }
}

// Deserializer: your source format → ConditionBuilder
class MyDeserializer implements IConditionDeserializer<MyFilterFormat> {
  public deserialize(input: MyFilterFormat, options: IDeserializationOptions): ConditionBuilder {
    // toKendoFilter() is yours. The Kendo adapter then checks and renames the fields by options.fields
    return new KendoFilterAdapter().deserialize(toKendoFilter(input), options)
  }
}
```

`serialize()` gets an optional `fieldMapping`. `deserialize()` always gets `fields`, but nothing applies the list for you. If your format does not fit into a Kendo filter, build the condition yourself and take every name from `resolveField(name, options.fields)`.

### Adapter Plugins

You can also register adapters via the `IAdapterPlugin` interface:

```typescript
import type { IAdapterPlugin } from '@cleverjs/condition-builder'

const myPlugin: IAdapterPlugin = {
  type: 'my-adapter',
  serializer: new MySerializer(),
  deserializer: new MyDeserializer(),
}

registry.registerPlugin(myPlugin)
```

### Complete Example — API Endpoint

```typescript
import {
  KendoFilterAdapter,
  ConditionBuilder,
  ConditionInputError,
  KnexConditionAdapter,
} from '@cleverjs/condition-builder'

// The fields that a client may filter by. Without this list it could filter by any column of the table
const PRODUCT_FILTER_FIELDS = ['name', 'category', 'price', 'onSale']

app.post('/api/products/filter', async (req, res) => {
  const { filter } = req.body // Kendo filter from client

  // Convert Kendo filter → ConditionBuilder → Knex query. Throws for any other field
  let builder: ConditionBuilder
  try {
    const kendoAdapter = new KendoFilterAdapter()
    builder = kendoAdapter.deserialize(filter, { fields: PRODUCT_FILTER_FIELDS, maxDepth: 5, maxValues: 500 })
  } catch (error) {
    if (error instanceof ConditionInputError) return res.status(400).json({ message: error.message })
    throw error // a mistake in this code, not in the request
  }

  // The server's own conditions come after that. The list does not limit them
  builder.where('deletedAt').isNull()

  const condition = builder.build()

  const knexAdapter = new KnexConditionAdapter({ dialect: 'postgres' })
  const applyConditions = knexAdapter.serialize(condition)

  const results = await knex('products').select('id', ...PRODUCT_FILTER_FIELDS).modify(applyConditions)
  res.json(results)
})
```

## Field Mapping

Fields can be renamed on the way in and on the way out. This is useful when your API uses different field names than your database columns.

### Deserialization (external → internal)

A map in [`fields`](#the-fields-option) renames the names that the client sends. It is also the list of allowed fields, so any other name throws:

```typescript
import { KendoFilterAdapter, type KendoFilter } from '@cleverjs/condition-builder'

const adapter = new KendoFilterAdapter()

const kendoFilter: KendoFilter = {
  logic: 'and',
  filters: [
    { field: 'user_id', operator: 'eq', value: 123 },
    { field: 'created_at', operator: 'gt', value: '2023-01-01' },
  ],
}

// Map snake_case API fields → camelCase internal fields
const condition = adapter.deserialize(kendoFilter, {
  fields: {
    user_id: 'userId',
    created_at: 'createdAt',
  },
}).build()

// → {
//   $and: [
//     { field: 'userId', op: '$eq', value: 123 },
//     { field: 'createdAt', op: '$gt', value: '2023-01-01' }
//   ]
// }
```

### Serialization (internal → external)

`serialize()` of the Knex, Kysely and MikroORM adapters takes a `fieldMapping`. Unmapped fields pass through unchanged, so this map is not a list of allowed fields.

For Knex and Kysely, map to the names of the database columns:

```typescript
import { KnexConditionAdapter, ConditionBuilder } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create()
  .where('userId').eq(123)
  .where('createdAt').gt('2023-01-01')
  .build()

const adapter = new KnexConditionAdapter({ dialect: 'postgres' })
const applyConditions = adapter.serialize(condition, {
  fieldMapping: {
    userId: 'user_id',
    createdAt: 'created_at',
  },
})

const query = knex('orders').modify(applyConditions)
// → select * from "orders" where "user_id" = 123 and "created_at" > '2023-01-01'
```

For MikroORM, map to the property names of the entity:

```typescript
import { MikroOrmConditionAdapter, ConditionBuilder } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create()
  .where('ownerId').eq(123)
  .where('status').eq('open')
  .build()

const adapter = new MikroOrmConditionAdapter({ dialect: 'postgres' })
const where = adapter.serialize(condition, {
  fieldMapping: { ownerId: 'userId' },
})

// → { $and: [{ userId: 123 }, { status: 'open' }] }
```

A filter by a column name such as `user_id` works in MikroORM too. But `orderBy` with the same name throws, so the map could not serve both.

### Round-Trip Mapping

Combine both directions for a full pipeline:

```typescript
const kendoAdapter = new KendoFilterAdapter()
const knexAdapter = new KnexConditionAdapter({ dialect: 'postgres' })

// 1. Deserialize Kendo filter, mapping API fields → internal. Any other field throws
const condition = kendoAdapter.deserialize(kendoFilter, {
  fields: { user_id: 'userId', created_at: 'createdAt' },
}).build()

// 2. Serialize to Knex, mapping internal → DB columns
const applyConditions = knexAdapter.serialize(condition, {
  fieldMapping: { userId: 'owner_id', createdAt: 'created' },
})
```

## Importing Types

The library exports all types needed for working with conditions programmatically:

```typescript
// Core condition types
import type { Condition, ConditionGroup, ConditionItem } from '@cleverjs/condition-builder'

// Value types
import type { SimpleValue, ComparisonValue, BetweenValue, Range } from '@cleverjs/condition-builder'

// Adapter options
import type { SqlDialect, ISqlAdapterOptions, ISerializationOptions, IDeserializationOptions, AllowedFields } from '@cleverjs/condition-builder'

// Operator types
import type { Operator, BasicOperator, ComparisonOperator, PatternOperator } from '@cleverjs/condition-builder'

// Adapter interfaces (for custom adapters)
import type { IConditionSerializer, IConditionDeserializer, IAdapterPlugin } from '@cleverjs/condition-builder'

// Descriptor type (for object notation)
import type { WhereDescriptor } from '@cleverjs/condition-builder'
```

## Output Format

`.build()` produces JSON objects. When the result contains a single condition, it is automatically unwrapped from the `$and` wrapper:

```typescript
// Single condition → unwrapped
ConditionBuilder.create().where('name').eq('John').build()
// → { field: 'name', op: '$eq', value: 'John' }

// Multiple conditions → $and group
ConditionBuilder.create().where('name').eq('John').where('age').gt(18).build()
// → { $and: [{ field: 'name', op: '$eq', value: 'John' }, { field: 'age', op: '$gt', value: 18 }] }
```

**Single condition:**
```json
{ "field": "name", "op": "$eq", "value": "John" }
```

**AND conditions:**
```json
{
  "$and": [
    { "field": "age", "op": "$gt", "value": 18 },
    { "field": "status", "op": "$eq", "value": "active" }
  ]
}
```

**Nested groups:**
```json
{
  "$and": [
    { "field": "role", "op": "$eq", "value": "admin" },
    {
      "$or": [
        { "field": "vip", "op": "$eq", "value": true },
        { "field": "level", "op": "$gte", "value": 5 }
      ]
    }
  ]
}
```

**Null checks** (no `value` property):
```json
{ "field": "deletedAt", "op": "$isnull" }
```