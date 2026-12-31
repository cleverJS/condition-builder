Condition Builder Usage Guide

This document is covers building conditions, using adapters, and creating custom adapters.

## What This Library Does

Builds JSON-serializable condition objects representing SQL WHERE clauses. ORM-agnostic — construct conditions once, serialize to Knex, MikroORM, or custom targets via adapters.

## Building Conditions

### Fluent API (primary pattern)

```typescript
import { ConditionBuilder } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create()
  .where('status').eq('active')
  .where('age').gt(18)
  .where('tags').in(['vip', 'premium'])
  .where('score').between(50, 100)
  .where('deletedAt').isNull()
  .build()
```

All top-level `.where()` calls are combined with AND logic. Use `.orGroup()` for OR. The same holds after `from()` or a deserializer: `.where()` narrows the existing condition, even when it is an `$or` group.

### Direct Operator Shorthand

```typescript
const condition = ConditionBuilder.create('status', '$eq', 'active').build()
// → { field: 'status', op: '$eq', value: 'active' }
```

### Object Descriptor Notation

Pass an object where keys are field names and values define operators:

```typescript
const condition = ConditionBuilder.create({
  status: 'active',               // simple value → $eq
  age: { $gt: 21 },               // operator shorthand
  tags: ['A', 'B'],               // array → $in
  search: { $like: '%term%' },    // pattern match
  range: { $between: [1, 10] },   // range
}).build()
```

Also works with `.where()`:

```typescript
const condition = ConditionBuilder.create()
  .where({ status: 'active', age: { $gte: 18 } })
  .where('name').like('%John%')
  .build()
```

### Resume from Existing Condition (`from()`)

Reconstruct a builder from a previously built or stored condition:

```typescript
const existing = { $and: [{ field: 'status', op: '$eq', value: 'active' }] }
const condition = ConditionBuilder.from(existing)
  .where('age').gt(18)
  .build()

// Also works with a single ConditionItem
const item = { field: 'name', op: '$eq', value: 'John' }
const condition2 = ConditionBuilder.from(item)
  .where('deletedAt').isNull()
  .build()
```

### Adding Raw Condition Items

```typescript
const condition = ConditionBuilder.create()
  .where('status').eq('active')
  .addCondition({ field: 'role', op: '$in', value: ['admin', 'editor'] })
  .build()
```

### Validation

`from()`, `addCondition()` and `serialize()` of the Knex, Kysely and MikroORM adapters run the same check on a condition and throw. The message names the place in the tree and the field. `validateCondition()` and `validateConditionItem()` are exported. Without a condition they differ: `from(undefined)` and `from(null)` start an empty builder, which selects every row, while `serialize()` and `validateCondition()` throw.

- Only the value types in "Operators Quick Reference" are allowed. Refused are, for example, `undefined`, a `bigint` (write `String(value)`), a `Buffer`, an object, an entity, and `null`, a boolean or a `Date` in a list. Instead of `$in`, write an `$or` group of `$eq`, with `$isnull` for `null`, but keep `$in: []` for a list that is empty: an empty `$or` group selects every row. Instead of `$notin`, write an `$and` group of `$ne`, and leave `null` out.
- An expression or a subquery of a query builder is not a value of a condition. Put it into the query next to the adapter: `knex('files').modify(applyConditions).where('hash', buffer)`.
- An object that is an item and a group at once, such as `{ field, op, value, $or: [...] }`, is refused.
- `from()` and `addCondition()` normalize the operator (`$EQ` → `$eq`). The adapters refuse another spelling.
- A group key that holds `undefined` counts as absent, so `{ $and: undefined }` throws. `{ $and: [] }` is an empty group and constrains nothing.

### Typed Schema

Pass a type parameter for field name autocomplete and compile-time checking:

```typescript
interface UserSchema {
  name: string
  age: number
  email: string
  isActive: boolean
}

const condition = ConditionBuilder.create<UserSchema>()
  .where('name').eq('John')       // ✅ autocompleted
  .where('age').gt(21)            // ✅ autocompleted
  // .where('nam').eq('John')     // ❌ TypeScript error
  .build()
```

## Operators Quick Reference

