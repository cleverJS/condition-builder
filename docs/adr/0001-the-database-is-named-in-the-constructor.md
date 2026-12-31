# ADR 0001 — The SQL adapters take the kind of database in their constructor

- **Status:** accepted
- **Date:** 2026-12-29
- **Applies from:** 3.0.0

## Context

A condition is written the same for every database, but two things in a query are not:

- `$ilike` is `ILIKE` on PostgreSQL. The other databases have no such operator, so it must become `LIKE` there.
- MikroORM writes no `ESCAPE` part. Escaped text must therefore be rewritten for SQL Server and refused on SQLite.

Every text filter of the Kendo adapter uses `$ilike` or `$notilike`, and it escapes its text. So both points concern each service that filters a grid.

An adapter therefore has to know the kind of database, here called the dialect. Version 2.0.0 found it out in one place only: the Knex adapter read the name of the Knex client. The Kysely and MikroORM adapters did not know it at all, and Kendo text filters failed on SQL Server through them.

A version that was never released added a `dialect` option to each call of `serialize()`. Two faults showed that this was the wrong place:

- **The option did not reach the adapters.** Code that sits between a service and an adapter, such as a shared repository class, calls `serialize()` with `fieldMapping` only. In the services that were looked at, no call passed a dialect.
- **A missing dialect showed only for some data.** Through MikroORM, `$notlike` with `%ab%` worked, and with `%a\_b%` it threw. A positive `$like` with an escape selected wrong rows on SQL Server and SQLite, without an error.

Reading the Knex client was wrong as well. When the client is given as a class and not as text, the adapter of 2.0.0 took it for a database without `ILIKE`. On PostgreSQL, `$ilike` then became a case-sensitive `LIKE`, and rows were missing without an error. MikroORM 6 always creates its Knex with a class.

## Decision

**The constructors of `KnexConditionAdapter`, `KyselyConditionAdapter` and `MikroOrmConditionAdapter` require `{ dialect }`.** The names are `'postgres'`, `'mysql'`, `'sqlite'` and `'mssql'`. A missing or unknown name throws in the constructor. There is no default, no detection and no dialect for a single call. `serialize()` takes only `fieldMapping`.

**The Knex adapter takes the name too,** although it could read its client. One reason is that all three adapters then have the same requirement and the same interface, also if a later Knex hides its client. The stronger reason is the fault above: reading the client already gave wrong rows.

**The Knex adapter compares the name with the query.** `serialize()` of this adapter returns a function that adds the `WHERE` part to a query, the applier. When the applier runs, it reads `client.dialect` of the query and throws on a contradiction. This happens before empty groups are removed, so an empty condition is checked too. A client that it does not know is not checked, and the option decides.

## Alternatives considered

- **Per call, as in the unreleased version.** Every layer between the service and the adapter must pass it on, and a missing value can stay silent.
- **In the constructor and per call.** Two sources for one fact. No known caller needs it, and it can be added later without a break.
- **Pass `em`, `db` or `knex` to the adapter.** Most services create their adapters before a connection exists, and Kysely offers no public way to read the database from it.
- **Let the registry hold it, or one class for each database.** Code that creates an adapter directly would not get it from a registry. Classes would mean twelve names for one fact.
- **Find it out with a trial query.** Ruled out by the owner of the library.
- **Check the name of the Kysely adapter by compiling the query.** Two reviewers proposed it. Not built: each query would be compiled twice, and the check would rest on the look of the placeholders.

## Consequences

- Every place that creates one of the three adapters must change. This is a breaking change, and one reason for the major version.
- **A declared name can be wrong, and a name that is read from the connection could not be wrong in that way.** The Knex adapter notices it. The Kysely and MikroORM adapters do not: with `'mssql'` on PostgreSQL, Kysely writes `like` without an error. A service needs [one test on its real database](../adapters.md#find-a-wrong-database-name-with-one-test).
- A service that runs on one database and is tested on another must take the name from its configuration.
- The name belongs to one adapter. A service with two kinds of database creates two adapters, and two registries.
- Oracle has no name and is not supported. For the comparison in the Knex adapter it is an unknown client, so any name would pass there.
