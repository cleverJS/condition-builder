# Filters from a client

A grid in the browser lets the user filter the rows, and sends the filter to the server. The server has to turn it into a query. A filter is input from outside, and five things go wrong when it is passed on as it is:

- **The client names the column.** A filter "`passwordHash` starts with `a`" answers with rows or without them, also when the response never shows that column. Letter by letter, a caller reads a hidden value this way.
- **The client chooses `or`.** If the server puts its own condition, such as "only the rows of this customer", beside the client's tests, a filter with `or` gets around it.
- **The text of the user is read as a pattern.** A search for `100%` finds every text with `100` in it.
- **The filter is as large as the client likes.** A thousand levels or a hundred thousand values reach the database.
- **The client chooses the type of a value.** It can send a number where the column holds text. Some databases then convert the column and not the value, and their answer can depend on rows that the caller may not see.

`KendoFilterAdapter` reads such a filter and turns it into a [condition](condition-format.md). It demands the list of fields that the client may use, it keeps the server's own conditions outside the client's `or`, and it escapes the text. It limits the size, and it gives every value a type that the server chose. This page shows how to use it safely.

The adapter reads the filter format of [Kendo UI](https://www.telerik.com/kendo-ui), a set of UI components whose grid sends its filter as an object: `{ field, operator, value }` for one test, and `{ logic: 'and' | 'or', filters: [...] }` for a group of them. For another format, write a [deserializer of your own](custom-adapters.md#a-deserializer).

- [The call](#the-call)
- [Say which fields a client may use](#say-which-fields-a-client-may-use)
- [Take the names in any letter case](#take-the-names-in-any-letter-case)
- [Check the field of a sort with the same list](#check-the-field-of-a-sort-with-the-same-list)
- [Give a value its type](#give-a-value-its-type)
- [Bring a value into the form in which it is stored](#bring-a-value-into-the-form-in-which-it-is-stored)
- [Add the server's own condition](#add-the-servers-own-condition)
- [Answer a bad filter with a 400](#answer-a-bad-filter-with-a-400)
- [Limit the size of a filter](#limit-the-size-of-a-filter)
- [The Kendo operators](#the-kendo-operators)
- [What counts as a group](#what-counts-as-a-group)
- [Use the real adapter in tests](#use-the-real-adapter-in-tests)

## The call

Most services have many lists and one way to filter them. So write one function, and let each route pass its own fields:

```typescript
import { type AllowedFields, type Condition, ConditionBuilder, type FieldTypes, KendoFilterAdapter, type KendoFilter } from '@cleverjs/condition-builder'

const kendo = new KendoFilterAdapter({ maxDepth: 5, maxValues: 500 })

function toCondition(filter: KendoFilter | undefined, fields: AllowedFields, tenantId: number, types?: FieldTypes): Condition {
  const builder = filter ? kendo.deserialize(filter, { fields, types }) : ConditionBuilder.create()

  return builder.where('tenantId').eq(tenantId).build()
}
```

A route calls it with the names of its own grid:

```typescript
const USER_FIELDS = ['name', 'status', { EntryId: 'id' }]

const condition = toCondition(body.filter, USER_FIELDS, session.tenantId)
```

The last parameter, `types`, is optional. [Give a value its type](#give-a-value-its-type) says which fields need one.

`deserialize()` returns a [builder](building-conditions.md), not a condition. So the function can add the condition of the server before `build()`. Here that is `tenantId`, which stands for whatever limits the rows of this caller. `eq()` throws when that value is `undefined` or `null`, so a tenant that is missing stops the request and does not select the rows without a tenant. The result goes to an [adapter](adapters.md), which writes the query.

The adapter keeps nothing between calls but the two [limits](#limit-the-size-of-a-filter) of its constructor. One instance serves the whole service.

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
| `anyCase(['name', { EntryId: 'id' }])` | `name` and `EntryId`, in any letter case. `NAME` becomes `name`, and `entryid` becomes `id` |

- **The names in the list are the names that the client sends.** With `{ EntryId: 'id' }` the client sends `EntryId`. It may not send `id`, unless the list names `id` too: `['id', { EntryId: 'id' }]`.
- **The names are compared exactly,** letter case included. [`anyCase()`](#take-the-names-in-any-letter-case) marks a list whose names are compared without regard to letter case.
- **A field that is not allowed throws a `ConditionInputError`.** Its message names the field as the client sent it. It does not show the list, and it never shows the name on the right side of a map.
- **An empty list allows no field.** A filter without tests, such as `{ logic: 'and', filters: [] }`, still passes.
- **The list belongs to one call.** A route for administrators passes a longer list than a route for everybody.

A mistake in the list is a mistake in your code. It throws a plain `Error` on every call of `deserialize()`, also for an empty filter. So the first request with a filter shows it. A request without a filter does not reach `deserialize()` in the function above, so try each route once with a filter. These are the mistakes:

- `fields` is missing or has another type.
- `fieldMapping` is passed. It is an option of `serialize()` only. For `deserialize()`, a map of names belongs into `fields`, and the message says so.
- A name is one that no condition may hold, on either side of a map: it starts with `$`, contains `*` or `?`, or is `__proto__`.
- One name of the client has two different targets, as in `['id', { id: 'entry_id' }]`. The same entry twice is accepted, because lists are often put together from parts.

> [!WARNING]
> `'*'` switches the check off. Use it only where the caller may know every column that the query reaches, such as an export for staff. Never write it in a function that many routes share: the code compiles, the tests stay green, and every one of these routes lets the client name any column.

Three more things to know about `'*'`:

- It is read only from your list. A client that sends a field named `*` is refused.
- Some names are refused also with `'*'`: a name that starts with `$`, contains `*` or `?`, or is `__proto__`. A query library or a driver would read them as something else. [Library workarounds](library-workarounds.md#names-that-a-library-reads-in-its-own-way) has the details.
- With `'*'` a client can also name a column of another table that the query joins, through Knex and Kysely, and through MikroORM too. With a list such a name is refused. A name that the query library or the database refuses, such as one with three dots through Kysely, fails there, which is a 500.

Do not build the list from the request, for example from the columns that the client asks to see. A list that the client writes is no list.

**What the list does not do.** It limits names, nothing else:

- **A value is not compared with the column,** unless you name the type of the field. Without a type, a filter `EntryId eq 'abc'` passes, and the database decides what happens. PostgreSQL and SQL Server refuse the query, which reaches the client as a 500. MySQL reads such a text as 0 and selects the rows with 0. `isempty` compares with the empty text, which SQL Server and MySQL read as 0. [Give a value its type](#give-a-value-its-type) turns these into a 400.
- **Rows are not limited.** A client may filter by `status` and still must see only its own rows. That is the job of [the server's own condition](#add-the-servers-own-condition).
- **The sort and the columns of the response are other parts of the request.** For the sort, see [Check the field of a sort with the same list](#check-the-field-of-a-sort-with-the-same-list).

## Take the names in any letter case

One client sends `firstName`, and another one `FirstName`. `anyCase()` marks a list. The names of a marked list are compared without regard to letter case:

```typescript
import { anyCase } from '@cleverjs/condition-builder'

const PERSON_FIELDS = anyCase(['firstName', 'status', { EntryId: 'id' }])

const condition = kendo.deserialize(filter, { fields: PERSON_FIELDS }).build()
// FIRSTNAME eq 'Ann'   gives { field: 'firstName', op: '$eq', value: 'Ann' }
// entryid eq 7         gives { field: 'id', op: '$eq', value: '7' }
// lastName eq 'Lee'    throws a ConditionInputError: Field 'lastName' is not allowed
```

- **The condition gets the name as the list writes it,** and never as the client wrote it. That is `firstName` for `FIRSTNAME`, and the right side of a map for a renamed field. So the query has one spelling, whatever the client sent.
- **`anyCase()` takes every form that `fields` takes:** a list, a map, a `Set`, and a list with `'*'`. With `'*'`, a name that the list does not hold in any letter case passes as the client sent it.
- **One marked list serves the filter and the sort.** `deserialize()`, `resolveField()` and `resolveValue()` read the mark from the list. Give all of them the same constant, and they cannot disagree about a name. A helper of your own that passes `fields` on needs no change.
- **The list is read and checked when `anyCase()` is called.** A mistake in it throws a plain `Error` there, with the rules of the section above. For a constant of a module that is the start of the service, and not the first request. A later change of the list that you passed in has no effect.
- **Two names that differ only in letter case must have one target.** `anyCase(['id', { ID: 'id' }])` is accepted. `anyCase(['firstName', 'FirstName'])` throws, and the message names both spellings: a plain name is its own target, so these are two targets.
- **A key of `types` stays the exact name in the condition:** `{ firstName: 'text' }` for the list above. The key `firstname` throws, and the message says which name to write. With `'*'`, a name that the list does not hold reaches the condition in the letter case of the client, so a type fits only one spelling of it. Put a field that needs a type into the list.
- **An error names the field as the client wrote it.**
- **A marked list is one value.** It cannot stand inside another list, and it cannot be spread into one. To add names, keep the plain names in a constant and mark each list: `anyCase([...PERSON_NAMES, 'lastLogin'])`.

[ADR 0009](adr/0009-a-mark-on-the-list-for-names-in-any-letter-case.md) says why this is a mark on the list and not an option of `deserialize()`.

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

A list that [`anyCase()`](#take-the-names-in-any-letter-case) marked cannot be spread. Spread the plain names, and mark the longer list:

```typescript
const PERSON_NAMES = ['firstName', 'status', { EntryId: 'id' }]

const column = resolveField(sort.field, anyCase([...PERSON_NAMES, 'lastLogin']))
// 'LASTLOGIN' gives 'lastLogin', and 'ENTRYID' gives 'id'
```

## Give a value its type

A client sends its values as JSON, so the client chooses their type: `15` or `"15"`, `true` or `"true"`. The adapter does not pass that choice on. The server decides the type of every value.

**Without a type from you, a number or a boolean of the client becomes text.** This page calls a boolean a flag. `15` reaches the condition as `'15'`, `1.5` as `'1.5'`, `true` as `'1'` and `false` as `'0'`. A number is written with its digits and never with an exponent: `0.0000005` becomes `'0.0000005'`. This holds for a number with `eq`, `neq`, `gt`, `gte`, `lt`, `lte` and in the list of `in`, and for a flag with `eq` and `neq`. It is always on, and no option switches it off.

The reason is how a database compares a column of text with a number. SQL Server does not convert the number. It converts the column, row by row, and it may do that before the other conditions of the query are applied. MySQL does the same in an `update` and a `delete`. The answer can then depend on rows that the caller may not see. PostgreSQL does not convert the column: there such a filter was an error through MikroORM, and through Knex and Kysely it was compared as text already. A text value does not have this effect on any of the four databases: they convert the value, once. So the risk is closed for every filter that goes through `deserialize()`, as long as you give no field a type that its column does not have.

**The option `types` gives a field its real type:**

```typescript
import { type FieldTypes } from '@cleverjs/condition-builder'

const PRODUCT_FIELDS = ['title', 'price', 'paid', 'createdAt', { EntryId: 'id' }]
const PRODUCT_TYPES: FieldTypes = { id: 'integer', price: 'number', paid: 'boolean', createdAt: 'date' }

const condition = kendo.deserialize(filter, { fields: PRODUCT_FIELDS, types: PRODUCT_TYPES }).build()
// EntryId eq 15     gives { field: 'id', op: '$eq', value: 15 }
// EntryId eq '15'   gives the same: the text is read as a number
// EntryId eq 1.5    throws a ConditionInputError, because the column holds whole numbers
// title eq 15       gives { field: 'title', op: '$eq', value: '15' }, because title has no type
// price gt 'abc'    throws a ConditionInputError
// createdAt gte '2026-03-01T10:30:00Z'   gives a Date
```

- **The key is the name that the condition gets:** `id`, and not `EntryId`. A type describes the column, and several names of a client can lead to one field.
- **A field without an entry gets text,** and so does a field with the type `'text'`. They differ in one value: a flag. Without a type `true` becomes `'1'`, which a flag column of all four databases reads. With `'text'` it becomes the word `'true'`, for a column of text that keeps the words.
- **`types` belongs to one call, as `fields` does.** The function `toCondition()` at the top of this page passes it on beside `fields`.

| Type | The client may send | The condition gets |
|---|---|---|
| none | text, a number, a flag | text. `true` gives `'1'`, `false` gives `'0'` |
| `'text'` | the same | text. `true` gives `'true'`, `false` gives `'false'` |
| `'number'` | a number, or a text that is a plain decimal number, such as `'15'` or `'-1.5'` | a number |
| `'integer'` | a whole number from -2147483648 to 2147483647, or a plain text with one, such as `'15'` or `'15.0'` | a number |
| `'bigint'` | a whole number from -9223372036854775808 to 9223372036854775807, or a text with only its digits: `'15'`, and not `'15.0'`. Beyond 2^53 only the text | a text with its digits, such as `'15'` |
| `'boolean'` | `true`, `false`, `'true'`, `'false'` | a boolean |
| `'date'` | a day, such as `2026-03-01` | the same text |
| `'date'` | a moment with its time zone, such as `2026-03-01T10:30:00Z` | a `Date` |

- **Another value throws a `ConditionInputError`.** The client gets a 400 in place of an error of the database. The message names the field as the client sent it, the operator and what is wanted.
- **`'number'` is for values that JavaScript holds exactly.** A text with a whole number beyond 2^53 is refused. A text with more than about 15 digits, such as `'1.123456789012345678'`, is rounded, and nothing reports it. Leave a field with such fractions without a type: as text they stay exact. This is about the digits of a value, not about what the column could hold. A price with two decimal places is no such value.
- **`'integer'` is for a column `integer` or `int`,** which holds 32 bits on PostgreSQL, SQL Server and MySQL. A fraction or a larger number is refused, so it is a 400 and never an error of the database. The price is a filter such as `qty gt 1.5`: with `'number'` it finds its rows on SQL Server and through MikroORM, and with `'integer'` it is refused. You choose. SQLite keeps larger numbers in such a column: use `'bigint'` there.
- **`'bigint'` is for a column `bigint`.** The condition gets the digits as text, also for a small number, because JavaScript holds a whole number exactly only up to 2^53. Every database compares the text with the column as a number. A client must send a larger id as text too: `JSON.parse()` turns the number `9007199254740993` into `9007199254740992`, which can be the id of another row. So a number beyond 2^53 is refused, and the message asks for text. `'integer'` is the wrong type here, because it refuses every id above 2147483647.
- **A primary key gets the type of its column:** `'integer'` for `int`, and `'bigint'` for `bigint`. Do not give `'bigint'` to every key to be safe: on an `int` column, an id above 2147483647 is then an error of the database on PostgreSQL and SQL Server. An `int unsigned` of MySQL holds more than `'integer'` takes, so it gets `'bigint'`.
- **A `smallint` or a `tinyint` takes `'integer'` too.** The type does not know the smaller range. On PostgreSQL through Knex and Kysely, a number such as 40000 stays an error of the database for a `smallint`.
- **There is no type for other kinds of columns,** such as an id that is a GUID. Such a field is text. A value that does not fit the column stays an error of the database, so check its form before `deserialize()` where a 400 matters.
- **A text with the character NUL is refused,** with every operator, with the type `'text'` and without a type. JSON writes it as `\u0000`. PostgreSQL takes no such text, and the rule is the same for every database.
- **A list of `in` takes text and numbers only.** A flag in it is refused, with a type and without one.
- **A field with the type `'number'`, `'integer'`, `'bigint'`, `'boolean'` or `'date'` refuses the text operators:** `contains`, `startswith`, `endswith`, their negations, `isempty`, `isnotempty`, `isnullorempty` and `isnotnullorempty`.
- **`null` with `eq` and `neq`, `isnull` and `isnotnull` work for every type.** `in` reads each value of its list by the type of the field.

**What `'date'` does.** It treats a day and a moment differently, and it refuses what is neither:

- **A moment becomes a `Date`.** It is a day, a `T`, a time and a time zone: `Z`, or an offset such as `+02:00`. `2026-03-01T10:30:00.000Z`, which `JSON.stringify()` makes of a `Date`, is one. Your code stores a moment as a `Date` too, and a query library writes both by the same clock. So the time zone of the process makes no difference: the filter finds the rows that the library stored. The text does not always do that: see the table below. A `Date` holds milliseconds, so further digits are cut. SQL Server has a limit of its own: see the paragraph below this list.
- **A day stays text.** As a `Date` it would be midnight in UTC. In a process outside UTC, a library can write that as another day or with a time, and the filter misses its row. Store the day as text too: a process west of UTC can write a `Date` there as the day before.
- **For a column of moments, a day means its midnight.** `createdAt lte 2026-03-01` ends at the first moment of that day and leaves out the rest of it, and `eq` finds only a row of midnight. In a `timestamptz` column of PostgreSQL, it is midnight in the time zone of the database session, so the same filter can find other rows in another session. Let the client send moments for such a column: `gte` the first moment, and `lt` the first moment after the range.
- **For a column of days, name `'date'` only when the client sends days.** A date picker can send the midnight of its user as a moment, such as `2026-03-01T05:00:00.000Z` for 1 March in New York. On SQL Server through Knex and Kysely, `eq` with this moment finds nothing in a column of days, and `gte` loses the day that the user picked. On the other databases, the result can depend on the time zone of the process.
- **A time without a time zone is refused,** as in `2026-03-01T10:30:00`. Nobody knows which moment it means. If your columns hold the time of a wall clock on purpose, leave the field without a type. Its text then goes to the database as it is.
- **A day that does not exist is refused,** and so is a year before 1753 or after 9999. The driver of SQL Server takes no `Date` outside these years. In a process outside UTC, the hours at the two ends can still be an error of the database, because the clock of the process shows another year there. That matters if you store `9999-12-31T23:59:59Z` for "no end" and a client filters by it.
- **A list of `in` takes days only.** [A condition holds no `Date` in a list](condition-format.md#values-a-condition-cannot-hold).

**On SQL Server through Knex and Kysely, a `Date` is not exact.** Both send it in steps of 1/300 of a second. In a `datetime2` or `datetimeoffset` column, `eq` with `12:00:00.123` then finds nothing, and `lte` with `23:59:59.999` also returns the first moment of the next day. Whole seconds are exact, so a range from `gte` one midnight to `lt` the next is right. You have two choices for a field with a time:

- **Leave it without a type.** The text is exact in a column with three digits of a second, such as `datetime2(3)`. The database reads it, so the client must send UTC with seconds and a `Z`, as `JSON.stringify()` writes a `Date`. SQL Server refuses a time without seconds, and a `datetime2` column ignores an offset. This choice needs the default settings of the driver: with `useUTC: false` only a `Date` finds the rows. In a `datetime2` without a number, which keeps seven digits, a `Date` that Knex or Kysely stored is itself rounded, and `eq` can miss it with both choices.
- **Name `'date'` and accept the 3 milliseconds.** That is right when the client sends whole seconds.

A column of the type `datetime` has the same steps itself, so `eq` with `12:00:00.123` finds its row there. But `lte` with `23:59:59.999` also returns the first moment of the next day, through every library, with the type and without it. Use `lt` with the next midnight.

Through MikroORM a `Date` is exact in a `datetime2` or `datetimeoffset` column, and a day has no such limit in any library. A `Date` in your own code is rounded in the same way. [Library workarounds](library-workarounds.md#a-date-goes-to-sql-server-in-steps-of-1300-of-a-second) says why, and names a setting of Knex that makes it exact.

Two more things to know about the `Date` in the condition. If you store the condition as JSON, it comes back as text: [What JSON does to the values](condition-format.md#what-json-does-to-the-values). And rows that the database wrote itself can still be missed. A `timestamp` column on PostgreSQL, or a `datetime` column on MySQL, keeps no time zone, only the time that a clock showed. A default such as `now()` stores the clock of the database there. A process in another time zone reads and searches these rows by its own clock. When the process and the database both run in UTC, this difference is gone. But such a default can also store more digits than the milliseconds that a client sees, so `eq` with the shown value does not find the row. Use a range.

**When one library stores the rows and another one searches them,** both must write a `Date` by the same clock. An example is a service that stores through MikroORM and searches the table with a Kysely query of its own. In a process outside UTC, a `Date` in that query can miss the rows, and nothing reports it. With the default settings, the libraries write a `Date` by these clocks:

| Written through | `timestamp` on PostgreSQL | every column for a moment on MySQL | every column for a moment on SQL Server |
|---|---|---|---|
| Knex, Kysely | the process | the process | UTC |
| MikroORM 6 | UTC | the process | the process |
| MikroORM 7 | UTC | UTC | UTC |

Rows are found when both libraries have the same word in the column. A Knex query that MikroORM 6 makes, and a Kysely query that MikroORM 7 makes, write as their MikroORM does on MySQL and SQL Server. On PostgreSQL they write the clock of the process, so there they miss the rows of their own MikroORM.

What helps:

- **Run the process in UTC.** Then every cell of the table means the same clock.
- **On PostgreSQL, use `timestamptz`.** Such a column has no difference.
- **On SQL Server with MikroORM 6, set `forceUtcTimezone: true`** in the options of MikroORM. It then writes UTC, as Knex and Kysely do. It also reads the column as UTC, so rows that it stored before come back with a shifted time until you convert them.
- **Or leave the field without a type,** and let the client send UTC with a `Z`. The text finds rows that were stored in UTC, which the table shows. It does not find the rows of MikroORM 6 on MySQL and SQL Server.

**When you need a type.** A whole number that fits its column, and a flag for a flag column, work on all four databases without one. So does a day on PostgreSQL, SQL Server and MySQL. SQLite has no type for dates: there the text is compared with what the column holds, so both must have the same form.

**On SQL Server, name the type of each numeric column that a user can filter by:** `'integer'` for `int`, `'bigint'` for `bigint`, and `'number'` for a column with decimal places. Without a type, a number that does not fit the column is an error of the database there, with every operator, also where 2.x returned the right rows. That is the first row of the table. **On PostgreSQL, name `'integer'` and `'bigint'` in the same way:** the second row says why.

| Database | What happens without a type | With the type |
|---|---|---|
| SQL Server | A number that does not fit the column is a 500: a fraction or a number that is too large for a column of whole numbers (`qty gt 1.5`), a number with more digits before the point than a `decimal` column has (`rate lt 1000` for a `decimal(5,2)`), a negative number for a `tinyint` | `'number'`: the number is compared as it is. `qty gt 1.5` returns its rows, and `qty eq 1.5` finds none. A `bigint` column through MikroORM is the exception: there the error stays. `'integer'` and `'bigint'`: such a number is a 400 |
| PostgreSQL | A fraction, or a number that is too large, for a column of whole numbers is a 500 | `'integer'` and `'bigint'`: such a number is a 400. `'number'` helps only for an `integer` column through MikroORM, where the number is compared as it is. Through Knex and Kysely it changes nothing: their driver sends every value as text, so the error stays, as it was in 2.x |
| PostgreSQL, MySQL | In a process outside UTC, the text of a moment can miss the row that the library itself stored. It happens in a column without a time zone, such as `timestamp` on PostgreSQL, and in every column for a moment on MySQL | `'date'`: the moment becomes a `Date`, which finds the row |
| SQL Server | Some forms of the text of a moment are a 500, such as a time without seconds. Through MikroORM 6 with its default settings, the text can miss a row as in the line above | `'date'`: the moment becomes a `Date`. Through MikroORM it finds the row. Through Knex and Kysely it is not exact, as described above |
| SQL Server | A column with a fixed number of decimal places rounds the text to that number. With two places, `price = 1.499` finds `1.50`, and `price > 1.499` misses it. A `money` column rounds to four places | `'number'`: the number is compared as it is |
| every database | A text column holds the words `true` and `false`. The client's `true` is compared with `'1'`, so `flag eq true` misses these rows, and `flag neq true` returns them, without an error | `'text'`: the client's `true` is compared with the word |
| MySQL, SQLite | A flag that the client sends as the text `'true'` finds the wrong rows on MySQL and none on SQLite | `'boolean'`: `'true'` is read as `true` |
| SQLite | The result of an expression in the query, such as `count(*)`, has no type of its own. The text is compared as text, and a number filter finds the wrong rows without an error | `'number'`: the number is compared as a number |
| every database | The condition holds `'15'` where code of yours expects `15`: a test that compares the condition, or an [adapter of your own](custom-adapters.md) that compares values in memory | `'number'` and `'integer'`: the condition holds the number. With `'bigint'` it still holds text, so expect `'15'` |

Two notes on the table. A type also turns a wrong value into a 400: without one, `EntryId eq 'abc'` is an error of the database on PostgreSQL and SQL Server. And on SQL Server through Knex and Kysely, a number that no `bigint` holds, such as `1e20`, stays an error of the driver with the type `'number'` too, as in 2.x. With `'integer'` and `'bigint'` it is a 400.

One difference has no cure in `types`: **a column of text that holds numbers.** A number of the client is compared with it as text. `code gt 5` does not find `'10'`, and `code eq 1.5` does not find `'1.50'`. In 2.x, SQL Server and MySQL compared such a column as numbers. Do not give it the type `'number'`: that is the mistake of the next list. Keep numbers in a column of numbers, or compare them in your own code.

**When to leave a field without a type.** For some columns the text is the better value:

- **A fraction with more than about 15 digits.** `'number'` would round it. A whole number of that size has the type `'bigint'`, which keeps every digit.
- **A field with a time on SQL Server, through Knex and Kysely,** when the client sends single milliseconds: see the paragraph above.
- **A `real` column.** As text, `0.1` finds its row on PostgreSQL and on SQL Server through every adapter. As a number it finds none on SQL Server through Knex and Kysely, and none on PostgreSQL through MikroORM. That was so in 2.x too.
- **A `money` column on PostgreSQL.** It rounds to two places with a type and without one, and through MikroORM `'number'` is an error of the database there.
- **A flag column on SQLite through Kysely.** Its driver takes no boolean, so with `'boolean'` every filter on the field is an error. Without a type `true` becomes `'1'`, which finds the rows.
- **A date column on SQLite.** Through Kysely, the driver takes no `Date`, so with `'date'` every filter by a moment is an error. Knex sends a `Date` as a number of milliseconds. That finds the rows that Knex stored from a `Date`, and it gives wrong rows without an error where the column holds text.

**A mistake in `types` is a mistake in your code.** It throws a plain `Error` on every call of `deserialize()`, also for a filter that does not use the field:

- A key that `fields` cannot give. If it is the client's name of a renamed field, the message says which name to write. The compiler does not see a wrong key.
- A word that is no type, or a `types` that is no plain object. TypeScript reports a wrong word where the object has the type `FieldTypes`.

The library cannot notice two mistakes:

- **A key that is misspelt, when `fields` holds `'*'`.** Every name can come then, so an unknown key is accepted. The field stays text, which is safe. Only the client's name of a renamed field is still reported.
- **`'number'`, `'integer'`, `'boolean'` or `'date'` for a column that holds text.** The adapter does not see your columns. For this one field, a client's number, flag or moment then reaches the column with that type, and the risk that the text rule closes is open again. With `'date'` it is open on SQL Server through Knex and Kysely. Name these four types only for a column that has them. Your users notice this mistake before you do: every search for a word in that column answers 400.

**What stays open.** The rule covers what `deserialize()` reads. Two ways lead around it:

- **`ConditionBuilder.from()` with a condition that a client sent.** `from()` checks the shape of a condition. It does not know your fields or their types. Read each name with `resolveField()` and each value with `resolveValue()`: [Read a condition that comes from outside](condition-format.md#read-a-condition-that-comes-from-outside) shows how.
- **A value that your own code gives to the builder,** as in `.where('title').eq(body.title)`. The builder takes the value with the type that it has. Check it first.

Text in place of a number costs no speed on PostgreSQL, SQL Server and MySQL: an index on the column is used as before. On SQLite, a search without an index was slower with text.

## Bring a value into the form in which it is stored

A column can hold its values in one form, while a user types them in another. An e-mail address is stored in lower case and without spaces around it, and the user types ` Ann@Example.com `. A filter `eq` with that text finds nothing. The option `normalize` names a function for such a field. The function gets the value of the client and returns the form in which the column stores it:

```typescript
const condition = kendo
  .deserialize(filter, {
    fields: ['name', 'email'],
    normalize: { email: (value) => value.trim().toLowerCase() },
  })
  .build()
// email eq ' Ann@Example.com '   gives { field: 'email', op: '$eq', value: 'ann@example.com' }
// email in ['A@b.c', ' d@e.f']   gives { field: 'email', op: '$in', value: ['a@b.c', 'd@e.f'] }
// email contains 'Ann '          gives { field: 'email', op: '$ilike', value: '%Ann %' }: the function did not run
```

- **The key is the name that the condition gets,** as in `types`: `email`, also where the client sends `Mail` for it. With `'*'`, name such a field in the list and mark the list: `anyCase(['*', 'email'])`. It needs both. Without them `Email` reaches the condition as the client wrote it, and the function does not run for it. The library does not report that.
- **The function runs for `eq`, `neq` and each value of `in`.** These three compare with a whole value, and only a whole value has a stored form. `contains`, `startswith`, `endswith` and their negations take a part of a value. Trimmed, a search for `ann ` would find other rows than the user asked for. `gt`, `gte`, `lt` and `lte` do not run the function either.
- **It does not run for `null`.** `eq` with `null` stays `IS NULL`.
- **The function takes a text and returns a text.** It gets the value as the condition would hold it without the function. So a number of the client comes as text: `15` as `'15'`.
- **Only a field of text takes a function:** a field without a type, or with the type `'text'`.
- **The function runs once for each value, and only after the whole filter was checked.** A filter with a wrong operator or a wrong value never reaches it. Write it without side effects all the same. A filter can still be refused after the function ran: for a field outside the list, and at the limit of 50 levels.
- **`normalize` belongs to one call, as `fields` and `types` do.** The constructor of the adapter does not take it.

A mistake here is a mistake in your code. It throws a plain `Error`:

- **On every call, before the filter is read:** `normalize` is no plain object, an entry is no function, a key is a name that `fields` cannot give, or the field of an entry has another type than `'text'`. The rule for a key is the one of `types`, and the message says which name to write.
- **When the function returns what is no text,** such as a number, `null` or a Promise. So the function cannot be `async`.

An error that the function itself throws goes through as it is.

`resolveValue()` does not run the function, because it does not know the operator. [What a deserializer must keep](custom-adapters.md#what-a-deserializer-must-keep) says what a deserializer of your own does in its place. [ADR 0010](adr/0010-a-function-brings-a-clients-value-into-its-stored-form.md) says why the option is a function, and why it has these limits.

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
> Add your own condition with a call of the builder, as above. `eq(tenantId)` throws when the value is `undefined` or `null`. Do not add it with `addCondition({ field: 'tenantId', op: '$eq', value: tenantId })`. That method reads its argument as data that came from outside, and in data `null` means `IS NULL`: with a `tenantId` that is `null`, the query selects the rows that belong to no tenant, without any error. A boolean and an empty text pass both ways, so check the value first when its type is not certain, for example `typeof tenantId === 'number'`.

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
| has a value that does not fit the type of its field, a text with the character NUL, or a text operator for a typed field | `ConditionInputError` |
| is not an object, or its groups are built wrongly | `ConditionInputError` |
| is larger than `maxDepth` or `maxValues` allow | `ConditionInputError` |
| is fine, but `fields`, `types` or `normalize` is missing or wrong, `fieldMapping` is passed, a limit is not a number in its range, or a function of `normalize` returns what is no text | `Error` |

The message that `deserialize()` and `resolveField()` give names a field only as the client sent it, so you can pass it on. It repeats the client's field, operator and text. A text of more than 1000 characters is cut there, and the message then gives its full length. Escape the message where you show it as HTML. `ConditionInputError` extends `Error`, and its `name` is `'ConditionInputError'`.

**The message speaks about the filter, in the words of the client.** It shows nothing of the condition that the filter becomes. Where it names a place, that is the place in the filter. A filter that is one test is `filter`. A test in the group of the filter is `filters[0]`, counted from 0, and a test in a group of that group is `filters[1].filters[0]`. A message with a place writes the operator as the client wrote it. A message that begins with `Kendo` writes it in small letters, also for `CONTAINS`:

```text
filter (field 'id'): value is required for operator 'eq'
filters[0] (field 'age'): 'gt' requires a comparable value (string|number|Date)
filters[1].filters[0] (field '$x'): a field name must not start with '$', contain '*' or '?', or be '__proto__'
Kendo 'contains' filter for field 'name' requires a value (string|number|boolean)
Field 'passwordHash' is not allowed
```

The last two messages name no place. `resolveField()` has no filter, so it writes `request` for the place: `request (field '$x'): a field name must not …`.

Do not turn every error of this function into a 400. A forgotten list would then look like a mistake of the user, and nobody would repair it.

The same holds for the condition that the function adds itself. `.where('tenantId').eq(tenantId)` is a call in your code, and every such call of the builder throws a plain `Error`, for example when `tenantId` is `undefined` or `null`. A missing tenant is a bug of the service. As a 400 it would look like a mistake of the user, nobody would search for it, and its text would show the client a name of your own. So what reads data throws `ConditionInputError`, and what you write in code throws `Error`.

In two cases data causes a plain `Error`. Both come from `serialize()` of the MikroORM adapter, for a pattern that it cannot write:

- **With `dialect: 'sqlite'`,** for a text filter whose text holds `%`, `_`, `[` or a backslash.
- **With `dialect: 'mssql'`,** for a pattern with an escape inside a set, such as `[\_x]`. A Kendo filter never gives one. A condition that you read with `from()` can hold one.

See [Text search through MikroORM](adapters.md#text-search-through-mikroorm).

> [!WARNING]
> An error of the database does not come from this library. The query library throws it when the query runs. Write its full text to the log, and answer the client without it: the text can hold values of rows that the caller may not see.

## Limit the size of a filter

Two limits bound what a client can send. Set them for the whole service in the constructor. A route that needs another number passes it to `deserialize()`, where it wins over the constructor, upwards and downwards:

```typescript
const kendo = new KendoFilterAdapter({ maxDepth: 5, maxValues: 500 })

const forGrid = kendo.deserialize(filter, { fields: USER_FIELDS })
const forExport = kendo.deserialize(filter, { fields: USER_FIELDS, maxValues: 2000 })
```

Both limits are checked while the filter is read, and a larger filter throws a `ConditionInputError`. The message names the limit that applied.

**`maxDepth`** is the number of groups that may lie inside each other. A filter without a group has no level:

```text
{ field, operator, value }                                        no level
{ logic, filters: [{ field, ... }, { field, ... }] }              1 level
{ logic, filters: [{ field, ... }, { logic, filters: [...] }] }   2 levels
```

It is 50 when you do not set it, and it cannot be higher. A grid seldom needs more than a few. The limit of 50 has one edge: a filter whose outer group is an `or` may then have 49 levels. With a lower `maxDepth` there is no such edge.

**`maxValues`** is the number of values that the filter compares with. Every test counts at least one, also a test without a value, such as `isnull`. An `in` list counts one for each of its values, and one when it is empty. So a filter of ten thousand tests cannot pass a limit by having no values. It is 2000 when nobody sets it, and it has no upper bound.

What a database takes decides how low you set it:

- **PostgreSQL** allows 65535 parameters in a query. The default is far below that.
- **SQL Server** allows 2100 parameters, and its driver uses two of them itself, so 2098 are left. Through Knex and Kysely each value of the filter is one parameter at most. Your own query and your own conditions add theirs. With the default of 2000, 98 are left for them. If you need more, or set a higher `maxValues`, the query can fail with a 500. MikroORM writes the values into the text of the query, so this bound does not hold there.
- **SQLite** allows an expression of 1000 levels, and refuses more with `Expression tree is too large`. Every test in a group adds a level, and the levels of nested groups can add up. A long list in one `in` is no problem. So the default of 2000 does not protect SQLite: with it, set `maxValues: 900`.
- **MySQL:** no bound was measured for it.

**A large filter is slow, also where the database takes it.** The limit does not protect a database from load. A text filter such as `contains` reads the text of every row that is left to check, once for each test. In one run on 20,000 rows, 100 such tests took 1 second on PostgreSQL, and 2000 took 20 seconds. A list of 2000 values in one `in` took milliseconds. So set `maxValues` as low as your grid allows, and give a route that takes long lists a higher number of its own. [ADR 0007](adr/0007-one-limit-for-the-size-of-a-filter.md) says why there is one limit for every database.

A limit that is not a whole number in its range, such as `maxDepth: 0`, throws a plain `Error`: in the constructor when it stands there, and in `deserialize()` otherwise.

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

- **A value that the operator does not take throws.** A missing value, an object, and a list for any operator but `in` are refused. `null` is a value only for `eq` and `neq`. A number must be finite: `NaN` and an infinity are refused, also in a text filter.
- **A number or a flag becomes text in the condition, unless the field has a type.** [Give a value its type](#give-a-value-its-type) says why, and which operators a typed field refuses.
- **An empty text is a value.** `contains` with `''` finds every row whose field is not `NULL`.
- **The text of a text filter is escaped.** `%`, `_`, `[` and the backslash in it are searched as they are. `contains` with `100%` becomes the pattern `%100\%%`.
- **Text filters ignore letter case on PostgreSQL.** On other databases the column decides. The `ignoreCase` of a Kendo filter is not read. With the MikroORM adapter there are more limits. Both are in [Text search](adapters.md#text-search).
- **An `in` with an empty list finds no row.**

## What counts as a group

- **A filter with `logic` and `filters` is a group.** `logic` must be `'and'` or `'or'`, and `filters` a list.
- **A filter with `field` or `operator` is one test.**
- **A filter that has `field` or `operator` and also `logic` or `filters` is refused.** Code that looks only at `field` would not see the group in it. Kendo itself sends either a test or a group.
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
      { $or: [{ field: 'name', op: '$eq', value: 'Ann' }, { field: 'id', op: '$eq', value: '1' }] },
      { field: 'tenantId', op: '$eq', value: 7 },
    ],
  })
})
```

The second test also shows the two kinds of values. The `1` of the client is the text `'1'` in the condition, because `EntryId` has no [type](#give-a-value-its-type). The `7` of the server stays a number, because the builder takes a value as your code gives it.
