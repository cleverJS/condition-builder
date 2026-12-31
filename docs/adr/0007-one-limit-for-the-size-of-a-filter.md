# ADR 0007 — One limit for the size of a filter, and one parameter for each of its values on SQL Server

- **Status:** accepted
- **Date:** 2026-12-31
- **Applies from:** 3.0.0

## Context

A filter from a client may compare with 2000 values, unless the service sets another number with `maxValues`. A filter within this limit could still fail in the database, and the client then got a 500 in place of an answer.

**SQL Server** takes 2100 parameters in a query, and its driver uses two of them. Through Knex and Kysely, a text filter such as `contains` sent two parameters: the pattern, and the escape character of the pattern. So 1060 text filters failed, and so did 900 of them beside a list of 1000 values. MikroORM writes the values into the text of the query and has no such bound.

**SQLite** has a bound of another kind: an expression may be 1000 levels deep. Every test of a group adds a level, and the levels of nested groups add up. So 999 tests in one group failed, and so did three nested groups of 400 tests when the nested group stood first. A list of 2000 values in one `in` is no problem there.

## Decision

**The limit stays one number for every database: 2000.**

**For `'mssql'`, the Knex and Kysely adapters write the escape character into the text of the query:** `like ? escape '\'`. It is always the backslash and never comes from the client. A value then costs one parameter at most, so `maxValues` counts what SQL Server counts. `likeEscape()` in `src/utils/dialect.ts` decides it.

**The other databases keep the parameter.** How MySQL and PostgreSQL read `'\'` in the text of a query depends on the settings of the server.

**For SQLite nothing changes in the code.** The pages advise `maxValues: 900`.

## Alternatives considered

- **The escape character as `N'\'`,** which has the type `nvarchar`, as the parameter has with the default settings of the drivers. Rejected: a service can send its text as `varchar`, for example with the option `mapBinding` of Knex. One `nvarchar` in a `LIKE` makes SQL Server compare as `nvarchar`. With `varchar` parameters, `N'\'` selected other rows than the parameter in 174 of 1386 comparisons, and a search by a prefix read the whole index of a `varchar` column in place of the rows that it needs. `'\'` differed in none.
- **A limit for each dialect.** Rejected: the bound depends on the database, on the query library and on the kind of filter. SQLite takes a list of 2000 values and refuses 1000 single tests. `KendoFilterAdapter` does not know the database either, so a service would have to name it a second time. [ADR 0001](0001-the-database-is-named-in-the-constructor.md) puts it into the constructor of the SQL adapter.
- **A second limit, for the number of tests.** Rejected: it is one more option, and for PostgreSQL and MySQL it would be lower than needed.
- **An error in `serialize()`.** Rejected: the adapter does not see the parameters that the service adds to the query itself, so it cannot count them.
- **A list as one parameter with JSON,** as Entity Framework Core sends it. Rejected: it helps only lists, and they work already.
- **A long group in halves for SQLite,** as in `((a or b) or (c or d))`. It works. Not taken: it is a workaround of about 40 lines, one form of it broke deep filters on SQLite before 3.46, and it does not cure a long `and` group through MikroORM. It changes nothing in the public interface, so it can be added later without a break.

## Consequences

- With the default limit, 98 parameters are left on SQL Server for the query and the conditions of the service. With more of its own, or with a higher `maxValues`, a query can fail there as before.
- The rows are the same. The character in the text and the character as a parameter were compared on SQL Server 2022, for 33 kinds of columns and collations and 21 patterns, each also negated, with the text sent as `nvarchar` and as `varchar`. `tests/large-filters.test.ts` runs filters at the default limit on PostgreSQL, MySQL and SQL Server, and on SQLite 900 text filters and a list of 2000 values.
- The text of a query for SQL Server changed. A test of a service that compares it as a whole notices that.
- A filter that failed before now runs, and it can take long. The limit is not made to protect a database from load. In one run on 20,000 rows, 100 filters with `contains` took 1 second on PostgreSQL, and 2000 took 20 seconds, while a list of 2000 values took milliseconds. So the pages advise a limit that is as low as the grid allows.
- With SQLite, the default limit still lets a filter through that the database refuses. A service with SQLite must set the lower limit itself.