| Category | Operator | FieldBuilder Method | Accepted Value Type |
|----------|----------|-------------------|-------------------|
| Basic | `$eq` | `.eq(value)` | `string \| number \| Date \| boolean \| null` |
| Basic | `$ne` | `.ne(value)` | `string \| number \| Date \| boolean \| null` |
| Comparison | `$gt` | `.gt(value)` | `string \| number \| Date` |
| Comparison | `$gte` | `.gte(value)` | `string \| number \| Date` |
| Comparison | `$lt` | `.lt(value)` | `string \| number \| Date` |
| Comparison | `$lte` | `.lte(value)` | `string \| number \| Date` |
| Pattern | `$like` | `.like(value)` | `string` |
| Pattern | `$ilike` | `.ilike(value)` | `string` |
| Pattern | `$notlike` | `.notLike(value)` | `string` |
| Pattern | `$notilike` | `.notIlike(value)` | `string` |
| Array | `$in` | `.in(values)` | `Array<string \| number>` |
| Array | `$notin` | `.notIn(values)` | `Array<string \| number>` |
| Range | `$between` | `.between(start, end)` | `string \| number \| Date` each |
| Range | `$notbetween` | `.notBetween(start, end)` | `string \| number \| Date` each |
| Null | `$isnull` | `.isNull()` | — |
| Null | `$notnull` | `.isNotNull()` | — |

`$nin` is an alias for `$notin`.

## Nested Groups (AND / OR)

Use `.andGroup()` and `.orGroup()` to create nested condition groups:

```typescript
const condition = ConditionBuilder.create()
  .where('status').eq('active')
  .orGroup(g => g
    .where('role').eq('admin')
    .where('vip').eq(true)
  )
  .build()

// Output:
// {
//   $and: [
//     { field: 'status', op: '$eq', value: 'active' },
//     {
//       $or: [
//         { field: 'role', op: '$eq', value: 'admin' },
//         { field: 'vip', op: '$eq', value: true }
//       ]
//     }
//   ]
// }
```

Groups nest to any depth (max 50 levels):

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

`.isNull()` and `.isNotNull()` produce conditions **without a `value` property**:

```typescript
ConditionBuilder.create()
  .where('deletedAt').isNull()     // → { field: 'deletedAt', op: '$isnull' }
  .where('email').isNotNull()      // → { field: 'email', op: '$notnull' }
  .build()
```

**Important distinction:** `.eq(null)` produces `{ op: '$eq', value: null }`, while `.isNull()` produces `{ op: '$isnull' }`. Use `.isNull()` / `.isNotNull()` for SQL `IS NULL` / `IS NOT NULL` semantics.

## Built-in Adapters

### The `dialect` option

**The constructors of `KnexConditionAdapter`, `KyselyConditionAdapter` and `MikroOrmConditionAdapter` need `{ dialect }`,** for example `new KnexConditionAdapter({ dialect: 'postgres' })`. Allowed: `'postgres'` (also CockroachDB, Redshift), `'mysql'` (also MariaDB), `'sqlite'`, `'mssql'`. Oracle is not supported. `serialize()` does not take a dialect.

- A missing or unknown name, such as `'postgresql'`, throws in the constructor.
- The Knex adapter throws when the name does not fit the Knex client of the query. It cannot check a client it does not know. The Kysely and MikroORM adapters do not check the name, so a wrong one can select the wrong rows without an error. Take the name from the same configuration as the connection.
- With two kinds of database, create one adapter for each, and one `ConditionAdapterRegistry` for each: a registry holds one adapter per type.
- `$ilike` and `$notilike` are `ILIKE` for `'postgres'` and `LIKE` for the other dialects. Kendo text filters use these operators.
- MikroORM with `'mssql'` rewrites the escapes made by `escapeLikeValue()` (`\_` → `[_]`). An escape inside a hand-written character class, such as `[\_x]`, throws. The result is literal for string properties that MikroORM sends as `nvarchar`, its default for strings. A property with a custom `Type`, or a `varchar` column with its own collation, is sent as `varchar`: a character that the database's code page does not have arrives as `?` or as a similar letter, and the filter can match too few or too many rows. Never use such a filter for an update or delete. A custom type can extend `UnicodeStringType` from `@mikro-orm/mssql` and return `super.convertToDatabaseValue(value)` to avoid it.
- MikroORM with `'sqlite'` throws for every pattern operator with a backslash in the pattern. Use the Knex or Kysely adapter there.

### Knex Adapter (Serializer)

Converts a `Condition` to a function that applies WHERE clauses to a Knex QueryBuilder:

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
// applyConditions: (qb: Knex.QueryBuilder) => Knex.QueryBuilder

