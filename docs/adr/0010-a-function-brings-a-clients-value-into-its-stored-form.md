# ADR 0010 — A function of the service brings a client's value into the form in which it is stored

- **Status:** accepted
- **Date:** 2027-01-01
- **Applies from:** 3.1.0

## Context

[ADR 0006](0006-the-server-chooses-the-type-of-a-clients-value.md) lets the server choose the type of a client's value, with a word for each field. It turned down a schema for each field, and gave this reason: "Nobody has asked for a rule that the words do not cover."

Now a service has asked, for e-mail addresses. No option changed a value of a filter: `eq` with `A@B.c` stayed `A@B.c`.

## Decision

**`deserialize()` takes the option `normalize`: a map of functions.** The key is the name that the condition gets, as in `types`. The function takes a text and returns a text.

- **The function runs for `eq`, `neq` and each value of `in`,** after the value was read by its type. It does not run for `null`, and not for any other operator. A part of a value, as `contains` takes it, has no stored form: trimming `ann ` would change what is found.
- **Only a field of text takes a function:** a field without a type, or with the type `'text'`.
- **A wrong option is a plain `Error`, before the filter is read:** a map of the wrong kind, an entry that is no function, a name that `fields` cannot give, and an entry for a field with another type. The rule for a name is the one of `types`.
- **A result that is no text is a plain `Error`,** and never a `ConditionInputError`: the service wrote the function. An error that the function throws goes through as it is.
- **The function is called once for each value,** and only for a filter that passed the check of the first of the two readings.
- **The option belongs to one call,** as `fields` and `types` do. The constructor does not take it.
- **`resolveValue()` does not apply the function,** because it does not know the operator. It still refuses a wrong `normalize`.

## Alternatives considered

- **The service walks the filter itself before the call,** and changes the values there. Rejected: it must then know groups, operators and lists. And it reads hostile input before the limits of the adapter do.
- **A function inside `types`,** in place of the word. Rejected: a word says what the column holds, and a function changes the value. A field needs both.
- **A schema of a validation library for each field.** ADR 0006 has the reasons against it.

## Consequences

- The function covers exact comparisons only, and text only. A search with `contains` gets the value as the client sent it.
- A deserializer that a service wrote itself must run the function itself. [What a deserializer must keep](../custom-adapters.md#what-a-deserializer-must-keep) shows how.
- The package has one more option and one more exported type, `FieldNormalizers`.
