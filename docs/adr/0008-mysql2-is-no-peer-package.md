# ADR 0008 — `mysql2` is no peer package

- **Status:** accepted
- **Date:** 2027-01-01
- **Applies from:** 3.1.0

## Context

Version 3.0.0 made the MySQL driver `mysql2` an optional peer package. No code of the library loads this driver. The entry was there only to demand a version: 3.26.7 or later, in which the known faults of the driver are fixed.

The package is published to GitHub Packages. That registry serves the metadata of a package without the field `peerDependenciesMeta`, which holds the word "optional". So npm and pnpm read every optional peer as a required one, and install it. `mysql2` arrived, with six packages of its own, in services that have no MySQL. [Library workarounds](../library-workarounds.md#an-optional-peer-package-arrives-as-a-required-one) has what was measured.

## Decision

**`mysql2` is gone from `peerDependencies`.**

**The demand stays in the documents.** A service with `mysql2` needs 3.26.7 or later. The README, [Upgrading to 3.0](../upgrading-to-3.0.md#raise-what-the-library-needs) and `AGENTS_INSTRUCTION.md` say so.

Knex, Kysely and MikroORM stay optional peer packages.

## Alternatives considered

- **Keep the peer, and describe the setting that stops the install,** such as `packageExtensions` of pnpm. Rejected: every service must act before the upgrade. And the setting does not clean a lockfile that already names the package.
- **Publish the package to npmjs too,** which keeps the field. Rejected: an `.npmrc` sends a whole scope to one registry. So a service can switch only when every package of the scope is there.
- **Do nothing.** Then `mysql2` goes on arriving in every service.

## Consequences

- **Nobody is warned of an old `mysql2` any more.** Before, a service that named an older one in its own `package.json` learned it at the install. Now it must look itself, with `npm ls mysql2` or `pnpm why mysql2`.
- **A service with MikroORM on MySQL runs on the older driver of MikroORM when it has no override,** and nothing stops it. From GitHub Packages the peer did not change that: npm put a newer `mysql2` beside the older one, and MikroORM went on with its own. Only the override helps: see [Upgrading to 3.0](../upgrading-to-3.0.md#raise-what-the-library-needs).
- This departs from the rule that a range in `peerDependencies` begins at the version without the known faults. For `mysql2` that version now stands only in the documents.
- The other three peer packages still arrive from GitHub Packages in a service that uses one of them. The entry in Library workarounds says what a service can do.
- Nothing breaks: the library asks for less than before.
