# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`@cleverjs/condition-builder` — a TypeScript library that builds nested JSON objects representing SQL WHERE conditions. ORM-agnostic: build conditions once, apply via adapters to Knex, Kysely, MikroORM, or custom targets.

## Commands

- **Build:** `pnpm build` (SWC compilation + TypeScript declarations). `.swcrc` has no `jsc.minify` on purpose: its `compress` step removes the hint that `exportInteropAnnotation` writes, and without the hint `import { ConditionBuilder }` fails in a native ES module.
- **Check the built package:** `pnpm check:package`, after `pnpm build`. It packs the library, puts it into a temporary folder and loads it with `import` and `require()`, also with each peer package missing. The names must match the packed types. The tests load `src`, so nothing else sees a fault of the build.
- **Clean:** `pnpm clean`
- **Run all tests:** `pnpm tests`
- **Run a single test:** `pnpm vitest run tests/condition-builder.test.ts`
- **Live databases:** `pnpm db:up` (PostgreSQL, MySQL, MSSQL in Docker, see `docker-compose.test.yml`), then `pnpm tests:dialects`; `pnpm db:down` to stop.
- **Test coverage:** `pnpm test-coverage`
- **Lint:** `npx eslint src` (must stay at 0 errors)
- **Type check with the tests:** `pnpm exec tsc --noEmit -p tsconfig.json --rootDir .`. Vitest does not check types, so only this command sees a wrong `@ts-expect-error`.
- **CI:** `.github/workflows/test.yml` runs the type check, the lint, `tests:dialects` with the same databases as services, the build and `check:package`. It runs on every pull request and on a push to `main`, and `publish.yml` calls it before a publish. It fails when a test was skipped.

Tests use Vitest with `globals: true` (no imports needed for `describe`/`it`/`expect`). By default all tests run against SQLite (better-sqlite3) — no external services needed; the PostgreSQL, MySQL and MSSQL suites are skipped unless their URLs are set. `tests/adapter-parity.test.ts` is one table of conditions: each runs through Knex and Kysely on every database, and on PostgreSQL, MySQL and MSSQL also through MikroORM 6 and 7, through Knex on a query of MikroORM 6 (`getKnexQuery()`) and through the Kysely of MikroORM 7 (`em.getKysely()`). MikroORM 7 is a dev dependency of the private workspace package `tests/mikro-orm-7`, because one package cannot hold both versions. The selected rows are compared with a reference model written from the README (`tests/support/condition-model.ts`). `tests/condition-input.test.ts` holds what the library accepts and refuses; its tables run through `from()`, `validateCondition()` and `serialize()` of the three SQL adapters. `tests/mikro-orm-varchar.test.ts` (SQL Server only) shows which text MikroORM sends as `varchar`. A new operator, value type or Kendo operator needs a row in the parity table. An operator also needs one in both operator tables of `tests/condition-input.test.ts`, and a Kendo operator one in `tests/kendo-filter-adapter.test.ts`. A test turns red when an operator of `KNOWN_OPERATORS` or `EKendoOperator` is missing from one of these tables. A test with "known defect" in its name expects today's wrong result and turns red when the defect is fixed.

## Architecture

### Builder (`src/builder/`)

- **ConditionBuilder\<TSchema\>** — main entry point. Fluent API to construct condition trees. Created via `ConditionBuilder.create()` or `ConditionBuilder.from()` (parse existing JSON — deep-clones, normalizes operator case, and validates; malformed input throws immediately). Supports `.where()`, `.andGroup()`, `.orGroup()`, then `.build()` to produce a JSON `Condition` object. `.build()` prunes empty groups (empty group = no-op by contract).
- **FieldBuilder** — returned by `builder.where('field')`, exposes typed operator methods (`.eq()`, `.in()`, `.between()`, `.isNull()`, etc.) that return the builder for chaining.
- Raw condition items (plain `{ field, op, value }` objects) are appended via `.addCondition()`, which validates them. There is no raw-SQL wrapper class.

### Type system (`src/builder/interfaces/`)

- `types.ts` — operators (`$eq`, `$ne`, `$gt`, `$like`, `$notilike`, `$in`, `$between`, `$isnull`, etc.), value types (`SimpleValue`, `BetweenValue`, `ComparisonValue`), and `OperatorValueType` mapping that enforces correct value types per operator at compile time.
- `descriptors.ts` — `WhereDescriptor` types for shorthand/object notation input. Multiple operator keys on one field (`{ age: { $gte: 18, $lte: 65 } }`) combine with AND.
- Core union: `Condition = ConditionGroup | ConditionItem`. Groups use `{ $and: Condition[] }` or `{ $or: Condition[] }` — exactly one of the two keys; both at once is rejected by validation.

### Utils (`src/utils/`)

