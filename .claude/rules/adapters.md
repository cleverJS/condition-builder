---
paths:
  - "src/adapters/**/*"
  - "src/utils/dialect.ts"
  - "src/utils/escape-like.ts"
  - "src/utils/client-value.ts"
---

# Adapters

How to use the adapters is in `docs/adapters.md` and `docs/client-filters.md`, and what an adapter of a service must
keep in `docs/custom-adapters.md`. Which class of error to throw: "Two kinds of error" in `.claude/rules/conditions.md`.

## The three serializers

- **`serialize()` starts with `validateAndPrune(condition)`.** It throws for a faulty condition and returns `null`
  when nothing limits the query. Do not check a value inside a serializer: the shared check already did, and a
  second rule will disagree with it.
- **The appliers of Knex and Kysely call it again** when they build the query. The caller can change the condition
  between `serialize()` and that moment, and a filter that was added then must not get lost.
- **The meaning is fixed:** `docs/condition-format.md`, "What a condition means". Every adapter gives the same rows for
  an empty group, `$eq null`, an empty list and a row with `NULL`. `tests/adapter-parity.test.ts` holds it, so a
  change of one adapter is finished only when that table passes on all four databases.
- **Keep the `default` branch that throws for an unknown operator.** An operator that an adapter skips makes the
  filter wider. The branch is not reached for an operator in `PATTERN_OPS`: all three adapters write those as `LIKE`.
- What a serializer cannot write, such as a pattern through MikroORM for SQLite, throws a plain `Error`.
- Names go through `mapFieldName()`. It reads only the map's own keys.

## The database is named, never guessed

- The constructors call `requireDialect()`. There is no default, no detection and no dialect for one call
  (`docs/adr/0001-the-database-is-named-in-the-constructor.md`). Do not add one "for convenience": MikroORM never
  sees a connection, and Kysely has no public way to ask.
- **`likeOperator()` in `utils/dialect.ts` is the one place that decides between `LIKE` and `ILIKE`.**
- The Knex adapter compares its dialect with `qb.client.dialect` when the applier runs, before the empty groups are
  removed, so that a wrong name throws also for an empty condition. **Never read `client.config.client` for this:** it
  is a class in a Knex that MikroORM 6 made, and a wrong name is then no longer noticed. A client that
  `CLIENT_DIALECTS` does not know is not checked.

## Patterns

- Knex and Kysely write `like ? escape ?` for every pattern, with the backslash as a parameter. SQLite and SQL
  Server have no escape character unless the query names one.
- **For `'mssql'` it is `like ? escape '\'`, and only there:** `likeEscape()` in `utils/dialect.ts`. A second parameter
  for each pattern breaks a filter that `maxValues` lets through. **Do not write `N'\'`:** it selects other rows where a
  service sends its text as `varchar` (`docs/adr/0007-one-limit-for-the-size-of-a-filter.md`).
- **Every pattern goes through `completeLikePattern()` on its way into a query,** or through `toMssqlLikePattern()`,
  which gives the same rows. A last backslash that escapes nothing then means a backslash on every database. The
  condition keeps the pattern as it was written: only the query changes.
- **Read `docs/library-workarounds.md`, section "MikroORM", before you touch `#convertPattern()` or
  `toMssqlLikePattern()`.** MikroORM writes no `ESCAPE`. The adapter therefore rewrites the escapes for `'mssql'` and
  throws for a backslash with `'sqlite'`.
- **Do not replace the rewrite with `raw('? like ? escape ?')`.** MikroORM sends the parameters of a raw fragment to
  SQL Server as `varchar`, and text outside the code page of the database then matches the wrong rows.
- The negation of a pattern goes around the whole MikroORM filter. Inside a property, MikroORM 6 refuses `$not`, and
  MikroORM 7 gives the right rows only from 7.2.17 on.

## The Kendo adapter reads a client

Everything in its input can be hostile: the field, the operator, the value, the shape and the size.

- **A field name reaches the condition only through the resolver** that `fieldResolver(options)` returns. `fields`
  is required in the class and in `IConditionDeserializer`. Services call the adapter through the interface, and
  only then `tsc` reports a call without the list.
- **The filter is converted twice.** The first time with the client's names, only to check it. So no error shows a
  name from the right side of a map. Keep that order when you add a check. What a reading counts, such as the values,
  lives in `IReading`, new for each of the two: a counter outside it counts twice. Code of the service, as a function
  of `normalize`, runs in the second reading only: once for each value, and only for a filter that passed the first.
- **A converter that changes the value checks its type first,** as `escapedText()` does. After the change the shared
  check sees only the result: text made from an object looks like any other text.
- **The type of a client's value comes from the server:** from `types`, and text without it. Never let the JSON
  type of a value reach the condition. A number for a column of text makes SQL Server convert the column, and the
  answer then depends on rows that the caller may not see (`docs/adr/0006-the-server-chooses-the-type-of-a-clients-value.md`).
  `readClientValue()` in `utils/client-value.ts` is the one reader, also behind the exported `resolveValue()`.
- **A new option** is declared in `interfaces/IConditionAdapter.ts`, because services call through the interface. A
  limit for the size goes into `IDeserializationLimits`, which the constructor takes too. What belongs to a route, as
  `fields`, `types` and `normalize`, goes into `IDeserializationOptions` only: the constructor must not take it. A
  wrong value throws a plain `Error` before the filter is read, as `readLimit()` does. `maxDepth` and `maxValues`
  are checked while the filter is read, not after the tree is built.
- Look an operator up with `Object.hasOwn(KENDO_CONVERTERS, operator)`. The operator `__proto__` must end in the
  usual "Unsupported Kendo operator".
- Text goes through `escapeLikeValue()`. The negated text operators use `$notilike`, so that an operator and its
  negation treat letter case alike.
- A new Kendo operator needs a converter, a member of `EKendoOperator` and of `KendoOperator`, and the rows that
  `.claude/rules/testing.md` names.

## Optional peers

- **No file here loads `knex`, `kysely` or `@mikro-orm/core` when the package is imported.** Take types with
  `import type`. The Knex and MikroORM adapters only ask `require.resolve()` whether the package is there. The
  Kysely adapter needs the value `sql`, and takes it with `require('kysely')` inside a `try`.
- The constructor throws when the package is missing. `scripts/check-package.mjs` expects that message to begin with
  `<Adapter> requires the "<package>" package`.
- The type of the Kysely applier, `<QB>(qb: QB) => QB`, has no constraint on purpose. A constraint would bring the
  invariant generics of Kysely into the public type.

## The registry

`getInstance()` and `resetInstance()` of `ConditionAdapterRegistry` are deprecated: use them in no new code and in
no example.
