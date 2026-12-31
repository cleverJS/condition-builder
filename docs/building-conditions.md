# Build conditions in code

A condition says which rows a query selects. It is a plain object, such as `{ field: 'status', op: '$eq', value: 'active' }`. An [adapter](adapters.md) turns it into the `WHERE` part of a query. `ConditionBuilder` writes these objects for you: it checks every value when you add it, and TypeScript checks the field names.

This page is for conditions that your own code decides. A filter that a browser sends goes through another class, which also checks the field names: see [Filters from a client](client-filters.md).

- [The common cases](#the-common-cases)
- [A value from a request](#a-value-from-a-request)
- [The forms of `create()` and `where()`](#the-forms-of-create-and-where)
- [Combine conditions with OR](#combine-conditions-with-or)
- [Operators](#operators)
- [Test for NULL](#test-for-null)
- [Let TypeScript check names and values](#let-typescript-check-names-and-values)
- [Go on from an existing condition](#go-on-from-an-existing-condition)
- [What `build()` returns](#what-build-returns)
- [What the builder refuses](#what-the-builder-refuses)

## The common cases

Most conditions name one row by its key, or a few fields that must all match. Pass an object to `create()`, and call `build()` to get the condition:

```typescript
import { ConditionBuilder } from '@cleverjs/condition-builder'

interface IUser {
  id: number
  status: string
  age: number
  deletedAt: Date | null
}

const byId = ConditionBuilder.create<IUser>({ id: 7 }).build()
// { field: 'id', op: '$eq', value: 7 }

const active = ConditionBuilder.create<IUser>({ status: 'active', deletedAt: { $isnull: true } }).build()
// { $and: [
//   { field: 'status', op: '$eq', value: 'active' },
//   { field: 'deletedAt', op: '$isnull' },
// ] }
```

`null` is not a value here. `{ deletedAt: null }` throws, and so does `eq(null)`: [Test for NULL](#test-for-null) says why.

The type parameter `<IUser>` is optional. With it, TypeScript knows the field names: see [Let TypeScript check names and values](#let-typescript-check-names-and-values).

In this object form, the kind of the value decides the operator:

```typescript
const condition = ConditionBuilder.create<IUser>({
  id: 7, // a plain value: the field equals it
  status: ['active', 'invited'], // a list: the field is one of these values
  age: { $gte: 18, $lte: 65 }, // an object: its keys are operators, and all of them must hold
}).build()
```

`CB` is a second name for `ConditionBuilder`, for code with many conditions: `CB.create({ id: 7 }).build()`.

## A value from a request

> [!WARNING]
> In the object form, an object is read as operators. Do not put a value there that came from a request and that nothing has checked.

A client can send `{ "$ne": 0 }` where your code expects an id. Then `create({ id: body.id })` means "every row whose id is not 0", and a delete with this condition removes them all. Give such a value to a method that takes only a plain value:

```typescript
const condition = ConditionBuilder.create<IUser>().where('id').eq(idFromRequest).build()
```

`eq()` throws for an object, so no row is touched. A check of the request body, such as "`id` must be an integer", protects the object form too. But then the delete depends on a check in another file.

What `eq()` throws is a plain `Error`, as for every call of the builder: [What the builder refuses](#what-the-builder-refuses) says why. The client then gets a 500. For a 400, check the value before the call, or add it as data. `addCondition()` reads an item, refuses an object as its value too, and throws the error class for bad input. Its message names the field as your code wrote it:

```typescript
const condition = ConditionBuilder.create<IUser>().addCondition({ field: 'id', op: '$eq', value: idFromRequest }).build()
```

Neither of the two replaces a check of the value. Both take a boolean without an error. `eq()` throws for `null`, but `addCondition()` reads data, and in data `null` with `$eq` means `IS NULL`: the condition then selects the rows that have no id, or no tenant. Before the call, make sure that the value is what you expect, for example an integer.

## The forms of `create()` and `where()`

`create()` without arguments starts an empty builder, and `where()` adds a condition to it. `create()` with arguments is a short way to start with the first condition. Both take the same three forms:

| Form | Example | Use it when |
|---|---|---|
| An object | `where({ status: 'active', age: { $gte: 18 } })` | several fields must match, mostly with "equals" |
| A field, then a method | `where('age').gte(18)` | you want one operator, or the value comes from outside |
| A field, an operator, a value | `where('age', '$gte', 18)` | the operator is chosen by data |

`where(field)` alone returns a `FieldBuilder`, which has a method for each operator. It adds nothing until one of them is called. Each method returns the builder, so the calls form a chain. The three forms can be mixed:

```typescript
const condition = ConditionBuilder.create<IUser>({ status: 'active' })
  .where('age').gte(18)
  .where('deletedAt', '$isnull')
  .build()
// { $and: [
//   { field: 'status', op: '$eq', value: 'active' },
//   { field: 'age', op: '$gte', value: 18 },
//   { field: 'deletedAt', op: '$isnull' },
// ] }
```

Every `where()` on the builder narrows the result: all conditions must hold.

Inside the object form, an operator can also be written as `{ op: '$gte', value: 18 }` in place of `{ $gte: 18 }`. Both mean the same. The two ways cannot be mixed: `{ op: '$gte', value: 18, $lte: 65 }` throws, because `$lte` would be lost.

## Combine conditions with OR

For alternatives, open a group with `orGroup()`. The conditions that the callback adds are joined with OR:

```typescript
const condition = ConditionBuilder.create<IUser>()
  .where('status').eq('active')
  .orGroup((group) => group.where('age').lt(18).where('age').gt(65))
  .build()
// { $and: [
//   { field: 'status', op: '$eq', value: 'active' },
//   { $or: [
//     { field: 'age', op: '$lt', value: 18 },
//     { field: 'age', op: '$gt', value: 65 },
//   ] },
// ] }
```

`andGroup()` does the same with AND. You need it inside an `orGroup()`, when one alternative has several parts:

```typescript
interface IStaff {
  role: string
  level: number
  department: string
}

const condition = ConditionBuilder.create<IStaff>()
  .orGroup((either) =>
    either
      .andGroup((admin) => admin.where('role').eq('admin').where('department').in(['it', 'security']))
      .andGroup((manager) => manager.where('role').eq('manager').where('level').gte(3))
  )
  .build()
```

This selects the admins of two departments, and the managers from level 3.

- **Several operators on one field stay together.** `where({ age: { $gte: 18, $lte: 65 } })` inside an `orGroup()` is one alternative, "from 18 to 65", and not two.
- **A group without conditions changes nothing.** If the callback adds nothing, `build()` leaves the group out.
- **Groups nest up to 50 levels.** `ConditionBuilder.MAX_NESTING_DEPTH` holds the number. A deeper group throws.
- **The callback must not be `async`.** The group is closed when the callback returns. What an `async` callback adds after its first `await` lands outside the group, joined with AND, and a `build()` that runs before does not have it at all. Nothing throws.

## Operators

| Method | Operator | Value | Selects the rows where the field |
|---|---|---|---|
| `eq(value)` | `$eq` | text, number, boolean, `Date` | equals the value |
| `ne(value)` | `$ne` | the same | differs from the value |
| `gt(value)`, `gte(value)` | `$gt`, `$gte` | text, number, `Date` | is greater, or greater or equal |
| `lt(value)`, `lte(value)` | `$lt`, `$lte` | text, number, `Date` | is less, or less or equal |
| `in(values)` | `$in` | a list of text or numbers, not empty | is one of the values |
| `notIn(values)` | `$notin` | the same | is none of the values |
| `between(start, end)` | `$between` | text, number or `Date`, twice | lies between the two, both included |
| `notBetween(start, end)` | `$notbetween` | the same | is less than `start` or greater than `end` |
| `like(pattern)` | `$like` | text | matches the pattern |
| `notLike(pattern)` | `$notlike` | text | does not match the pattern |
| `ilike(pattern)` | `$ilike` | text | matches the pattern, without regard to letter case on PostgreSQL |
| `notIlike(pattern)` | `$notilike` | text | does not match it, in the same way |
| `isNull()` | `$isnull` | none | is `NULL` |
| `isNotNull()` | `$notnull` | none | is not `NULL` |

A `FieldBuilder` has one more method, `and()`. It returns the builder and adds nothing.

**A pattern** is text in which `%` stands for any characters and `_` for one character. A backslash makes the next character literal, and a single backslash at the end means a backslash. Write `\[` for a bracket: on SQL Server a `[` alone [starts a set of characters](adapters.md#what-differs-between-the-databases). To search for text that a user typed, escape it first. Otherwise a `%` in it matches everything:

```typescript
import { ConditionBuilder, escapeLikeValue } from '@cleverjs/condition-builder'

const typed = '100%'
const condition = ConditionBuilder.create().where('name').ilike(`%${escapeLikeValue(typed)}%`).build()
// { field: 'name', op: '$ilike', value: '%100\\%%' }
```

On other databases than PostgreSQL, `$ilike` is an ordinary `LIKE`, and the column decides about letter case. [Text search](adapters.md#text-search) has the details for each database.

**A row whose field is `NULL`** is selected only by `isNull()`. `ne('x')`, `notIn([...])`, `notBetween(...)` and `notLike(...)` leave it out, as SQL does. When you want these rows too, write `.orGroup((g) => g.where('status').ne('x').where('status').isNull())` in place of `.where('status').ne('x')`.

**Other values** are refused: `NaN`, an infinity, an invalid `Date`, a `bigint`, an object, a `Buffer`, an entity of an ORM, an expression of a query builder. [Values a condition cannot hold](condition-format.md#values-a-condition-cannot-hold) says what to write for each.

## Test for NULL

`isNull()` and `isNotNull()` test whether a field has a value. They take no argument:

```typescript
const condition = ConditionBuilder.create<IUser>()
  .where('deletedAt').isNull()
  .where('status').isNotNull()
  .build()
// { $and: [{ field: 'deletedAt', op: '$isnull' }, { field: 'status', op: '$notnull' }] }
```

In the object form, `{ deletedAt: { $isnull: true } }` tests for `NULL`, and `{ deletedAt: { $notnull: true } }` for the opposite. The value is a flag: `false` turns the test around, and `undefined` throws, so that a forgotten flag does not count as `true`. `where('deletedAt', '$isnull', flag)` and `{ op: '$isnull', value: flag }` do not notice it: there `undefined` means `IS NULL`, because an item without a value is passed on in this way.

**`null` as a value throws.** The builder cannot tell "find the rows without a tenant" from "the tenant was forgotten", and the second one would select the wrong rows without any error. So every call that is written in code refuses `null` with `$eq` and `$ne`:

```typescript
const tenantId = JSON.parse('null') // a value without a type, and null by mistake
ConditionBuilder.create().where('tenantId').eq(tenantId)
// Error: condition (field 'tenantId'): $eq does not accept null. For IS NULL use isNull(), or { $isnull: true } in the object form
```

The same holds for `ne(null)`, `{ tenantId: null }`, `{ tenantId: { $eq: null } }` and `where('tenantId', '$eq', null)`. The types refuse `null` too, so under `strict` the compiler already shows a variable that can be `null`. A field whose own type allows `null`, such as `deletedAt: Date | null`, takes a `Date` there. A value of the type `any` passes the compiler, and only the error at run time is left.

**A variable that is `null` on purpose** needs one more word in the code. Take a category that is `string | null`, where `null` stands for "without a category":

```typescript
import { type Condition, ConditionBuilder } from '@cleverjs/condition-builder'

function inCategory(categoryId: string | null): Condition {
  return ConditionBuilder.create().where({ categoryId: categoryId ?? { $isnull: true } }).build()
}
// inCategory('books') gives { field: 'categoryId', op: '$eq', value: 'books' }
// inCategory(null) gives { field: 'categoryId', op: '$isnull' }
```

`??` also takes `undefined`. So use this form only where the type of the variable has no `undefined`. Otherwise a value that was forgotten becomes `IS NULL` again. Where it can be `undefined`, write `categoryId === null ? { $isnull: true } : categoryId`: `undefined` then reaches the builder, which throws.

Data keeps `null`. A condition that was stored or sent can hold `{ field: 'deletedAt', op: '$eq', value: null }`, and `from()`, `addCondition()` and every adapter read it as `IS NULL`: see [What a condition means](condition-format.md#what-a-condition-means). [Why `null` in code is an error](adr/0005-null-in-code-is-an-error.md) has the reasons.

## Let TypeScript check names and values

Give the builder the type of your rows. TypeScript then refuses a field that the type does not have, and a plain value of the wrong type:

```typescript
ConditionBuilder.create<IUser>({ status: 'active', age: [18, 21] })

// @ts-expect-error 'stauts' is not a field of IUser
ConditionBuilder.create<IUser>({ stauts: 'active' })

// @ts-expect-error 'age' is a number
ConditionBuilder.create<IUser>({ age: 'old' })

// @ts-expect-error 'email' is not a field of IUser
ConditionBuilder.create<IUser>().where('email')
```

Without the type parameter, `create()` accepts every field name. There is one trap. When `create()` gets an object or a field and no type parameter, TypeScript takes the fields of that call for the whole type. A `where()` with another field then does not compile:

```typescript
// @ts-expect-error TypeScript has inferred a type with the one field 'status'
ConditionBuilder.create({ status: 'active' }).where('age')

ConditionBuilder.create<IUser>({ status: 'active' }).where('age') // name the type,
ConditionBuilder.create().where({ status: 'active' }).where('age') // or start with an empty create()
```

The value of an operator is checked against the operator, with or without the type parameter. It is not checked against the type of the field:

```typescript
// @ts-expect-error $like takes text
ConditionBuilder.create<IUser>({ status: { $like: 5 } })

// @ts-expect-error gt() takes text, a number or a Date
ConditionBuilder.create<IUser>().where('age').gt(true)

ConditionBuilder.create<IUser>().where('age').gt('ten') // compiles: gt() takes text
```

At run time the builder checks the values again, because a value can have another type than TypeScript believes.

## Go on from an existing condition

`ConditionBuilder.from()` makes a builder from a condition that exists already: one that was stored, or one that another function built. It copies the condition and checks it, so the original stays as it is.

```typescript
import { type Condition, ConditionBuilder } from '@cleverjs/condition-builder'

const stored: Condition = {
  $or: [
    { field: 'status', op: '$eq', value: 'active' },
    { field: 'status', op: '$eq', value: 'invited' },
  ],
}

const condition = ConditionBuilder.from(stored).where('tenantId').eq(7).build()
// { $and: [
//   { $or: [{ field: 'status', ... }, { field: 'status', ... }] },
//   { field: 'tenantId', op: '$eq', value: 7 },
// ] }
```

A `where()` after `from()` always narrows the result, also when the condition is an `$or` group, as here. The same holds for the builder that a deserializer returns.

To join two conditions that are built already, put them into one group and pass it to `from()`:

```typescript
const both = ConditionBuilder.from({ $and: [byId, active] }).build()
```

`addCondition()` adds one item that is written out as an object, such as `{ field: 'role', op: '$in', value: ['admin', 'editor'] }`. It checks the item as `from()` does. It does not take a group.

[The condition format](condition-format.md) describes these objects and what the check refuses.

## What `build()` returns

| The builder holds | `build()` returns |
|---|---|
| one condition | the item itself, without a group around it |
| several conditions | a group: `{ $and: [...] }` |
| nothing, or only empty groups | `{ $and: [] }` |

`build()` returns a new copy each time, so you can go on with the builder afterwards.

**An empty condition limits nothing.** An adapter writes no `WHERE` for it, so the query reads, updates or deletes every row. When a condition is put together from optional parts and then used for a write, check it first:

```typescript
import { ConditionBuilder, pruneEmptyGroups } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create<IUser>().build()
if (pruneEmptyGroups(condition) === null) {
  throw new Error('Refusing to change every row')
}
```

`pruneEmptyGroups()` returns `null` when nothing in the condition limits the query.

## What the builder refuses

The builder throws at the call that adds the bad part, not later in the query. The message names the field, for example `condition (field 'age'): $gt requires a comparable value (string|number|Date)`.

**`create()`, `where()`, the operator methods, `andGroup()` and `orGroup()` throw a plain `Error`.** These calls stand in your code, so what is wrong in them is a mistake of the service, not of its client. Take `.where('tenantId').eq(tenantId)` with a `tenantId` that is `undefined`. If that were an error for bad input, the service would answer "your request is wrong", and nobody would look for the bug. They refuse:

- A value that the operator does not take: see the table in [Operators](#operators). `undefined` is refused for every operator that takes a value.
- `null` in `eq()` and `ne()`, in every form: see [Test for NULL](#test-for-null). To test for `NULL`, call `isNull()` or `isNotNull()`.
- A forgotten operator or flag: `where('age', operator, 18)` or `where('age', operator)` with an `operator` that is `undefined`, and `{ deletedAt: { $isnull: flag } }` with a `flag` that is `undefined`, also for `$notnull`.
- An operator key beside `op`: `{ age: { op: '$gte', value: 18, $lte: 65 } }`.
- An empty list in `in([])` and `notIn([])`. In code, an empty list is nearly always a mistake. If your list can be empty, decide before the call what that means. To say "no row" on purpose, add the item with `addCondition({ field: 'id', op: '$in', value: [] })`, which accepts it.
- An operator that does not exist, and an object without operators: `where({ age: {} })`.
- A field name that is empty, starts with `$`, contains `*` or `?`, or is `__proto__`. [Library workarounds](library-workarounds.md#names-that-a-library-reads-in-its-own-way) says why.
- A group deeper than 50 levels.
- A built condition where the object form belongs: `create(condition)` or `where(condition)`. The message says to use `from()`.
- Arguments that fit none of the three forms, such as `create('age')`.

After such an error, do not go on with the same builder. What the call added before the faulty part stays in it: `where({ status: 'active', age: undefined })` throws for `age` and keeps the condition on `status`.

**`from()` and `addCondition()` throw a `ConditionInputError`,** a class that the package exports. They read a condition that was stored or sent, and what is wrong in it is data. A service answers this class with a 400: [Answer a bad filter with a 400](client-filters.md#answer-a-bad-filter-with-a-400) shows how. [What the check refuses](condition-format.md#what-the-check-refuses) has their rules.
