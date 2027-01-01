# ADR 0009 — A mark on the list lets a client write field names in any letter case

- **Status:** accepted
- **Date:** 2027-01-01
- **Applies from:** 3.1.0

## Context

The names in `fields` are compared exactly: `fields: ['firstName']` refuses `FirstName`. [ADR 0004](0004-deserialize-demands-the-list-of-fields.md) left the letter case out on purpose, and said that it can be added later. A service with such clients had to keep a check of its own, and two services wrote one.

A request carries field names in two places: in the filter and in the sort. `deserialize()` reads the first, and `resolveField()` the second. Both take the list of fields.

## Decision

**A function marks the list: `anyCase(fields)`.** It takes every form that `fields` takes, and returns a value of a type of its own, `AnyCaseFields`. That type is one more member of `AllowedFields`. So `deserialize()`, `resolveField()` and `resolveValue()` take a marked list without a change of their signatures. A list that is not marked is compared exactly, as before.

- **The condition gets the target as the list writes it.** For a plain name that is the spelling of the list, never the one of the client: with `anyCase(['firstName'])`, `FIRSTNAME` gives `firstName`. With `'*'` in the list, a name that the list does not hold in any letter case passes as the client sent it.
- **The list is read and checked when the function is called,** with the rules of a plain list. A later change of the list that was passed in has no effect.
- **Two names that differ only in letter case pass with one target.** With two targets they are a mistake in the code.
- **A key of `types` stays the exact name of the target.**
- **An error names the field as the client sent it.**

## Alternatives considered

- **An option `ignoreCase` of `deserialize()`, and a third parameter of `resolveField()`.** Rejected for four reasons:
  - The filter and the sort use one list, so with a mark they cannot disagree. An option can be forgotten in one of the two calls. The service then accepts a name in the filter and refuses it in the sort.
  - A shared package that hands `fields` on to the library needs no release for a mark. For an option it must learn to hand the option on too.
  - A marked list is checked when it is made. For a constant of a module that is the start of the service. The options of `deserialize()` come with each call, so a mistake in them shows only on the first call.
  - An item of a Kendo filter has a key `ignoreCase` of its own, which is about the value. So this name is taken.

Not wanted, and not built: an option of the constructor, a marked list inside a list, and the spreading of a marked list. A longer list is marked as a whole: `anyCase([...NAMES, 'lastLogin'])`.

## Consequences

- The package has one more export, and `AllowedFields` is wider. Code that takes an `AllowedFields` apart must know the new form.
- A marked list is an object of a class. Two copies of the package in one process do not share that class. A list that another copy marked is refused as a wrong `fields`, with a plain `Error`. It is not read as an empty list.
- With `'*'`, a name outside the list keeps the letter case of the client. A type in `types` then fits one spelling only, so a field that needs a type belongs into the list.
