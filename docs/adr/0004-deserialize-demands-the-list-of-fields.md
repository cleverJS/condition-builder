# ADR 0004 — `deserialize()` demands the list of fields, and `'*'` means any field

- **Status:** accepted
- **Date:** 2026-12-30
- **Applies from:** 3.0.0

## Context

The Kendo adapter turns a filter from a browser into a condition. Until 2.x it took every field name that the filter held. So a client could filter by a column that the response never shows, such as `password_hash` with `startswith`, and learn the value from the rows that come back, one character at a time.

The adapter had an option `fieldMapping`, which renames fields. It looked like a list of the allowed names, and it was not one: a name that is not in the map passed through unchanged. The README said so in one line. But a developer who writes such a map takes it for the list.

A check in another layer, such as the validation of the request body, does not close this. Such a check can stop running for some routes without a sign. The conversion of the filter is the one step that every such request passes.

Other filter libraries have met the same fault and closed it in a major version. [Ransack](https://github.com/activerecord-hackery/ransack/blob/main/CHANGELOG.md) for Ruby requires an explicit list since 4.0.0, and [django-filter](https://github.com/carltongibson/django-filter/blob/main/docs/guide/migration.txt) since 1.0. Both kept an explicit word for "all".

## Decision

**`deserialize()` requires the option `fields`,** in the class and in the interface `IConditionDeserializer`. A filter with a field that is not allowed throws.

**One option holds the allowed names and the renaming.** It is a list of names, in which a map stands for the names that differ: `['name', 'status', { EntryId: 'id' }]`. A map alone and a `Set` are accepted too. The names are those that the client sends. `fieldMapping` is gone from `deserialize()`. It stays in `serialize()`, where it only translates.

**`'*'` means any field.** It can stand alone or in the list, so that "no limit, but one field is renamed" can be said: `['*', { EntryId: 'id' }]`.

**A field name that starts with `$`, contains `*` or `?`, or is `__proto__` is refused at every entrance of the library,** not only by this list. The first two were decided with the list. The review of the code added the other two, which have the same kind of fault behind them. [Library workarounds](../library-workarounds.md#names-that-a-library-reads-in-its-own-way) has the reason.

**`resolveField(name, fields)` makes the same check for one name.** A service uses it for the field of a sort, because the order of the rows gives a hidden value away as a filter does.

## Alternatives considered

Whether the list is required:

- **Optional.** The owner of the library first leaned to this, for code that builds a filter on the server, where a foreign field cannot get in. Rejected: an optional list helps only the developer who already remembers it. Code on the server builds conditions with the builder, not with a Kendo filter. Where it does build such a filter, the cost is one word, `'*'`.
- **Optional in 3.0.0, required in the next major version.** Every service would change twice, and the gap would stay open in between. A required option can become optional later without a break. The other way needs a major version.
- **Optional, but a map that is given is also the list.** This closes the case of a map that is taken for a list. It does not help where nothing is passed.
- **A warning in the log when the list is missing.** A warning does not stop a release, and a line for every request is noise.
- **Only a warning in the README.** The README already said that other names pass through. A warning does not change code that is already written.
- **A setting of the adapter's constructor.** One adapter serves all routes of a service, and the list differs from route to route. A route for administrators needs a longer list than a route for everybody.
- **Leave the check to a layer above,** such as a shared package for one web framework. It can be skipped without a sign, and a service without that framework cannot use it.

The shape of the option:

- **Two options: `fields` for the names and `fieldMapping` for the renaming.** Its points: one array holds exactly the names that can reach the query, `fieldMapping` keeps one meaning in both directions, and "no limit" is a value of its own type. Rejected because `{ fieldMapping, fields: 'any' }` compiles, looks safe and is the old gap. A renamed field also stands in two places, and the client may send the internal name as well.
- **A whole value `'any'`, which cannot be combined with a renaming.** Rejected by the owner: the case "no limit, but one field is renamed" must be expressible.
- **`'*'` only as a constant that data cannot produce,** a symbol, and no plain name beside it. The objection behind it: a list that is computed from data can carry a `'*'` and switch the limit off, and the type of a list cannot forbid that. Not taken, for this reason: a list that comes from the data of a client lets the client name any column already, so a star in it adds nothing. The owner also found `'*'` easier to read in code than `'any'`.

Where else a list could stand:

- **In `serialize()`.** No. There the condition already holds the client's part and the server's own conditions as one tree, and the code that calls `serialize()`, often a repository class, does not know the route.
- **In `ConditionBuilder.from()`.** It is the right place for a condition that a client sends in the library's own format. Nothing needs it yet, and it can be added later without a break.

The refused names:

- **Refuse `$` only in the MikroORM adapter and `*` only in the Knex adapter,** because only these two give the names a meaning. Rejected: a condition must mean the same through every adapter, and two rules for one format break that.

Left out on purpose: matching names without regard to letter case, and types for the values of a field. Both can be added later.

## Consequences

- Every call of `deserialize()` must change. Because the interface requires the option too, the compiler reports each call, also a call through the registry.
- **The shortest repair of a call with a complete map is the safe one:** `{ fieldMapping: map }` becomes `{ fields: map }`, and the map is now the list.
- **The shortest repair of a shared helper is the unsafe one.** `{ fields: '*' }` inside a function that all routes use compiles, keeps the tests green and leaves every route open, and the code now says that this is on purpose. The upgrade page and the page about client filters warn against it.
- The names are compared exactly. A service that accepts names in any letter case, or both the client's name and the internal one, keeps its own check and passes its resolved names.
- A column with one of the refused names cannot be named in a condition. It is reached through `fieldMapping` of `serialize()`, whose targets are not checked.
- An error for a filter names the field as the client sent it, so the names behind a map stay hidden.