const results = await knex('users').modify(applyConditions)
```

### MikroORM Adapter (Serializer)

Converts a `Condition` to a MikroORM `FilterQuery<T>`:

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

MikroORM operator mapping notes:
- `$between` → `{ $gte: start, $lte: end }`
- `$notbetween` → `{ $or: [{ $lt: start }, { $gt: end }] }`
- `$notlike` → `{ $not: { field: { $like: value } } }`
- `$isnull` → `{ field: null }`
- For a relation, the value is the id, not an entity. Put a filter on the other table next to the converted condition: `em.find(Book, { $and: [where, { author: { name: 'Ann' } }] })`.

The Knex and Kysely adapters also work inside MikroORM. MikroORM 6: apply `KnexConditionAdapter` to `em.createQueryBuilder(Entity).select('id').getKnexQuery()` and await that query itself. Do not pass it to `em.getConnection().execute(query)`, which sends the text as `varchar` on SQL Server. MikroORM 7 has no `getKnexQuery()`: apply `KyselyConditionAdapter` to a query from `em.getKysely()`; on MySQL and MariaDB, call `await orm.connect()` once before the first `getKysely()`. Both use column names, not property names.

### Kendo Filter Adapter (Deserializer)

Converts Kendo UI DataSource filter objects into a `ConditionBuilder`:

```typescript
import { KendoFilterAdapter } from '@cleverjs/condition-builder'

const adapter = new KendoFilterAdapter()

// Simple filter
const builder = adapter.deserialize({
  field: 'name',
  operator: 'eq',
  value: 'John',
})
const condition = builder.build()

// Composite filter
const builder2 = adapter.deserialize({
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
})

