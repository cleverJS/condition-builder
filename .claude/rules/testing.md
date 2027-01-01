---
paths:
  - "tests/**/*"
  - "vitest.config.ts"
  - "docker-compose.test.yml"
---

# Tests

The commands are in `CLAUDE.md`, and how the test databases start is in `docs/development.md`.

## The databases

- **SQLite always runs. PostgreSQL, MySQL and SQL Server run only when their URLs are set,** which
  `pnpm tests:dialects` does. Without them their suites are skipped, and the run is green. A green `pnpm tests --run`
  therefore proves a change of an adapter on one database of four.
- **CI fails when a test was skipped or is a todo.** Leave no `it.skip`, `it.todo` or `.only` in a file. A database
  that is missing is handled by `describe.skipIf(skipReason !== null)` with the `DATABASES` of
  `tests/support/databases.ts`, and CI has all of them.
- **The servers are defined in three places:** `docker-compose.test.yml`, the `services` of
  `.github/workflows/test.yml`, and the URLs in the script `tests:dialects` of `package.json`. Change an image, a port
  or a password in all three. Otherwise CI goes on testing the old one, and stays green.
- Give the table of a new test file a name of its own, `cb_<subject>`, and drop it at the end. Several sessions can
  use the same servers at the same time. When a test on a server fails, run it alone once more before you look for a
  defect.
- `vitest.config.ts` sets `TZ` to a zone that is not UTC on purpose. In UTC a `Date` that is shifted by the offset
  of the process would pass unnoticed.
- MikroORM 7 lives in the package `tests/mikro-orm-7`, because the root has version 6 and one package cannot hold
  both. `openMikroOrm()` fails with "Run pnpm install" when that package has no `node_modules` of its own.

## What holds which promise

- **`tests/adapter-parity.test.ts`: one condition selects the same rows through every adapter on every database.** It
  is one table. A new operator, a new kind of value or a new Kendo operator needs a row there. For an operator a test
  fails when the row is missing. For a new kind of value nothing reminds you.
- **The expected rows come from `tests/support/condition-model.ts`,** a small model written from
  `docs/building-conditions.md` and `docs/condition-format.md`. Never write it from an adapter or from the SQL: then
  the test and the code are wrong together. When the model and the pages differ, one of them is a defect.
- `tests/condition-input.test.ts`: what every entrance accepts and refuses. Its tables run through `from()`,
  `validateCondition()` and `serialize()` of the three adapters. An operator needs a row in both of its operator tables.
- `tests/condition-input-error.test.ts`: which `throw` is a `ConditionInputError` and which a plain `Error`. A new
  `throw` goes into one of its two tables.
- `tests/kendo-filter-adapter.test.ts`: each Kendo operator, each form of `fields`, the limits, and the texts of the
  errors. Tests of services compare these texts, so a text in its table `UNCHANGED` changes only with a changelog entry.
- `tests/client-value.test.ts`: what a value of a client becomes, the options `types` and `normalize`.
- `tests/mysql-no-backslash-escapes.test.ts`: MySQL in the mode `NO_BACKSLASH_ESCAPES`, through Knex and Kysely. It
  sets the mode for its own connections only. A test that sets it for the server breaks the other suites.
- `tests/client-value-databases.test.ts`: a client's value on the four databases, with a type and without. It holds
  the case that the text rule closes: a number for a column of text must give the caller's rows and no error.
- **`tests/hostile-filters.test.ts`: whatever a client sends is refused with a `ConditionInputError`, or it finds no
  row that the server's own condition excludes,** through every library on every database. Its cases are lists at the
  top of the file, and random filters from fixed seeds. **When you find a new way around a condition, add one more
  entry to a list.** A red test shows the shortest filter that fails. For an odd filter an error of the database or of
  MikroORM counts as "no row", unless it says that the query was broken.
- That file has no model of the expected rows. It compares the libraries with each other, so a fault that is the same
  in all of them shows only in `adapter-parity.test.ts`. A new Kendo operator comes in by itself, from
  `EKendoOperator`.
- `tests/large-filters.test.ts`: no Kendo operator sends more than one parameter for a value to SQL Server. Text filters
  and lists at the default limit run on PostgreSQL, MySQL and SQL Server. SQLite runs 900 text filters, the limit that
  the page advises for it, and a list of 2000.
- `tests/support/runs.ts` opens a table through every library on one database, for a test that compares rows.

## Rules

- **Compare rows, not the text of a query.** A query can look right and select the wrong rows, and a filter object
  can look right and be refused by MikroORM. A test of text also passes when the code and the test share one mistake.
- **Show that a new test fails without the change.** Undo the change, see the test fail, put the change back.
- **Vitest checks no types.** `pnpm exec tsc --noEmit -p tsconfig.json --rootDir .` checks `src/` and `tests/`. A test
  for the types is a line with `// @ts-expect-error`, and only this command sees whether the error is still there.
- A test with "known defect" in its name expects today's wrong result. It fails when the defect is gone. Then remove
  the test and the entry in `docs/library-workarounds.md` together.
- `tests/mikro-orm-varchar.test.ts` is of the same kind: it holds the wrong rows that SQL Server returns for text
  sent as `varchar`, and for a value with a backslash before a line break. When it fails after a new MikroORM version,
  the entry of that page changes.
- Tests that state a sentence of `docs/` keep the page in step: when such a test changes, change the sentence, and the
  other way round.
