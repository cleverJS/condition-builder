# ADR 0003 — Every serializer checks the condition, with the strict rules of `from()`

- **Status:** accepted
- **Date:** 2026-12-29
- **Applies from:** 3.0.0

## Context

Until 2.x only the builder and `ConditionBuilder.from()` checked a condition. The adapters for Knex, Kysely and MikroORM trusted what they got. A condition that was written by hand, or loaded from a store, and passed straight to `serialize()` was never checked. This allowed:

- `undefined` as a value through Kysely selected no row and gave no error.
- An object as a value through MikroORM was read as an operator: `{ $ne: null }` in the place of a value changed the filter.
- `null` in a list reached the query. `$in` with `null` missed the rows that are `NULL`.
- An object that is an item and a group at once, `{ field, op, value, $or: [...] }`, got past code that looks only at `field`. The adapter then ran the group.

The MikroORM adapter had some checks of its own, beside the rules of `from()`. The other two adapters had none.

## Decision

**Each serializer starts with the same check that `from()` uses.** It is one function, and it also removes the empty groups. The Knex and Kysely adapters return a function that adds the `WHERE` part to a query later, the applier. They run the check twice: in `serialize()`, so that the error comes early, and again when the applier builds the query, because the caller can change the condition in between.

**The check is exactly as strict as `from()` was.** It was not widened for values that some adapters could handle, such as a `bigint`, or a boolean or a `Date` in a list.

Three rules were sharpened for every entrance at the same time:

- **An item that also holds a group is refused.**
- **A group key that holds `undefined` counts as absent,** and `isConditionGroup()` is the one function that tells a group from an item. So `{ $and: undefined }` is refused. A forgotten list must never mean "every row".
- **A list with a hole is refused,** also by `from()`.

## Alternatives considered

- **Add booleans and dates in lists, and `bigint`, to the shared rule.** They work through most adapters. Rejected for now, for this reason: a rule can be made wider later without a major version, and it cannot be made narrower. No code that was known at the time builds such a condition by hand, so the strict rule breaks nothing known. The cost was named when it was decided: only a part of the refused conditions was wrong before, and the others are refused for the sake of one rule.
- **Leave the adapters as they were.** Then the faults of the context stay, and each of them selects wrong rows without an error.
- **Read `{ $and: undefined }` as an empty group.** This was built first and taken back before the review. An empty group limits nothing, so a forgotten variable would have matched every row.
- **Check only in `serialize()`.** This was the first version. A reviewer found that a condition which was completed after `serialize()` then lost its new part in the query. So the function that the Knex and Kysely adapters return checks again.

## Consequences

- `serialize()` throws for conditions that 2.x accepted. [Values a condition cannot hold](../condition-format.md#values-a-condition-cannot-hold) lists them and says what to write instead.
- A condition from the builder, from `from()` or from the Kendo adapter is not affected.
- The checks that the MikroORM adapter had for itself are gone. One rule now has one place.
- An adapter does not rewrite operators, as `from()` does. A stored condition with `$EQ` must go through `from()` first.
- One gap is left: Knex writes nested groups only when the query is compiled. A change of the condition after the applier ran is not checked. Only the code of a service can cause this. It is listed in [Library workarounds](../library-workarounds.md#nested-groups-are-written-late).
