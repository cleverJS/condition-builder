---
paths:
  - "src/utils/**/*"
  - "src/builder/**/*"
---

# Conditions: the check, field names, errors, the builder

What a condition is and means is written for users in `docs/condition-format.md`. That page is the contract.

## One check, in three layers

- **`utils/condition-validation.ts` decides what a condition may hold.** `validateFieldName()` checks a name, and
  `validateOperatorValue()` with `VALUE_RULES` a value. `validateConditionItem()` calls both for one item, and
  `validateCondition()` walks a tree. `from()`, the constructor, the Kendo adapter and every `serialize()` run
  `validateCondition()`. `addCondition()` runs only `validateConditionItem()`.
- **A rule for a name goes into `validateFieldName()`, a rule for a value into `VALUE_RULES` or
  `validateOperatorValue()`.** Both take the class of the error, and `FieldBuilder` calls them first, with `Error`. A
  rule that stands only in `validateConditionItem()` makes `.where('f').eq(1)` throw a `ConditionInputError`. A rule
  that stands only in `validateCondition()` is not seen by `addCondition()` or by the builder. No test notices
  either, so add a row for `where()` to the table `WRITTEN_IN_CODE` of `tests/condition-input-error.test.ts`.
- **A value rule is as strict as it is on purpose** (`docs/adr/0003-every-serializer-checks-the-condition.md`). To
  accept more is possible in a minor version. To accept less breaks services, so do not widen a rule "for now".
- `checkDepth()` runs first in `from()` and in `validateCondition()`, before the tree is cloned or walked. A tree of
  some thousand levels overflows the stack there, and the caller gets a crash in place of an error.
- **Two values pass as data and throw in a call of the builder,** both on purpose: an empty list,
  `{ field, op: '$in', value: [] }`, and `null` with `$eq` or `$ne`. A filter from a user can have an empty
  selection, and a stored condition can test for `NULL`. In code, both are nearly always a mistake.

## Group or item

- **`isConditionGroup()` in `utils/type-guards.ts` is the one test.** Never write `'$and' in condition`: a key that
  holds `undefined` counts as absent.
- `{ $and: undefined }` is neither a group nor an item, and it is refused. Read as an empty group, a forgotten list
  would select every row.
- An object that is an item and a group at once is refused, because code that looks only at `field` would not see
  the group.
- `ConditionBuilder.#assertNotConditionShape()` does use `in`. It asks another question: did `where()` get a built
  condition in place of the object form? There any key that is present counts. Leave it.

## Field names

- **`validateFieldName()` refuses a name that is empty, starts with `$`, contains `*` or `?`, or is `__proto__`.** It
  runs at every entrance, also for both sides of the `fields` of a deserializer. Knex, MikroORM and MySQL drivers
  read these names as something else: `docs/library-workarounds.md`, "Names that a library reads in its own way".
  Do not move the rule into single adapters: a condition must mean the same through each of them.
- **Never look a field name up through the prototype chain.** Use `Object.hasOwn()` or a `Map`. A client sends the
  field `constructor`, and a plain `mapping[field]` finds a function.
- `mapFieldName()` serves `serialize()`: a name that is not in `fieldMapping` passes, and the targets are not checked.
  That is how a service reaches a column with an unusual name. Only code writes these targets.
- `fieldResolver()` serves `deserialize()`: a name that is not in `fields` throws. `resolveField()` is the same code for
  one name. Do not give `fields` a default, and do not add a way to pass names around it
  (`docs/adr/0004-deserialize-demands-the-list-of-fields.md`).
- The whole list is read before the first name, so that a mistake in it shows at once: by `fieldResolver()`, or by
  `anyCase()`, which keeps lower-case keys. Look a name up through `keyOf()` of the list, also a key of `types`.

## Two kinds of error

| What | Throws |
|---|---|
| reads data: `from()`, the constructor with a condition, `addCondition()`, `validateCondition()`, `validateConditionItem()`, `pruneEmptyGroups()`, `deserialize()`, `resolveField()`, `resolveValue()`, and the check of the condition in `serialize()` and in its applier | `ConditionInputError` |
| is written in code: `create()`, `where()` in all forms, the methods of `where(field)`, `andGroup()`, `orGroup()`; a wrong option such as `fields`, `dialect` or a limit; a function of `normalize` that returns no text; what an adapter cannot write, and a dialect that is not the one of the query | plain `Error` |

- Around the reading of a request, services answer `ConditionInputError` with a 400 and show its text to the client.
  So a call that is written in code must never throw it. `.where('tenantId').eq(undefined)` as a 400 would be a bug
  that nobody looks at, and its text would show the client an internal name.
- Every new `throw` goes into one of the two tables of `tests/condition-input-error.test.ts`.
- **A message repeats a text that can come from a client only through `quote()`,** which cuts it after 1000
  characters. Repeated in full, a text of a megabyte fills the answer and the log.
- The text names the place and the field: `condition.$and[0] (field 'age'): …`. For a client's filter it is the place
  in the filter, with the field and the operator as the client sent them: `filters[0] (field 'age'): 'gt' …`. Give
  the shared check an `IFilterPlace` for that. Never show the name behind a map, and never list the allowed names.
- Do not turn one class into the other with `try`/`catch`. Pass the kind of error to the shared check.

## The builder

- **The constructor, `create()` and `where()` count their arguments and do not test for `undefined`.**
  `from(undefined)`, `create(undefined)` and `where('f', undefined, 7)` must throw. A forgotten condition must not
  become an empty one, which selects every row, and a forgotten operator must not drop its condition.
- In the object form, `undefined` for an operator key throws in `#handleComplexDescriptorValue()`, also for `$isnull`:
  a forgotten flag would count as `true`. `where(f, '$isnull', undefined)` stays `IS NULL`: an item is passed on so.
- **`from()` and the constructor put an `$or` root into an `$and`.** A `where()` that follows must narrow the result.
  Joined with OR, a client's `logic: 'or'` would get around the tenant condition of the server. Never unwrap it.
- **`null` in a call of the builder throws,** in `eq()`, `ne()`, the object form and `where(field, op, null)`, and the
  types refuse it. A value that was forgotten looks the same as a wish for `IS NULL`, and would select the rows
  without a tenant. `FieldBuilder.#createCondition()` is the one place that decides it
  (`docs/adr/0005-null-in-code-is-an-error.md`).
- The builder copies what it gets (`deepClone()`), and `build()` returns a new copy. A later change by the caller
  must not reach a condition that was already checked.
- `build()` leaves empty groups out and returns a single item without a group around it.
- Several operators on one field, `{ age: { $gte: 18, $lte: 65 } }`, stay one AND, also inside `orGroup()`.
- The object form reads an object as operators. That is a feature and a known trap for values from a request
  (`docs/building-conditions.md`, "A value from a request"). Add no further meaning to a value there.

## A new operator

First ask whether all three adapters can write it with the same rows on four databases. If not, it does not belong
into the format. The places that it touches are listed in `docs/development.md`, "Rules that a change must keep".
Some of them fail without a sign: the entry in `OperatorValueType`, the member of `ConditionItem`, the overloads of
`create()` and `where()`, and the choice of the set, because `PATTERN_OPS` means "is written as `LIKE`".
