# Library workarounds

Some code of the library is there only because Knex, Kysely, MikroORM, a database driver, a database, a build tool or the registry does something unexpected. This page lists these places, and also the faults that the library does not cure. Read it for one of two reasons:

- **You see something odd in a service,** such as `[_]` in a logged query, a text filter that throws for a backslash, a field name that is refused, or a query library that you did not install. The table says whether the library does it on purpose.
- **You raise the version of one of these packages in the repository.** The entries say what can then be taken out. Start with [the steps](#when-you-raise-the-version-of-a-package).

A design choice of the library is not listed here. Those are in the [decision records](adr/README.md).

- [All entries](#all-entries)
- [Names that a library reads in its own way](#names-that-a-library-reads-in-its-own-way)
- [MikroORM](#mikroorm), [Knex](#knex), [Kysely](#kysely), [The databases](#the-databases), [The build](#the-build), [The registry](#the-registry)
- [Add an entry](#add-an-entry)
- [When you raise the version of a package](#when-you-raise-the-version-of-a-package)

## All entries

The table has one row for each entry of this page: the package that behaves unexpectedly, the fault, and what a service sees of it. "Not cured" means that a service must do something itself. The entries were seen with Knex 3.3.0, Kysely 0.29.10, MikroORM 6.6.22 and 7.2.17, and `mysql2` 3.27.0. The tests that an entry names are in `tests/` of the repository and are not part of the package.

| Package | Fault | What a service notices |
|---|---|---|
| Knex, MikroORM, MySQL drivers | [Names that a library reads in its own way](#names-that-a-library-reads-in-its-own-way) | a field that starts with `$`, contains `*` or `?`, or is `__proto__` is refused |
| MikroORM | [A filter cannot carry an escape character](#a-filter-cannot-carry-an-escape-character) | `[_]` in patterns on SQL Server, an error on SQLite |
| MikroORM | [Some text goes to SQL Server as `varchar`](#some-text-goes-to-sql-server-as-varchar) | wrong rows for text outside the code page. **Not cured** |
| MikroORM | [A backslash before a line break is lost on SQL Server](#a-backslash-before-a-line-break-is-lost-on-sql-server) | `[\]` in patterns. A stored or compared text loses the two characters. **Not cured** for values |
| MikroORM | [`$not` is refused inside a property](#not-is-refused-inside-a-property) | nothing |
| MikroORM | [`getKysely()` throws before the first connection](#getkysely-throws-before-the-first-connection) | an error on MySQL and MariaDB. **Not cured** |
| Knex | [The client can be a class](#the-client-can-be-a-class) | nothing |
| Knex | [Nested groups are written late](#nested-groups-are-written-late) | a later change of a condition is not checked. **Not cured** |
| Kysely | [Kysely on SQLite cannot send a boolean or a `Date`](#kysely-on-sqlite-cannot-send-a-boolean-or-a-date) | an error of the driver. **Not cured** |
| Knex, Kysely | [A `Date` goes to SQL Server in steps of 1/300 of a second](#a-date-goes-to-sql-server-in-steps-of-1300-of-a-second) | a filter by single milliseconds misses its row, or finds one more. **Not cured** |
| Databases | [An empty `IN ()` is an error](#an-empty-in--is-an-error) | `1 = 0` or `1 = 1` in the query, `1 = ?` through Knex |
| Databases | [SQL Server reads `[` in a pattern](#sql-server-reads--in-a-pattern) | `\[` in escaped text |
| Databases | [Not every database has an escape character](#not-every-database-has-an-escape-character) | `escape ?` after every `LIKE`, and `escape '\'` on SQL Server |
| MySQL drivers, MikroORM | [The MySQL mode `NO_BACKSLASH_ESCAPES` needs a driver that knows it](#the-mysql-mode-no_backslash_escapes-needs-a-driver-that-knows-it) | nothing through Knex and Kysely with `mysql2` 3.26.7 or later. MikroORM does not support the mode. **Not cured** |
| Databases | [Only PostgreSQL has `ILIKE`](#only-postgresql-has-ilike) | text filters follow the collation elsewhere |
| SWC | [Minifying removes the names of the exports](#minifying-removes-the-names-of-the-exports) | nothing |
| GitHub Packages | [An optional peer package arrives as a required one](#an-optional-peer-package-arrives-as-a-required-one) | npm and pnpm install Knex, Kysely and MikroORM in a service that uses only one of them. **Not cured** |

## Names that a library reads in its own way

A field name of a condition goes into the query as a name. Some software reads certain names as something else.

- **Knex writes a `*` in a name without quotes.** The field `users.*` with `$notnull` becomes `"users".* is not null`, and PostgreSQL reads that as a test of the whole row.
- **MikroORM reads `$exists`, `$some`, `$none` and `$every` as its own operators** when they stand where a property name belongs. A filter on such a "field" is not applied, or the query fails.
- **MikroORM 7 drops a filter on the field `__proto__` without a word.** MikroORM 6 fails for it with a `TypeError`.
- **Some MySQL drivers fill a `?` also inside a quoted name.** They put the values into the text of the query themselves. A `?` in a column name then takes a value, and the database reads that value as SQL. The package `mysql` does this, and `mysql2` did it before 3.17. It reaches the Knex and Kysely adapters.
- **Knex replaces a `?` inside a column name on PostgreSQL and SQL Server** with the name of a parameter. The query then asks for a column such as `a$1b`, and fails.

Each of these names can come from a client, as the field of a filter.

- **The library** refuses a field name that starts with `$`, contains `*` or `?`, or is `__proto__`, at every entrance: the builder, `from()`, `addCondition()`, `validateCondition()`, the Kendo adapter with both sides of its `fields`, `resolveField()`, and `serialize()` of all three adapters. The check is `validateFieldName()` in `src/utils/condition-validation.ts`.
- **For a service:** a column with such a name cannot be named in a condition. Give the field another name there, and map it to the column with [`fieldMapping`](adapters.md#when-the-columns-have-other-names) of `serialize()`. The targets of that map are not checked, because only your code writes them.
- **For a column with a `?` through Knex,** the target depends on the database. On PostgreSQL and SQL Server, put one backslash before the `?`. For the column `a?b`, that is `{ fieldMapping: { answer: 'a\\?b' } }` in TypeScript. On MySQL and SQLite, and through Kysely on every database, write the name as it is: `'a?b'`. The other form is an error of the database.
- **Not covered: a column with a `?` through MikroORM 6.** Every filter on its property is an error of MikroORM, `Query has more placeholders than parameters`. MikroORM 7 finds the rows. With version 6, use the Knex adapter for such a column.
- **Not covered: names that every JavaScript object has,** such as `constructor` and `toString`. A filter on such a field ends in an error of MikroORM 6 and 7. With `'*'` a client can send one. A list of fields refuses it, unless the list holds the name.
- **Not covered: the package `mysql`.** The targets of `fieldMapping` are not checked. So with this driver, never map a field to a column whose name holds a `?`. Use `mysql2`, or rename the column. With `mysql2` 3.26.7 or later, the version that this library needs, such a column is safe.
- **It stays,** also if one of these packages changes. The rule is one for all adapters, so that a condition means the same everywhere. `tests/condition-input.test.ts` tests it at every entrance.

## MikroORM

### A filter cannot carry an escape character

MikroORM writes `LIKE` without an `ESCAPE` part, and a filter has no place for one. So a pattern with a backslash is read by the default rule of each database. PostgreSQL and MySQL take the backslash as the escape character. SQL Server and SQLite take it as an ordinary character, and an escaped pattern then selects the wrong rows. A search for `a_b` misses its row and can find text that holds a backslash. A negated search returns nearly every row.

- **The library** decides by the `dialect` of the MikroORM adapter. For `'mssql'` it writes the escapes in the form that SQL Server reads without an escape character: `a\_b` becomes `a[_]b`. The function is `toMssqlLikePattern()` in `src/utils/escape-like.ts`. For `'sqlite'` it throws for every pattern with a backslash.
- **For a service:** `[_]`, `[%]`, `[[]` and `[\]` in the patterns of logged queries on SQL Server. On SQLite, use the Knex or Kysely adapter for text search.
- **Not covered:** MySQL in the SQL mode `NO_BACKSLASH_ESCAPES`. MikroORM does not support it: [do not give MikroORM a connection with this mode](#the-mysql-mode-no_backslash_escapes-needs-a-driver-that-knows-it). On SQL Server, a pattern that you write yourself with an escape inside a set, such as `[\_x]`, throws, because the set would change its meaning.
- **It can go** when a MikroORM filter can name the escape character, and the value still goes out as `nvarchar` on SQL Server (see the next entry). Then `toMssqlLikePattern()` and the refusal for SQLite go. The pattern rows of `tests/adapter-parity.test.ts` and `tests/like-escaping.test.ts` must pass.
- **More:** [Text search through MikroORM](adapters.md#text-search-through-mikroorm)

### Some text goes to SQL Server as `varchar`

MikroORM sends the value of a string property to SQL Server as `nvarchar`. It sends other text as `varchar`: the parameters of a raw fragment, the value of a property with a custom `Type`, and the value for a `varchar` column with a collation of its own. A `varchar` value holds only the characters of one code page, the fixed set that the database was set up with. A character outside it arrives as `?` or as a similar letter. A search for `имя` can then find the row `???`.

- **The library** does not use a raw fragment for patterns for this reason, although `raw('? like ? escape ?')` would solve the entry above.
- **The library does not cure the rest.** For a property with a custom type, let the type extend `UnicodeStringType` of `@mikro-orm/mssql` and return `super.convertToDatabaseValue(value)`. Do not run a query of the [Knex adapter inside MikroORM](adapters.md#the-knex-and-kysely-adapters-inside-mikroorm) with `em.getConnection().execute(query)`: await the query itself.
- **For a service:** do not use a text filter on such a property for an update or a delete.
- **It can go** when `tests/mikro-orm-varchar.test.ts` fails. It expects today's wrong rows for these properties.

### A backslash before a line break is lost on SQL Server

MikroORM writes a value into the text of the query. In a text of a query, SQL Server reads a backslash at the end of a line as [a sign that the text goes on in the next line](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/sql-server-utilities-statements-backslash). It drops the backslash and the line break. Before a carriage return without a line feed, it drops only the backslash. MikroORM 6 and 7 do not escape the two, so `dir\`, a line break and `next` arrive as `dirnext`. Knex and Kysely send a value beside the query, and nothing is lost.

- **The library** writes a backslash that a pattern looks for as `[\]`, so it never stands before the line break. The function is `toMssqlLikePattern()`. Otherwise `%\`, a line break and `%` would arrive as `%%`, which matches every text. An update or a delete with that filter would then change every row that the rest of the condition allows.
- **The library does not cure a value.** `$eq`, `$in` and the other operators that compare a value look for the text without the two characters: `dirnext`. The adapter could write the value in a longer form that arrives right. But MikroORM stores the short text too, so the longer form would miss the rows that MikroORM wrote.
- **For a service:** a text that MikroORM inserts or updates also loses the two characters, without an error. Markdown is such a text: a backslash at the end of a line is a line break there. Where that matters on SQL Server, write the text through Knex or Kysely.
- **It can go** when the test with "known defect" in its name fails in `tests/mikro-orm-varchar.test.ts`. It expects today's loss.

### `$not` is refused inside a property

MikroORM 6 refuses `{ name: { $not: { $like: 'a%' } } }` with `The operator "not" is not permitted`, also in 6.6.22. MikroORM 7 wrote SQL for it that the database refused, and gives the right rows from 7.2.17 on.

- **The library** puts the negation around the whole filter: `{ $not: { name: { $like: 'a%' } } }`. This holds for `$notlike` and `$notilike`. The code is `#convertPattern()` in `src/adapters/MikroOrmConditionAdapter.ts`.
- **It stays** as long as the library accepts MikroORM 6. The outer form gives the right rows in both lines, so a second form for version 7 would gain nothing.

### `getKysely()` throws before the first connection

MikroORM 7 connects with its first query. On MySQL and MariaDB, `em.getKysely()` throws before that.

- **The library does not cure this.** Call `await orm.connect()` once before the first `getKysely()`, as [The Knex and Kysely adapters inside MikroORM](adapters.md#the-knex-and-kysely-adapters-inside-mikroorm) shows.
- **It can go** from the pages when `getKysely()` works before a connection. The helper `mikroOrmKysely()` in `tests/adapter-parity.test.ts` makes the same call: take it out there and run the suite on MySQL.

## Knex

### The client can be a class

A Knex instance says which database it is for in two places. `client.config.client` is what the configuration held, and that can be text, such as `'pg'`, or a class. MikroORM 6 creates its Knex with a class. `client.dialect` is always text.

- **The library** compares the `dialect` of the Knex adapter with `client.dialect`, and never reads `client.config.client`. The list of the known values is `CLIENT_DIALECTS` in `src/adapters/KnexConditionAdapter.ts`.
- **It stays.** `tests/knex-condition-adapter.test.ts` holds the client names and a client class.

### Nested groups are written late

Knex runs the callback of a nested `where()` only when the query is compiled. The Knex adapter checks a condition when its applier runs, which is earlier. The applier is the function that `serialize()` returns and that adds the `WHERE` part to a query. If the code changes the condition object after that and before the query is sent, the nested groups use the changed object without a check.

- **The library does not cure this.** Only code of the service can cause it. Do not change a condition after you applied it. Build a new one.
- **It stays** as long as the adapter writes a nested group with a callback of Knex.

## Kysely

### Kysely on SQLite cannot send a boolean or a `Date`

The driver `better-sqlite3` takes only numbers, text, big integers, buffers and `null`. Kysely passes a boolean or a `Date` on as it is, and the query fails with `SQLite3 can only bind numbers, strings, bigints, buffers, and null`. Knex converts these values, so the same condition works through the Knex adapter.

- **The library does not cure this.** On SQLite with Kysely, write the value as the table stores it: `1` or `0` for a boolean, and text or a number for a date. Or use the Knex adapter.
- **It can go** when the tests with "known defect" in their name fail in `tests/adapter-parity.test.ts` and in `tests/client-value-databases.test.ts`. They expect this error.

## The databases

### A `Date` goes to SQL Server in steps of 1/300 of a second

Knex and Kysely send every `Date` to SQL Server as the type `datetime`. That type counts in steps of 1/300 of a second, so `.123` becomes `.1233333` and `.999` becomes the next second. A column `datetime2` or `datetimeoffset` is finer, and the two values differ. `= 12:00:00.123` then finds nothing, and `<= 23:59:59.999` also returns the first moment of the next day. Whole seconds are exact. MikroORM sends a text, which is exact in these two types.

A column `datetime` has the same steps itself, so `= 12:00:00.123` finds its row there. But `<= 23:59:59.999` returns the first moment of the next day there too, through every library and also as text.

- **The library does not cure this.** It could write a `Date` as text for SQL Server. But the option `useUTC` of the driver decides by which clock a `Date` is written, and the adapter cannot see it. In a service with `useUTC: false`, such a text would search hours beside the rows.
- **For a service:** ask for a range with whole seconds, `>=` the first moment and `<` the first moment after the range. This holds for a `Date` in your own code as well, and it was so in 2.x. For the filter of a client, [Give a value its type](client-filters.md#give-a-value-its-type) says when to leave a field without the type `'date'`.
- **With Knex, a setting makes it exact.** The option `mapBinding` of the `mssql` client chooses the type of a parameter: `connection: { options: { mapBinding: (value) => (value instanceof Date ? { type: TYPES.DateTime2, value } : undefined) } }`, with `TYPES` from `tedious`. Knex reads it only from `connection.options`. In another place it does nothing, and nothing reports it. It holds for every query of that Knex instance. Do not set it when you have columns of the type `datetime`: their rows are then the ones that are missed.
- **It can go** when the tests with "known defect" in their name fail for SQL Server in `tests/client-value-databases.test.ts`. They expect today's rows.

### An empty `IN ()` is an error

A filter from a user can hold an empty list, and `IN ()` is a syntax error in most databases.

- **The library** writes `1 = 0` for an empty `$in` and `1 = 1` for an empty `$notin` in the Kysely adapter: `#buildItem()` in `src/adapters/KyselyConditionAdapter.ts`. Knex and MikroORM handle an empty list themselves, with the same rows. Knex writes `1 = ?` with 0 or 1 as the value.
- **It stays.**

### SQL Server reads `[` in a pattern

In a `LIKE` pattern of SQL Server, `[a-z]` is a set of characters. A search for the text `[a]` would find every text with an `a`.

- **The library** escapes `[` in `escapeLikeValue()`, beside `%`, `_` and the backslash. `]`, `^` and `-` need no escape: without an opening bracket they are ordinary characters.
- **For a service:** `\[` in the patterns of logged queries, on every database. Through MikroORM on SQL Server it is `[[]`, because the adapter writes the escapes in another form there. Do not escape `[` a second time in your own code: a search for `[a]` then finds nothing.
- **It stays.**

### Not every database has an escape character

PostgreSQL and MySQL read a backslash in a pattern as the escape character. SQLite and SQL Server have none unless the query names one.

- **The library** names it in every pattern of the Knex and Kysely adapters: `like ? escape ?`, with the backslash as a parameter. For `'mssql'` it is `like ? escape '\'`, because SQL Server takes only 2100 parameters in a query: [ADR 0007](adr/0007-one-limit-for-the-size-of-a-filter.md). So all four databases read the escapes of a pattern alike.
- **It stays.**

### The MySQL mode `NO_BACKSLASH_ESCAPES` needs a driver that knows it

In this SQL mode, a backslash in a quoted text is an ordinary character. A driver that writes the values into the text of the query has to know the mode. With a driver that does not, a query is not safe in this mode, with every query library and also without this one. The patterns of the Knex and Kysely adapters then fail too, with error 1210, `Incorrect arguments to ESCAPE`.

- **The library does not cure this. The driver does.** `mysql2` reads the mode of the session from 3.25.0 on, and a service with `mysql2` needs 3.26.7 or later for this library. No install checks that: [`mysql2` is no peer package](adr/0008-mysql2-is-no-peer-package.md). With it, the Knex and Kysely adapters select the right rows in this mode, for plain values and for patterns. `tests/mysql-no-backslash-escapes.test.ts` runs that on a live server. The driver learns the mode from the answers of the server. Where it can learn it too late, as with a mode that the server sets through `init_connect`, `mysql2` has the option `noBackslashEscapes`.
- **Not covered: the package `mysql`.** It does not know the mode. Use `mysql2`.
- **Not covered: MikroORM.** MikroORM 6 and 7 do not support this mode. Do not give MikroORM a connection with it. That includes a query that MikroORM 6 hands to the Knex adapter. Run the queries that need the mode through Knex or Kysely, on a connection of their own.
- **The note about MikroORM can go** when MikroORM supports the mode. Its [pull request 8785](https://github.com/mikro-orm/mikro-orm/pull/8785) for it was closed without a merge on 2026-11-20. No test of this repository runs MikroORM in this mode.

### Only PostgreSQL has `ILIKE`

- **The library** writes `ILIKE` for `$ilike` and `$notilike` only when the `dialect` is `'postgres'`, and `LIKE` otherwise. `likeOperator()` in `src/utils/dialect.ts` is the one place that decides.
- **For a service:** outside PostgreSQL, the collation of the column decides whether a text filter ignores letter case.
- **It stays.**

## The build

### Minifying removes the names of the exports

The package is CommonJS. Node.js finds the names that an ES module can import from it by a hint in the entry file. SWC writes this hint with the option `exportInteropAnnotation`, and the `compress` step of its minifier removes it again. Without the hint, `import { ConditionBuilder } from '@cleverjs/condition-builder'` fails in an ES module with `Named export 'ConditionBuilder' not found`.

- **The library** is built without `jsc.minify` in `.swcrc`.
- **It can go** when `pnpm check:package` passes with the minifier switched on. That check loads the packed package from an ES module.

## The registry

### An optional peer package arrives as a required one

The library names Knex, Kysely and MikroORM as optional peer packages, so that a service installs only the one that it uses. The word "optional" stands in a field of its own in `package.json`, `peerDependenciesMeta`. GitHub Packages leaves this field out of what it tells a package manager about a package. npm and pnpm then read every peer package as a required one, and install it. In a service that has only `kysely` and `pg`, pnpm 10.34.10 and npm 11.19.1 also installed `knex` and `@mikro-orm/core`. From a registry that keeps the field, they installed neither.

- **The library does not cure this.** It can only name fewer peer packages. For this reason [`mysql2` is none](adr/0008-mysql2-is-no-peer-package.md): no code of the library loads it.
- **For a service with pnpm:** write the marks yourself, with the setting `packageExtensions`:

  ```yaml
  packageExtensions:
    '@cleverjs/condition-builder':
      peerDependenciesMeta:
        knex: { optional: true }
        kysely: { optional: true }
        '@mikro-orm/core': { optional: true }
  ```

  `autoInstallPeers: false` cures it too. That setting holds for all packages of the service.
- **For a service with npm:** there is only `legacy-peer-deps=true` in `.npmrc`. It also holds for all packages.
- **The setting must stand before the library is added.** A package that the lockfile already names stays, also after `pnpm dedupe`. This removed it: remove the library, install, and add the library again. It was run with pnpm 10.7.0 and 10.34.10.
- **In `pnpm-workspace.yaml`, `packageExtensions` changes a checksum in the lockfile.** A Docker image that does not copy that file then stops at `pnpm install --frozen-lockfile`, with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`. In the field `pnpm` of `package.json` the setting works with pnpm 10, also in such an image. pnpm 11 no longer reads that field.
- **It can go** when GitHub Packages serves the field, or when the package is published to a registry that does. Then this entry and its sentence in the README go. Users report that GitHub support gives no date: [discussion 51104](https://github.com/orgs/community/discussions/51104), open, read on 2027-01-01.

## Add an entry

Add one in the same commit as the workaround, when one of these is true:

- Code or a rule of the library exists only because another package or a database behaves unexpectedly, and it could go when that changes.
- The library does not cure such a fault, and a service has to work around it.

A choice that would stay the same with perfect libraries is a design choice. It belongs in a [decision record](adr/README.md).

Copy the template into the section of the package, and add a row to [the table](#all-entries). Leave out a line that has nothing to say.

```markdown
### <The fault, in a few words>

<What goes wrong, and what a user would see without the workaround. One or two sentences.>

- **The library** <what it does>: `<file>`. <Or: **The library does not cure this.** Then say what the service must do.>
- **For a service:** <what it changes: another text in the log, an error, a rule to keep.>
- **Not covered:** <where the fault still happens, and what to do there.>
- **It can go** when <a test fails, or a release brings a fix>. <What to take out, and which test must pass then. Or: **It stays,** because …>
- **More:** <the decision record or the page with the full reasoning>
```

If the fault is reported to the package, link the issue, with its state and the day you looked. Read the issue first: it must be about this very fault.

## When you raise the version of a package

The tests pass while a workaround is there, also when the package is already cured. So a green run does not say that the code is still needed.

1. **Find the entries of the package** in [the table](#all-entries).
2. **Read the release notes** between the old and the new version for each fault.
3. **Raise the version and run the whole suite** on the four databases, as [Working on the library](development.md#check-a-change) describes. MikroORM 7 has its own `package.json` in `tests/mikro-orm-7`. Look at the `engines` of the new version: when it asks for a newer Node.js than this package does, the package must follow, and that is a breaking change. A test with "known defect" in its name expects today's wrong result. It fails when the package is cured, and that is the signal.
4. **Where a fault seems to be fixed,** and the entry does not say "It stays", take the workaround out and run the tests that the entry names. When they pass, it can go.
5. **Check the lowest version that `peerDependencies` allows.** A service may still install it. So a workaround can go only when that version has the fix too, or when you raise the range, which is a breaking change.
6. **Update this page in the same commit.** Remove the entry and its row, change the pages that mention the workaround, and correct the versions above [the table](#all-entries).
