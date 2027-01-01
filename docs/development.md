# Working on the library

This page is for whoever changes the library itself: how to set it up, how to check a change, where things are in the source, which documents to update, and how a release is made. To use the library in a service, start with the [README](../README.md).

- [Set up](#set-up)
- [Check a change](#check-a-change)
- [Find your way in the code](#find-your-way-in-the-code)
- [Rules that a change must keep](#rules-that-a-change-must-keep)
- [Which document to change](#which-document-to-change)
- [Commit](#commit)
- [Release](#release)

## Set up

You need Node.js 22.17 or later, [pnpm](https://pnpm.io) and Docker. `packageManager` in `package.json` names the pnpm version that wrote the lockfile.

```bash
pnpm install
```

The tests on SQLite need nothing else. For PostgreSQL, MySQL and SQL Server, start the three servers in Docker:

```bash
pnpm db:up     # waits until all three answer
pnpm db:down   # stops them and drops their data
```

They listen on the ports 55432, 53306 and 51433, so they do not collide with a server that you have installed. The SQL Server image exists only for amd64, and on an ARM machine Docker emulates it.

## Check a change

| Command | What it checks |
|---|---|
| `pnpm tests --run` | the whole suite on SQLite. The suites of the other databases are skipped. Without `--run` it watches the files |
| `pnpm tests:dialects` | the whole suite on all four databases. Needs `pnpm db:up` |
| `pnpm vitest run tests/condition-builder.test.ts` | one file. Add `-t "<name>"` for one test |
| `pnpm exec tsc --noEmit -p tsconfig.json --rootDir .` | the types of `src/` and `tests/`. Vitest does not check types, so only this command sees a wrong `@ts-expect-error` |
| `pnpm exec eslint src` | style and complexity. It must give no errors |
| `pnpm build` | writes `dist/`: JavaScript with SWC, declarations with `tsc` |
| `pnpm check:package` | the package as a service gets it. Reads `dist/`, so run `pnpm build` first |
| `pnpm test-coverage` | the suite with a coverage report |

**A green run without the databases proves little.** Most tests run a condition on a real database, and without a server they are skipped, not failed. Before you finish a change of `src/`, run `pnpm tests:dialects` and look at the last lines: no test may be skipped.

**`pnpm check:package` finds what the tests cannot.** The tests load `src/`, so a fault of the build goes unnoticed. This check packs the library, puts it into an empty folder and loads it with `import` and with `require()`. It does so once with all peer packages and once without each of them. It also compiles a small ES module app against the packed types.

**CI runs all of this** for every pull request and for every push to `main`: the workflow `Tests` in `.github/workflows/test.yml`. It starts the same three servers, and it fails when a test was skipped. A second job runs the SQLite tests, the build and the package check on Node.js 22.17.0, the oldest version that `engines` allows.

## Find your way in the code

```text
src/
├── index.ts                         everything that the package exports
├── builder/
│   ├── ConditionBuilder.ts          create(), from(), where(), the groups, build()
│   ├── FieldBuilder.ts              the operator methods behind where(field)
│   └── interfaces/                  the types of a condition, of the operators and of the object form
├── adapters/
│   ├── KnexConditionAdapter.ts      condition to Knex
│   ├── KyselyConditionAdapter.ts    condition to Kysely
│   ├── MikroOrmConditionAdapter.ts  condition to a MikroORM filter
│   ├── KendoFilterAdapter.ts        Kendo filter to builder
│   ├── ConditionAdapterRegistry.ts  adapters under a key
│   └── interfaces/                  IConditionSerializer, IConditionDeserializer, the options
└── utils/
    ├── condition-validation.ts      the one check of a condition, empty groups, operator spelling
    ├── type-guards.ts               isConditionGroup(), the one test for group or item
    ├── deep-clone.ts                the copy that the builder and from() make of what they get
    ├── operator-sets.ts             the operators in sets. The check and the adapters decide by the set
    ├── condition-input-error.ts     ConditionInputError
    ├── field-mapping.ts             fieldMapping of serialize(), fields, types and normalize of deserialize(), anyCase(), resolveField(), resolveValue()
    ├── client-value.ts              the type of a client's value: text, or what types names
    ├── escape-like.ts               escapeLikeValue(), the pattern form for SQL Server
    └── dialect.ts                   the database names, LIKE or ILIKE, the escape character of a pattern
tests/
├── adapter-parity.test.ts           one table of conditions, through every adapter on every database
├── condition-input.test.ts          what every entrance accepts and refuses
├── support/                         the databases, the adapters, the reference model of the rows
└── mikro-orm-7/                     a package of its own that holds MikroORM 7
scripts/check-package.mjs            pnpm check:package
```

The root package has MikroORM 6 as a dev dependency, and `tests/mikro-orm-7` has version 7, because one package cannot hold both. The parity table runs through both.

Code that looks strange may work around a fault of a library. [Library workarounds](library-workarounds.md) lists these places and says when each one can go. Why the larger choices were made is in the [decision records](adr/README.md). Read the matching one before you propose another design.

## Rules that a change must keep

**One condition selects the same rows through every adapter.** This is the promise of the library, and `tests/adapter-parity.test.ts` holds it. Each row of its table is a condition. It runs through Knex and Kysely on four databases. On PostgreSQL, MySQL and SQL Server it also runs through MikroORM 6 and 7, through Knex on a MikroORM 6 query and through the Kysely of MikroORM 7. The selected rows are compared with a small model in `tests/support/condition-model.ts`, which is written from [Building conditions](building-conditions.md) and [The condition format](condition-format.md) and not from the adapters.

- A new operator, a new kind of value or a new Kendo operator needs a row in that table.
- An operator also needs a row in both operator tables of `tests/condition-input.test.ts`, and a Kendo operator one in `tests/kendo-filter-adapter.test.ts`. A test fails when an operator is missing in one of them.
- Compare rows, not the text of a query. A query can look right and select the wrong rows.
- A test with "known defect" in its name expects today's wrong result. It fails when the defect is fixed, and then the test and its [entry](library-workarounds.md) go.

**A new operator must mean the same through every adapter.** First ask whether all three SQL adapters can write it, with the same rows on all four databases. An operator that one of them cannot write does not belong into the format. The one known exception is the MikroORM adapter with `'sqlite'`: it is not tested, and it refuses escaped patterns. An operator that passes this question touches all of these places, in one change:

1. `src/builder/interfaces/types.ts`: the union of its kind, and an entry in `OperatorValueType`. Without the entry, the object form takes any value for it. An operator of a new kind also needs a member of the union `Operator`, an interface in the union `ConditionItem`, an overload of `create()` and of `where()`, and the export of its type in `src/index.ts`. Without them a service cannot write the operator in TypeScript, and no test notices, because the tables of the tests cast their rows.
2. `src/utils/operator-sets.ts`: its set. The set decides more than the kind of value: `PATTERN_OPS` is for what the adapters write as `LIKE`. Another operator that takes text needs a set of its own. A new set also needs an entry in `VALUE_RULES` of `condition-validation.ts`.
3. `src/builder/FieldBuilder.ts`: a method. `ConditionBuilder.#applyOperator()`: a case.
4. Each of the three SQL adapters.
5. `KendoFilterAdapter`, if a Kendo operator becomes the new one.
6. The tests: the rows that the list above names, and what the operator selects in `tests/support/condition-model.ts`.
7. The documents: the operator table in [building-conditions.md](building-conditions.md#operators) and in `AGENTS_INSTRUCTION.md`, the list of operators and their meaning in [condition-format.md](condition-format.md#what-a-condition-means), and the changelog.

**A rule has one place.** What a condition may hold is decided in `utils/condition-validation.ts`, for the builder, `from()` and the three SQL adapters. `LIKE` or `ILIKE` is decided in `likeOperator()`. Do not add a second copy of such a rule to the builder or to one of these adapters: two copies have disagreed before, and then one condition meant two things.

Where a new rule goes inside that file decides which error a service gets. A rule for a field name goes into `validateFieldName()`, and a rule for a value into `VALUE_RULES` or `validateOperatorValue()`. Both take the class of the error, and `FieldBuilder` calls them first, with `Error`. A rule that stands only in `validateConditionItem()` makes `.where('age').gte(18)` throw a `ConditionInputError`, which a service may answer with a 400. A rule that stands only in `validateCondition()` is not seen by `addCondition()` and by the builder. No test notices either mistake, so add a row for `where()` to the table `WRITTEN_IN_CODE` of `tests/condition-input-error.test.ts`.

**Field names and values can come from a client.**

- Never look a field name up through the prototype chain. Use `Object.hasOwn()`, or a `Map`: a field named `constructor` must not find a function.
- Throw `ConditionInputError` from what reads data: `deserialize()`, `resolveField()`, `resolveValue()`, `from()`, `addCondition()`, `validateCondition()`, and the check of the condition in `serialize()` and in its applier. Throw a plain `Error` from a call that is written in code, such as `create()`, `where()` and the methods of `where(field)`. Throw it also for a wrong option, for what an adapter cannot write, and for a dialect that is not the one of the query. The class says that data is wrong, not whose data. Around the reading of a request a service answers it with a 400 and shows its text to the client, so a call that is written in code must never throw it. From `serialize()` it means a condition that the service wrote itself, and stays a 500. `tests/condition-input-error.test.ts` holds which is which.
- An error for a filter names the field as the client sent it, never the name it is mapped to.

**The peer packages stay optional.** A service needs only the query library that it uses. So no file of `src/` may load `knex`, `kysely` or `@mikro-orm/core` when the package is imported.

- Take their types with `import type`.
- Where a value of the package is needed, as `sql` of Kysely, load it with `require()` in a `try`, and throw in the constructor of the adapter when it is missing.
- `pnpm check:package` proves this on the built package.

**Only a package that the code loads is a peer package.** GitHub Packages does not pass the word "optional" on, so npm and pnpm install every peer package in every service: see [An optional peer package arrives as a required one](library-workarounds.md#an-optional-peer-package-arrives-as-a-required-one). For this reason `mysql2` is none ([ADR 0008](adr/0008-mysql2-is-no-peer-package.md)). The version of it that a service needs stands in the README, in the upgrade page and in `AGENTS_INSTRUCTION.md`.

**A known fault in a peer package raises the version that the library demands.** When Knex, Kysely or MikroORM gets a new advisory, the range in `peerDependencies` moves to the version that fixes it. When `mysql2` gets one, the version in those three documents and the dev dependency move. Look in the security advisories of each repository on GitHub: OSV and `npm audit` do not show most of them. A narrower range is a breaking change for a service that is below it, so the changelog and the upgrade page name it. Before a range changes, run the suite once on the lowest versions that it allows, in a copy of the repository: the dev dependencies are the newest ones.

**The build stays CommonJS with the hint for named imports.** `.swcrc` sets `exportInteropAnnotation` and has no `jsc.minify`: see [Minifying removes the names of the exports](library-workarounds.md#minifying-removes-the-names-of-the-exports). Do not add a second build for ES modules. Two copies of the package in one process would not share their classes, and `instanceof ConditionInputError` would fail between them.

## Which document to change

Change the document in the same commit as the code. Otherwise the two drift apart, and services rely on the documents.

| Changed | Update |
|---|---|
| Anything a service notices: behaviour, types, errors, peer ranges, the Node.js version | [CHANGELOG.md](../CHANGELOG.md), `AGENTS_INSTRUCTION.md` |
| `create()`, `where()`, the groups, an operator, `build()`, what the builder refuses | [building-conditions.md](building-conditions.md) |
| The shape or the meaning of a condition, the check, `from()` | [condition-format.md](condition-format.md) |
| `KendoFilterAdapter`, `fields`, `anyCase()`, `types`, `normalize`, `resolveField()`, `resolveValue()`, the limits, `ConditionInputError` | [client-filters.md](client-filters.md) |
| An SQL adapter, `dialect`, `fieldMapping`, text search, the registry | [adapters.md](adapters.md) |
| The interfaces of an adapter, the exported helpers for one | [custom-adapters.md](custom-adapters.md) |
| A workaround for a fault of a library or a database, or the tested version of one | [library-workarounds.md](library-workarounds.md) |
| A script in `package.json`, the test databases, the workflows, the release | this page |
| A decision that had real alternatives | a new record in [adr/](adr/README.md) |
| A rule for whoever changes the code, a command | `CLAUDE.md` and the files in `.claude/rules/` |

`AGENTS_INSTRUCTION.md` holds the same facts in a dense form for AI agents that work in a service. It stays at the root of the package under this name, because services point to it there.

A new page needs a row here and in the table of the [README](../README.md#documentation). The package takes every `docs/*.md` and `docs/adr/*.md`, and nothing else from `docs/`. So a page must not use a picture or a file in another folder, and it may link only to files that are in the package.

Every TypeScript example in a document must compile and do what the text says. Run it before the commit.

## Commit

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), such as `fix: keep a range on one field together inside orGroup()`. Mark a breaking change with `!` before the colon. The body gives the reason when it is not plain from the change.

## Release

A push publishes nothing. A published GitHub Release starts the workflow `Release Package`. It runs the workflow `Tests`, compares the tag with the version in `package.json`, and publishes to GitHub Packages.

1. In `CHANGELOG.md`, replace `Unreleased` in the heading of the version with the date, and correct the compare links at the bottom.
2. Set the same version in `package.json`. The workflow stops when the tag and this version differ.
3. Commit both as `chore(release): X.Y.Z`, and bring the commit to `main` through a pull request.
4. Create a GitHub Release with the tag `X.Y.Z`.

A version with a suffix, such as `3.1.0-rc.1`, is published under the npm tag `next`. Every other version becomes `latest`.

To see what would be published, start the workflow by hand with `dry_run`. **Started by hand without `dry_run`, the workflow publishes,** but only from a tag that equals the version. From a branch it stops.

A fix for an older major version comes from a branch of its own, and its version has no suffix. So it would become `latest` and replace the newest version for everybody who installs without a version. A branch from an old tag also has the old workflow, which publishes without a check of the tag when it is started by hand. So take `publish.yml` and `test.yml` from `main` first, and change the npm tag in the workflow of that branch.
