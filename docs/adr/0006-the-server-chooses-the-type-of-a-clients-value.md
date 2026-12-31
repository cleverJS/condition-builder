# ADR 0006 — The server chooses the type of a client's value

- **Status:** accepted
- **Date:** 2026-12-30
- **Applies from:** 3.0.0

## Context

A filter from a browser is JSON. So the client decides whether a value is a number, a flag or a text. Until now the Kendo adapter put the value into the condition with that type, and the SQL adapters passed it on to the database.

A database treats the two sides of a comparison differently when their types differ. SQL Server ranks a number above text. When a column of text is compared with a number, it converts the column, row by row, and it may do that before the other conditions of the query are applied. MySQL does the same in an `update` and a `delete`. The answer to such a query can then depend on rows that the caller may not see. A text value did not have this effect in any run on the four databases: they convert a text value once, on the side of the value.

The library cannot look the type of a column up. The adapters know no schema, and the MikroORM adapter never sees a connection ([ADR 0001](0001-the-database-is-named-in-the-constructor.md)). Only the service knows its columns.

## Decision

**The Kendo adapter decides the type of every value that it lets through. The JSON type that the client chose decides nothing.**

- **Without a word from the service, a number and a boolean of the client become text** in the condition: `15` becomes `'15'`, `true` becomes `'1'`. This is always on. Text is the one type that all four databases convert on the side of the value.
- **The option `types` of `deserialize()` gives a field its real type:** `'number'`, `'boolean'`, `'date'`, or `'text'`. A value is read as that type, and a value that does not fit throws a `ConditionInputError`. The option is optional. It belongs to one call, as `fields` does, and not to the constructor.
- **`'text'` and no type differ in one value, a flag.** Without a type, `true` becomes `'1'`, which a flag column of all four databases reads. With `'text'` the service has said that the column holds text, so `true` becomes the word `'true'`.
- **The key of `types` is the name that the condition gets,** not the name that the client sends. A type describes the column. With `['id', { EntryId: 'id' }]` two names of a client lead to one field, and that field needs one entry.
- **`'date'` checks the text and leaves it as it is.** It makes no `Date` object. In a process outside UTC, a `Date` did not find its row in some kinds of date columns, among them `timestamp` of PostgreSQL. The text found it in every kind that was tried.
- **A field with the type `'number'`, `'boolean'` or `'date'` refuses the text operators.** The rule is strict on purpose: it can be made wider later, and not narrower ([ADR 0003](0003-every-serializer-checks-the-condition.md)).
- **The reading of a value is exported as the function `resolveValue()`,** for a deserializer that a service writes itself. Without it, such a deserializer would pass the client's type on and ignore `types`, and nothing would report it.
- `ConditionBuilder.from()`, the builder and the serializers do not change.

Others that read a filter of a client also take the type from something that the server holds. OData takes it from its model. PostgREST sends every value to PostgreSQL without a type and lets the database give it the type of the column.

## Alternatives considered

- **Every number as text, in the SQL adapters.** It would also cover `from()` and the builder. Rejected: it changes conditions that a service wrote itself, without a sign. `.where('price').lte(9.999)` on a column with two decimal places would start to include `10.00` on SQL Server, and a fraction for a column of whole numbers would become an error where it finds no row today.
- **A type required for every field.** It is safe. But every list of every service must be rewritten before the upgrade works, also where the database never converts a column, and a field that was forgotten breaks a grid in production. The chosen form gives the same protection with nothing to write.
- **A 400 for a number of a field without a type.** It never selects wrong rows. But after the upgrade every filter on a number fails until somebody adds the type, the compiler does not say where, and the client is told that its request is wrong when the server forgot a type.
- **The type inside `fields`,** as `{ EntryId: { field: 'id', type: 'number' } }`. The names and the types could not disagree then. Rejected: it changes the shape of `fields` and what `resolveField()` reads, a `Set` and `'*'` have no place for a type, and two names of one field could get two types.
- **A dialect for the Kendo adapter,** so that only the databases that need it get text. Rejected: one filter would be read in two ways, and the rounding on SQL Server would stay, so `types` would be needed all the same.
- **Only a warning in the documents.** The risk stays for everybody who does not read it. [ADR 0004](0004-deserialize-demands-the-list-of-fields.md) rejected the same for the field names.
- **`try_cast` in the statement.** Each form of it either puts a function on the column, and the database then no longer uses the index, or it needs the type of the column, which the adapters do not know. A MikroORM filter cannot say it at all. It is worth another look if `from()` ever has to be covered.

## Consequences

- A number of a filter is text in the built condition, unless its field has a type. A test that compares the condition, and code that reads it, see `'15'` in place of `15`.
- Without a type, these things differ from the comparison with the client's own type. Naming the type cures each of them, with two exceptions in the third one, both as before: on PostgreSQL through Knex and Kysely the error stays, and on SQL Server through Knex and Kysely a number that no `bigint` holds stays an error of the driver. [Give a value its type](../client-filters.md#give-a-value-its-type) has the table.
  - A text column holds the words `true` and `false`, on any of the four databases. The client's `true` is compared with `'1'`, so `flag eq true` misses these rows, and `flag neq true` returns them, without an error. The cure is the type `'text'`.
  - On SQL Server, a column with a fixed number of decimal places rounds the text to that number.
  - A number that does not fit its column is an error of the database, with every operator: on SQL Server and PostgreSQL a fraction or a number that is too large for a column of whole numbers, and on SQL Server also a number that is too large for a `decimal` column. Before, such a filter returned its rows, as `qty gt 1.5` did. So on SQL Server every numeric column that a user can filter by needs the type `'number'`.
  - On SQLite, the result of an expression, such as `count(*)`, has no type, and the text is compared as text.
- For a few columns the text is the better value, and a type would be wrong: a number with more than about 15 digits, which `'number'` rounds, and a `real` column.
- A wrong type is not noticed: `'number'` or `'boolean'` for a column of text brings the risk back for that field. The library cannot see the column.
- Two ways around the rule stay open, and the pages say so: `from()` with a condition that a client sent, and a value that the code of a service gives to the builder. If `from()` ever takes the list of fields, which [ADR 0004](0004-deserialize-demands-the-list-of-fields.md) leaves for later, it takes `types` with it.
- A deserializer of a service must read its values through `resolveValue()`.
- A column of text that holds numbers is compared with a client's number as text. SQL Server and MySQL compared it as numbers before. `types` has no cure for this, because `'number'` for a column of text is the wrong type.
- A stricter form, a type required for every field, can be added later as an option without a break. The other direction would be a break.
- Text in place of a number cost no speed on PostgreSQL, SQL Server and MySQL in a run on 200,000 rows: the index on the column was used as before. On SQLite a search without an index was slower.