- `condition-validation.ts` — `validateCondition`/`validateConditionItem` (used by `from()`/constructor/`addCondition` and every serializer), `validateFieldName` (refuses a blank name, a leading `$` and any `*`, in a condition and in the `fields` of a deserializer), `validateAndPrune` (the first step of `serialize()` in the three SQL adapters, so do not check values again inside an adapter; Knex and Kysely call it again in the applier, because the caller can change the condition in between), `pruneEmptyGroups` (used by `build()`), `normalizeOperator`, operator category sets (`PATTERN_OPS`, `NULL_OPS`, …).
- `type-guards.ts` — `isConditionGroup` is the one rule that tells a group from an item. Never use `'$and' in condition` for that: a key that holds `undefined` counts as absent, and 2.0.0 dropped an item with such a key from the query. (`ConditionBuilder` uses `in` for another question: whether `where()` got a built condition in place of a descriptor. There any present key counts.) `{ $and: undefined }` is neither a group nor an item and is refused: read as an empty group, a forgotten list would select every row. An object that is both is refused by the validation, because code that checks only `field` would not see the group.
- `condition-input-error.ts` — `ConditionInputError` for wrong content of a condition or a filter, a plain `Error` for a mistake of the developer, because services answer 400 for the first only. A new `throw` belongs to one of the two tables in `tests/condition-input-error.test.ts`.
- `checkDepth` in `condition-validation.ts` — at most `MAX_NESTING_DEPTH` (50) levels of groups. It must run before code that clones or walks a tree: there a deep tree overflows the stack.
- `field-mapping.ts` — `mapFieldName` renames in the serializers, and unknown names pass. `fieldResolver` reads the `fields` of a deserializer, and unknown names throw; the exported `resolveField` is the same code for the field of a sort. Never resolve field names through the prototype chain (field names can be attacker-controlled via deserializers): `Object.hasOwn` or a `Map`.
- `escape-like.ts` — `escapeLikeValue` backslash-escapes `%`, `_`, `\` and `[` (a character class on SQL Server); serializers must emit a matching `ESCAPE` clause. MikroORM cannot, so its adapter relies on the default escape character `\` of PostgreSQL and MySQL. For `dialect: 'mssql'` it rewrites the escapes with `toMssqlLikePattern` (`\_` → `[_]`). Do not replace that with MikroORM's `raw('? escape ?')`: SQL Server gets raw parameters as `varchar`, and characters outside the database's code page arrive as `?` or a similar letter. The same happens to a property with a custom MikroORM `Type` and to a `varchar` column with its own collation, so the rewritten pattern is literal only for strings that MikroORM sends as `nvarchar` (its default). `toMssqlLikePattern` throws for an escape inside a character class (`[\_x]`), because the class would change its meaning; on SQL Server an unclosed `[` is also a class, up to the end of the pattern. Without an escape character a pattern selects the wrong rows: `$like` can match values that contain a backslash, and a negated pattern matches almost every row that is not NULL. So the MikroORM adapter throws for a backslash in any pattern with `'sqlite'`.
- `dialect.ts` — the dialect names (`SqlDialect`), `requireDialect` for the constructors of the Knex, Kysely and MikroORM adapters, and `likeOperator`: the one place that decides between `LIKE` and `ILIKE`.

### Adapters (`src/adapters/`)

Adapters convert between `Condition` objects and external formats:

- **KnexConditionAdapter** (serializer) — applies conditions to a Knex QueryBuilder.
- **KyselyConditionAdapter** (serializer) — returns an applier for Kysely query builders.
- **MikroOrmConditionAdapter** (serializer) — converts to MikroORM filter objects.
- **KendoFilterAdapter** (deserializer) — converts Kendo UI filter format (client-controlled input — validate everything) into `Condition` objects. It converts the filter twice: first with the client's names, only to check it, so that an error never shows an internal name; then with the names for the condition. `maxDepth` and `maxValues` are checked during the reading.
- **ConditionAdapterRegistry** — DI-friendly registry for managing adapter instances by type key. Supports constructor injection with plugins, factory function (`createConditionAdapterRegistry`), and a deprecated `getInstance()` singleton for backward compatibility.

Adapters implement `IConditionSerializer` or `IConditionDeserializer`. Knex, Kysely and MikroORM are optional peer dependencies: use type-only imports, and probe availability at module load (`require.resolve` in try/catch for Knex, a lazy `require('kysely')` in try/catch for Kysely's `sql` helper) — never add a static value import of a peer dependency.

Cross-adapter semantic contract (enforced by `tests/adapter-parity.test.ts`): empty groups are a no-op at any nesting level; `$eq null` → `IS NULL`, `$ne null` → `IS NOT NULL`; empty `$in []` matches nothing, empty `$notin []` matches everything; pattern operators emit `LIKE ? ESCAPE ?` in Knex/Kysely.

The three SQL adapters take the database in the constructor, `{ dialect }`. There is no default, no detection and no dialect per call: MikroORM cannot see the database, the Kysely adapter does not check the name, and most services build the adapters before a connection exists. `$ilike`/`$notilike` are `ILIKE` for `'postgres'` and `LIKE` for every other name. The Knex adapter also compares the name with `qb.client.dialect` when the applier runs, also for a condition that constrains nothing, and throws on a contradiction. Never read `client.config.client` for this: it is a class in a Knex made by MikroORM 6, and 2.0.0 wrote `LIKE` on PostgreSQL because of that. A client that is not in the list, such as Oracle, is not checked. Tests: `tests/adapter-dialect.test.ts` (constructor), `tests/knex-condition-adapter.test.ts` (clients), and the pattern rows of `tests/adapter-parity.test.ts`.

### Field mapping

`serialize()` takes an optional `fieldMapping` (`Record<string, string>`), which only renames: other names pass. `deserialize()` requires `fields` (`AllowedFields`): the names that a client may send, as a list, a `Set`, a map that also renames, or `'*'` for any name. There is no default and no separate `fieldMapping` there, because a map looks like a list of allowed names, and 2.x let every other name through. `IConditionDeserializer` requires the option too: services call the adapter through it, and `tsc` would not report a missing list otherwise.

## Code Style

- Prettier: single quotes, no semicolons, trailing commas (ES5)
- ESLint: strict TypeScript, max cognitive complexity 15, max function length 75 lines, max 4 parameters, explicit member accessibility
- Import order: third-party → `@core/` → relative