// Continue building after deserialization
builder2.where('deletedAt').isNull()
const condition2 = builder2.build()
```

Kendo operator mapping:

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

An operator that needs a value throws when the value is missing. Of these operators, only `eq` and `neq` accept `null`. Only `in` accepts an array, and none accepts a plain object. A filter with both `logic` and `filters` is a group, and it throws when it also has `field` or `operator`. With `field` or `operator` and only one of `logic` and `filters`, it is read as a plain filter. If one of these four members is `null` or `undefined`, it counts as absent.

Pattern values are automatically escaped (`%`, `_`, `\` and `[`). The escaping is literal only where the query has `ESCAPE '\'` (Knex and Kysely add it) or where `\` is the default escape character (PostgreSQL, and MySQL without the SQL mode `NO_BACKSLASH_ESCAPES`). MikroORM adds no ESCAPE clause: for `'mssql'` its adapter rewrites the pattern, and for `'sqlite'` it throws for escaped patterns. "The `dialect` option" above says which properties are covered.

## Field Mapping

All adapters support a `fieldMapping` option to rename fields during serialization or deserialization.

### Deserialization (external → internal)

```typescript
const adapter = new KendoFilterAdapter()

const condition = adapter.deserialize(kendoFilter, {
  fieldMapping: {
    user_id: 'userId',
    created_at: 'createdAt',
  },
}).build()
// Fields 'user_id' → 'userId', 'created_at' → 'createdAt'
```

### Serialization (internal → external)

```typescript
const condition = ConditionBuilder.create()
  .where('userId').eq(123)
  .where('createdAt').gt('2023-01-01')
  .build()

const adapter = new MikroOrmConditionAdapter({ dialect: 'postgres' })
const where = adapter.serialize(condition, {
  fieldMapping: {
    userId: 'user_id',
    createdAt: 'created_at',
  },
})
// Fields 'userId' → 'user_id', 'createdAt' → 'created_at'
```

### Round-Trip (deserialize → serialize)

```typescript
const kendoAdapter = new KendoFilterAdapter()
const mikroAdapter = new MikroOrmConditionAdapter({ dialect: 'postgres' })

// 1. Kendo filter → internal condition (remap API fields → internal)
const condition = kendoAdapter.deserialize(kendoFilter, {
  fieldMapping: { user_id: 'userId', email_address: 'emailAddress' },
}).build()

// 2. Internal condition → MikroORM query (remap internal → DB columns)
const where = mikroAdapter.serialize(condition, {
  fieldMapping: { userId: 'user_id', emailAddress: 'email_address' },
})
```

Unmapped fields pass through unchanged.

## Custom Adapters

Implement `IConditionSerializer` (condition → external format) and/or `IConditionDeserializer` (external format → condition).

### Serializer (Condition → Target Format)

```typescript
import type { Condition, IConditionSerializer, ISerializationOptions } from '@cleverjs/condition-builder'

class MySerializer implements IConditionSerializer<MyQueryFormat> {
  public serialize(condition: Condition, options?: ISerializationOptions): MyQueryFormat {
    // First validateCondition(condition), then pruneEmptyGroups(condition): null means "no constraint".
    // Walk the tree. Use isConditionGroup(node) to tell the two apart, not `'$and' in node`:
    // - ConditionItem: { field, op, value }
    // - ConditionGroup: { $and: Condition[] } or { $or: Condition[] }
    //
    // Apply options.fieldMapping to remap field names if provided.
    // Return your target format.
  }
}
```

### Deserializer (Source Format → ConditionBuilder)

```typescript
import type { IConditionDeserializer, IDeserializationOptions } from '@cleverjs/condition-builder'
import { ConditionBuilder } from '@cleverjs/condition-builder'

class MyDeserializer implements IConditionDeserializer<MyFilterFormat> {
  public deserialize(input: MyFilterFormat, options?: IDeserializationOptions): ConditionBuilder {
    const builder = ConditionBuilder.create()

    // Parse your input format and call builder methods:
    // - builder.where('field').eq(value)
    // - builder.orGroup(g => g.where(...).where(...))
    // - builder.addCondition({ field, op, value })
    //
    // Apply options.fieldMapping to remap field names if provided.

    return builder  // Return the builder (not .build()), so callers can continue chaining
  }
}
```

### Full Adapter (both directions)

```typescript
import type { IConditionAdapter } from '@cleverjs/condition-builder'

class MyAdapter implements IConditionAdapter<MyFormat> {
  public serialize(condition: Condition, options?: ISerializationOptions): MyFormat { /* ... */ }
  public deserialize(input: MyFormat, options?: IDeserializationOptions): ConditionBuilder { /* ... */ }
}
```

### Registering via Plugin

```typescript
import type { IAdapterPlugin } from '@cleverjs/condition-builder'

const myPlugin: IAdapterPlugin = {
  type: 'my-adapter',
  serializer: new MySerializer(),
  deserializer: new MyDeserializer(),
}

const registry = new ConditionAdapterRegistry()
registry.registerPlugin(myPlugin)
```

## Adapter Registry

`ConditionAdapterRegistry` manages adapter instances. Create instances directly (DI-friendly) or use the factory function:

```typescript
import {
  ConditionAdapterRegistry,
  createConditionAdapterRegistry,
  AdapterType,
  KnexConditionAdapter,
} from '@cleverjs/condition-builder'

const dialect = 'postgres'

// Constructor with plugins
const registry = new ConditionAdapterRegistry([
  { type: AdapterType.KNEX, serializer: new KnexConditionAdapter({ dialect }) },
  { type: AdapterType.KENDO, deserializer: new KendoFilterAdapter() },
])

// Or factory function
const registry2 = createConditionAdapterRegistry([
  { type: AdapterType.KNEX, serializer: new KnexConditionAdapter({ dialect }) },
])

// Or empty registry + manual registration
const registry3 = new ConditionAdapterRegistry()
registry3.register(AdapterType.KNEX, new KnexConditionAdapter({ dialect }))
registry3.register('custom', mySerializer, myDeserializer)

// Retrieve
const knexAdapter = registry.getSerializer(AdapterType.KNEX)
const kendoAdapter = registry.getDeserializer(AdapterType.KENDO)

// Query
registry.hasSerializer(AdapterType.KNEX)    // boolean
registry.hasDeserializer(AdapterType.KENDO)  // boolean
registry.getRegisteredTypes()                // string[]

// Cleanup
registry.unregister(AdapterType.KNEX)
registry.clear()
```

Predefined type constants: `AdapterType.KNEX`, `AdapterType.MIKROORM`, `AdapterType.KENDO`.

### NestJS Integration

```typescript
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

## Type Imports

```typescript
// Core condition types
import type { Condition, ConditionGroup, ConditionItem } from '@cleverjs/condition-builder'

// Value types
import type { SimpleValue, ComparisonValue, BetweenValue, Range, SimpleValueArray } from '@cleverjs/condition-builder'

// Operator types
import type { Operator, BasicOperator, ComparisonOperator, PatternOperator, ArrayOperator, BetweenOperator, NullOperator } from '@cleverjs/condition-builder'

// Adapter interfaces (for custom adapters)
import type { IConditionSerializer, IConditionDeserializer, IConditionAdapter, IAdapterPlugin } from '@cleverjs/condition-builder'

// Descriptor type (for object notation)
import type { WhereDescriptor } from '@cleverjs/condition-builder'

// Adapter options
import type { SqlDialect, ISqlAdapterOptions, ISerializationOptions } from '@cleverjs/condition-builder'
```
