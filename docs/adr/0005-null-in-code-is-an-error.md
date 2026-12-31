# ADR 0005 — `null` in a call of the builder is an error

- **Status:** accepted
- **Date:** 2026-12-30
- **Applies from:** 3.0.0

## Context

Since 2.0.0, `$eq` with `null` means `IS NULL`, and `$ne` with `null` means `IS NOT NULL`. The builder accepted `null` in every form: `.where('deletedAt').eq(null)`, `{ deletedAt: null }` and `where('deletedAt', '$eq', null)`.

The same call is written for a value that comes from somewhere else:

```typescript
builder.where('tenantId').eq(tenantId)
```

When `tenantId` is `null` by mistake, this is a valid condition. It selects the rows that belong to no tenant, and nothing reports it. The library cannot tell the two cases apart: a search for empty rows, and a value that was forgotten. The second one silently selects the wrong rows.

A value that is `undefined` already threw in the same place.

## Decision

**Every call that is written in code throws for `null` with `$eq` and `$ne`.** That is `eq(null)`, `ne(null)`, `where(field, '$eq', null)`, `create(field, '$eq', null)`, and in the object form `{ field: null }`, `{ field: { $eq: null } }` and `{ field: { op: '$eq', value: null } }`, also inside a group. The error is a plain `Error`, as for every mistake in the calling code. Its message names the field and what to write: `isNull()` or `{ $isnull: true }`, and `isNotNull()` or `{ $notnull: true }`.

**The types refuse it too.** The parameters of `eq()` and `ne()`, the object form and the value of `where(field, op, value)` take no `null`. Under `strict`, the compiler therefore shows a variable that can be `null` before the code runs.

**Data keeps the meaning.** A condition that is read keeps `null` as `IS NULL` and `IS NOT NULL`: in `from()`, `addCondition()`, `validateCondition()`, `serialize()` and the Kendo adapter. Stored conditions hold such items, and they would break otherwise. The format does not change.

TypeORM made the same choice for its find methods: by default it throws for `null` in a `where` and asks for `IsNull()`. See [Null and undefined handling](https://github.com/typeorm/typeorm/blob/master/apps/website/docs/data-source/5-null-and-undefined-handling.md) in its documentation.

## Alternatives considered

- **Keep `IS NULL` in the object form only,** and refuse `null` in `eq()` and `ne()`. `{ deletedAt: null }` is familiar from MikroORM. Rejected: a variable that is `null` by mistake looks the same there, as in `{ tenantId }`, and the object form is the one that is used most.
- **Only a warning in the documents.** Rejected: a warning does not stop the mistake.

## Consequences

- Code that tested for `NULL` with `eq(null)`, `ne(null)` or `{ field: null }` must change to `isNull()`, `isNotNull()` or `{ field: { $isnull: true } }`. [Upgrading to 3.0](../upgrading-to-3.0.md#replace-null-in-calls-of-the-builder) says how to find the places.
- Code that passes a value which may be `null` on purpose must decide itself between `isNull()` and `eq(value)`.
- The builder and the format now differ in two values: `null` with `$eq` or `$ne`, and an empty list. Both are accepted as data and refused in a call. [What the check refuses](../condition-format.md#what-the-check-refuses) says so.
- `addCondition()` reads data. So `addCondition({ field: 'tenantId', op: '$eq', value: tenantId })` with a `tenantId` that is `null` still means `IS NULL`. To get the error, write the condition as a call of the builder.
- A value of the type `any` passes the compiler, and a project without `strictNullChecks` gets no report from it. There only the error at run time is left.
