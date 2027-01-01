# @cleverjs/condition-builder

A list on a screen lets the user filter its rows, and the server has to turn that filter into a `WHERE` clause. Written by hand, this goes wrong in the same ways in every service. A client filters by a column that it must not see. A search for `100%` finds every row with `100` in it. An `or` in the filter gets around the condition that the server adds. And the same filter selects other rows on another database.

`@cleverjs/condition-builder` is a TypeScript library for this job. It describes a condition as a plain object, checks it, and turns it into a query of [Knex](https://knexjs.org), [Kysely](https://kysely.dev) or [MikroORM](https://mikro-orm.io). The object comes from the filter of a [Kendo UI](https://www.telerik.com/kendo-ui) grid, or your code builds it.

## Example

The browser sends a filter. The server allows two fields, adds its own condition and runs the query:

```typescript
import { KendoFilterAdapter, KnexConditionAdapter, type KendoFilter } from '@cleverjs/condition-builder'

const kendo = new KendoFilterAdapter()
const toKnex = new KnexConditionAdapter({ dialect: 'postgres' })

// From the grid: the name contains "100%", or the status is "active"
const filter: KendoFilter = {
  logic: 'or',
  filters: [
    { field: 'name', operator: 'contains', value: '100%' },
    { field: 'status', operator: 'eq', value: 'active' },
  ],
}

const condition = kendo
  .deserialize(filter, { fields: ['name', 'status'] }) // any other field is refused
  .where('tenantId').eq(tenantId) // the condition of the server
  .build()

const users = await knex('users').modify(toKnex.serialize(condition))
```

This is the query that Knex sends, for the tenant 7:

```sql
select * from "users"
where (("name" ilike ? escape ? or "status" = ?)) and "tenantId" = ?
-- with the values '%100\%%', '\', 'active', 7
```

The `%` of the user is searched as a character. The tenant stands outside the `or` of the client. A filter on a third field, such as `passwordHash`, throws before any query is built.

For a query of your own, build the condition in code. The same object works with each of the three query libraries:

```typescript
import { ConditionBuilder } from '@cleverjs/condition-builder'

const condition = ConditionBuilder.create({ id: 7, status: ['active', 'invited'] }).build()
// { $and: [{ field: 'id', op: '$eq', value: 7 }, { field: 'status', op: '$in', value: ['active', 'invited'] }] }
```

## Terms

- **Condition:** a plain object that says which rows are meant. It can be stored and sent as JSON.
- **Builder:** `ConditionBuilder`, which writes conditions and checks their values.
- **Adapter:** a class that turns a condition into the form of one query library, or reads a filter format and returns a builder.
- **Dialect:** the kind of database that an adapter writes for: `'postgres'`, `'mysql'`, `'sqlite'` or `'mssql'`.

## What it solves

- **A client cannot name a column that you did not allow.** The adapter for client filters demands the list of fields, and the field of a sort is checked with the same list.
- **A client's filter cannot widen the server's conditions.** What you add to a condition after reading a filter always narrows it, also when the filter is an `or`.
- **A client does not choose the type of a value.** A number or a boolean of a filter reaches the query as text, unless you name the [type of its field](docs/client-filters.md#give-a-value-its-type). So a client cannot make a database convert a column of text by sending a number.
- **Text from a user is searched as text.** `%`, `_` and `[` are escaped, and the Knex and Kysely adapters tell each database how to read the escape. Through MikroORM this has [limits](docs/adapters.md#text-search-through-mikroorm).
- **One condition selects the same rows through every adapter.** The tests run each condition through the adapters on PostgreSQL, MySQL, SQL Server and SQLite, and compare the rows. Where the databases themselves differ, as in letter case, [one list](docs/adapters.md#what-differs-between-the-databases) says so.
- **A bad filter is told apart from a bug.** Wrong input throws an error class of its own, so a service can answer 400 for the first and 500 for the second.
- **A large filter is refused.** The depth and the number of values have limits, and you can set both.
- **TypeScript checks the field names and the values** when you build conditions in code.

## Install

You need Node.js 22.17 or later. The package is in GitHub Packages, which asks for a token even for a public package.

1. Send the scope `@cleverjs` to that registry, in the `.npmrc` of your project:

   ```ini
   @cleverjs:registry=https://npm.pkg.github.com
   ```

2. Put a GitHub personal access token (classic) with the scope `read:packages` into the `.npmrc` of your home directory:

   ```ini
   //npm.pkg.github.com/:_authToken=<your token>
   ```

3. Install the library, beside the query library that you use:

   ```bash
   pnpm add @cleverjs/condition-builder
   ```

Knex (3.0.1 or later), Kysely (0.28.18 or later in line 0.28, and 0.29.7 or later) and MikroORM (`@mikro-orm/core` 6.6.22 or later in line 6, 7.2.17 or later in line 7) are optional peer packages. You need only the one that you use. From GitHub Packages, npm and pnpm install all three unless a setting stops them: see [An optional peer package arrives as a required one](docs/library-workarounds.md#an-optional-peer-package-arrives-as-a-required-one). The MySQL driver `mysql2`, where a service has it, must be 3.26.7 or later. It is no peer package, so no install reports an older one. These are the versions in which the known faults are fixed, with two exceptions in line 6 of MikroORM: [Upgrading to 3.0](docs/upgrading-to-3.0.md#raise-what-the-library-needs) names them, and a step for MikroORM on MySQL. The adapter of a package that is missing throws when you create it. The type declarations name types of Knex and of MikroORM. Without one of the two, compile with `skipLibCheck: true`, as most projects do, or TypeScript reports the missing package.

The package is CommonJS. Named imports, as in the example, also work in a service that runs as ES modules.

## Documentation

| Page | What you find there |
|---|---|
| [Build conditions in code](docs/building-conditions.md) | The forms of `create()` and `where()`, groups, the operators, `NULL`, what the builder refuses |
| [Filters from a client](docs/client-filters.md) | Reading a Kendo filter safely: the list of fields, the sort, errors and the 400, limits |
| [Apply a condition to a query](docs/adapters.md) | The adapters for Knex, Kysely and MikroORM, the dialect, column names, text search, the registry |
| [The condition format](docs/condition-format.md) | The objects, what they mean, what the check refuses, storing conditions as JSON |
| [Write an adapter of your own](docs/custom-adapters.md) | Another query library or another filter format, and the rules it must keep |
| [Library workarounds](docs/library-workarounds.md) | What the library does because of Knex, Kysely, MikroORM, the databases and the registry, and what a service must do itself |

**Upgrading?** [CHANGELOG.md](CHANGELOG.md) lists what changed in each version. From 2.x or 1.x, follow [Upgrading to 3.0](docs/upgrading-to-3.0.md).

**Working on the library itself?** [Development](docs/development.md) explains the source tree, the tests and the release. The [decision records](docs/adr/README.md) say why the larger choices were made.

**AI agents** find a compact reference in [AGENTS_INSTRUCTION.md](AGENTS_INSTRUCTION.md).

## License

MIT
