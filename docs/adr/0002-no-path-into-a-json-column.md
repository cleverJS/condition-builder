# ADR 0002 — A condition cannot filter on a value inside a JSON column

- **Status:** accepted
- **Date:** 2026-12-29
- **Applies from:** 3.0.0

## Context

A filter on a value inside a JSON column was built for the library and never released. An item had one more key, a path: `{ field: 'meta', path: ['status'], op: '$eq', value: 'active' }`, written with `whereJson(field, path)`. It was finished and tested on four databases.

Before the release, two things were checked: what the JSON filters in real services look like, and whether the three adapters agree.

**The JSON filters in the services that were looked at do not fit this narrow form well.**

- Every one of them was raw SQL, a Knex method or a Kysely fragment. None went through a condition.
- The services on PostgreSQL need more than one value at one path. One puts all its filters into a single SQL/JSON path, because each separate expression costs time. Another searches the elements of an array. A third tests whether one JSON document contains another.
- The narrow form, one path and one value, did appear in fixed queries that a developer wrote in a repository class. Some of them compare as text on purpose. The contract of the feature was different: text matches only JSON text. After a move to the library, a row that stores a number would probably no longer match.

**The MikroORM adapter did not keep the contract.**

- On PostgreSQL with mixed data, 30 of the 58 cases of the contract differed from Knex and Kysely: 8 returned other rows and 22 failed.
- On SQL Server, a filter for `имя` found the row `???`.
- A repository class that uses the MikroORM adapter for one call and the Kysely adapter for another could have answered the same JSON condition in two ways.

## Decision

**Version 3.0.0 has no JSON paths.** `whereJson()` and the key `path` are removed from the code. The work is kept outside the release.

The deciding reason is the cost of a mistake. A published format is hard to take back: to change the meaning of a released `path` would break conditions that somebody has stored. Not releasing it costs only a merge later.

## Alternatives considered

- **Release it as it was.** The feature was finished, tested on four databases, and its author expected users. This is the strongest case against the decision. It did not win because quality was not the problem. The shape is the risky part, and no real user had confirmed it.
- **Release it without the MikroORM adapter,** which would throw for a path. Proposed as one way to bring the feature back later. Not decided.
- **Put the path into the field mapping of the server** in place of the condition. The other proposal for a later return. Not decided.

What a service does in the meantime:

- For a value that is filtered often, add a computed or generated column, and filter on it as on any field. This was run on PostgreSQL and SQL Server through all three adapters.
- If the table cannot change, use a view that names the value.
- For a single place, write the JSON test into the query, [next to the adapter](../adapters.md#what-goes-into-the-query-and-not-into-the-condition). Bind the path as a parameter, and check a key from a request against a list.

## Consequences

- The library is smaller. With the feature, the source had 2449 lines. A prototype without it, and without the dialect for each call, had 1874. The tests that served only JSON paths had 934 lines.
- An item with a key `path` is not refused. The key is unknown and is ignored, so the item filters on the whole column. No released version ever wrote such an item.
- **What would bring the feature back:** a named screen or saved filter, built from data, that must reach a JSON value where a column or a view does not fit.
- "Nobody needs it" is not proven. The package is public, and a field name that a grid receives at run time cannot be found by reading code.
