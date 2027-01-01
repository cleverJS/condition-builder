# Decision records

Each file here (an ADR, architecture decision record) explains one decision about the library: what the problem was, what was chosen, what else was considered, and what the choice costs. Read one when you are about to change that part, or when you want to know why it works the way it does. To learn how to use the library, read the [pages in `docs/`](../../README.md#documentation) instead.

## Index

| ADR | Decision |
| --- | --- |
| [0001](0001-the-database-is-named-in-the-constructor.md) | The adapters for Knex, Kysely and MikroORM take the kind of database as a required option of their constructor |
| [0002](0002-no-path-into-a-json-column.md) | A condition cannot filter on a value inside a JSON column |
| [0003](0003-every-serializer-checks-the-condition.md) | Every serializer checks a condition with the rules of `ConditionBuilder.from()`, and these rules stay strict |
| [0004](0004-deserialize-demands-the-list-of-fields.md) | `deserialize()` demands the list of fields that a client may use, and `'*'` is the word for "any field" |
| [0005](0005-null-in-code-is-an-error.md) | `null` in a call of the builder is an error, and a condition that is data keeps `null` as `IS NULL` |
| [0006](0006-the-server-chooses-the-type-of-a-clients-value.md) | The server chooses the type of a client's value: text without a word from the service, and the type that `types` names |
| [0007](0007-one-limit-for-the-size-of-a-filter.md) | One limit bounds the size of a client's filter on every database, and on SQL Server each of its values costs one parameter |
| [0008](0008-mysql2-is-no-peer-package.md) | `mysql2` is no peer package: the version that a service needs stands in the documents |
| [0009](0009-a-mark-on-the-list-for-names-in-any-letter-case.md) | `anyCase()` marks a list of fields whose names a client may write in any letter case, and there is no option for it |
| [0010](0010-a-function-brings-a-clients-value-into-its-stored-form.md) | The option `normalize` names a function that brings a client's text into the form in which its column stores it, for exact comparisons only |

## Conventions

- **Write a record for a decision that had real alternatives.** A choice with only one sensible way needs none.
- **One decision per file,** named `NNNN-<short-slug>.md`. Take the next free number, and add the record to the index in the same change.
- **The parts are** Context, Decision, Alternatives considered, Consequences. Above them stand the status, the date and the version from which the decision applies.
- **Write only reasons and alternatives that somebody gave.** Where a reason was never written down, ask. A guessed reason is worse than none, because the next reader relies on it.
- **An accepted record is not rewritten.** To change a decision, add a new record. Set the status of the old one to `superseded by ADR NNNN`, with a link. Typos and broken links may be corrected in place.
- **A workaround for a fault of another package is no decision.** It belongs in [Library workarounds](../library-workarounds.md).
