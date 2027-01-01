# CLAUDE.md

`@cleverjs/condition-builder` is a published TypeScript library. It describes a SQL `WHERE` condition as a plain
object, checks it, and turns it into a query of Knex, Kysely or MikroORM. It also reads the Kendo UI filters that a
browser sends. Services that nobody in this session sees depend on it, and filters from their clients pass through
it. So a change here can alter the rows of their queries, or open a way to data that a client must not reach.

This file holds what every task needs. The detail of each area is in `.claude/rules/*.md`. A rule file loads when a
matching file is opened with Read, Edit or Write, or shown by a shell command that reads this one file. It does not
load when a shell command changes the file. So Read the file that *Read before you touch* names first.

The repository and the package are public, and so are this file and the rules.

## Commands

```bash
pnpm tests --run                                      # the suite on SQLite. The other three databases are SKIPPED, not failed
pnpm db:up && pnpm tests:dialects                     # the suite on PostgreSQL, MySQL, SQL Server and SQLite. pnpm db:down stops them
pnpm vitest run tests/condition-builder.test.ts       # one file; -t "<name>" for one test
pnpm exec tsc --noEmit -p tsconfig.json --rootDir .   # the types of src/ and tests/. Vitest checks none
pnpm exec eslint src                                  # must give 0 errors
pnpm build && pnpm check:package                      # dist/, then the packed library as a service loads it
```

## Do not

- **Never import `knex`, `kysely` or `@mikro-orm/core` as a value at the top of a file.** They are optional peers.
  Write `import type`. One such import breaks every service that does not have that package.
  → `.claude/rules/adapters.md`
- **Never add a second copy of a value or name rule to the builder or to a serializer.**
  `utils/condition-validation.ts` holds each rule once, and where a new one goes there decides which error a service
  gets. → `.claude/rules/conditions.md`
- **Never tell a group from an item with `'$and' in condition`.** Use `isConditionGroup()`.
- **Never look a field name up through the prototype chain.** Field names come from clients. Use `Object.hasOwn()`
  or a `Map`.
- **Never let a field name from a client reach a condition around the list `fields`,** and never give that list a
  default. → `docs/adr/0004-deserialize-demands-the-list-of-fields.md`
- **Never let the type that a client chose for a value reach a condition.** The server chooses it: `types`, or text.
  → `docs/adr/0006-the-server-chooses-the-type-of-a-clients-value.md`
- **Never throw `ConditionInputError` for a mistake in the calling code.** It is for data that was read: a filter, a
  stored condition. Around the reading of a request, services answer it with a 400 and show its text to the client.
  `create()`, `where()` and the methods of `where(field)` throw a plain `Error`.
- **In code, write `isNull()` and `isNotNull()`.** `eq(null)`, `ne(null)` and `{ field: null }` throw: a value that
  was forgotten must not turn into `IS NULL`. → `docs/adr/0005-null-in-code-is-an-error.md`
- **Never guess the database.** The SQL adapters take `{ dialect }`, without a default, and never read
  `client.config.client`. → `docs/adr/0001-the-database-is-named-in-the-constructor.md`
- **Never put into a condition what only one query library understands:** raw SQL, an expression, a path into a JSON
  column. A condition must select the same rows through every adapter.
  → `docs/adr/0002-no-path-into-a-json-column.md`
- **Never add `jsc.minify`, a second build for ES modules, an `.npmignore` or an `.eslintignore`.**
  → `.claude/rules/packaging.md`
- Never write the name of a service, a colleague or a ticket into a tracked file.
- Never push, tag or publish. The owner of the repository does that.

## Read before you touch

| Working on | Read first |
| --- | --- |
| `src/utils/`, `src/builder/`: the check, field names, the two kinds of error, a new operator | `.claude/rules/conditions.md` |
| `src/adapters/`, `src/utils/dialect.ts`, `escape-like.ts`, `client-value.ts`: an SQL adapter, the dialect, patterns, the Kendo adapter, a client's value | `.claude/rules/adapters.md` |
| Code that looks strange, text search, a new version of Knex, Kysely or MikroORM | `docs/library-workarounds.md` |
| A test, the test databases | `.claude/rules/testing.md` |
| `package.json`, `src/index.ts`, `.swcrc`, a `tsconfig`, `scripts/`, a workflow, a release | `.claude/rules/packaging.md` |
| README, `docs/`, the changelog, `AGENTS_INSTRUCTION.md`, this file, a rule file | `.claude/rules/documents.md` |

Why something works as it does: the index of the decisions is `docs/adr/README.md`. Read the matching record before
you propose another design. Its "Alternatives considered" may already hold yours.

## Architecture

- **A condition** is a plain object: an item `{ field, op, value }`, or a group `{ $and: [...] }` or `{ $or: [...] }`.
  `docs/condition-format.md` says what it means. That page is the contract with the services.
- **The builder** (`src/builder/`) writes conditions. `from()` reads one that exists.
- **The check** (`src/utils/condition-validation.ts`) decides what a condition may hold. Every entrance calls it.
- **The serializers** (`src/adapters/`: Knex, Kysely, MikroORM) turn a condition into a query. They must select the
  same rows on PostgreSQL, MySQL, SQL Server and SQLite. `tests/adapter-parity.test.ts` holds that.
- **The deserializer** (`KendoFilterAdapter`) turns a filter from a client into a builder. All of its input can be
  hostile.

The map of the folders is in `docs/development.md`.

## Code style

- ESLint only warns for its limits (complexity 10, 75 lines in a function, 4 parameters, depth 3) and for a name of
  an interface without `I`, and `src` has warnings. Count them before and after a change, and add none.
- `#name` for what is private. Nothing before the name of a type alias.
- No comment that retells the code. A comment gives a reason that the code cannot show.
- An error text names the place and the field: `condition.$and[0] (field 'age'): …`, for a filter `filters[0] (…): …`.

## Before you call a change done

1. The types with the tests, ESLint, and `pnpm tests:dialects` with no skipped test. Say in the report what did not
   run. A change of an adapter is not checked by a run on SQLite alone.
2. `pnpm build && pnpm check:package` when an import, an export, `package.json` or a build setting changed.
3. A new test was seen to fail without the change.
4. **The documents, in the same commit.** Read "Which document to change" in `docs/development.md`. Nearly every change
   that a service notices also needs `CHANGELOG.md` and `AGENTS_INSTRUCTION.md`, which says the same as `docs/` for
   AI agents.
5. A workaround for a fault of a library or a database gets an entry in `docs/library-workarounds.md`. A decision
   that had real alternatives gets a record in `docs/adr/`.
6. Commit messages follow Conventional Commits, with `!` for a breaking change. The body gives the reason.
