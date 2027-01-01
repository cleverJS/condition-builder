---
paths:
  - "/package.json"
  - "pnpm-lock.yaml"
  - "pnpm-workspace.yaml"
  - ".swcrc"
  - "tsconfig*.json"
  - "eslint.config.mjs"
  - "src/index.ts"
  - "scripts/**/*"
  - ".github/**/*"
---

# The package: exports, peers, build, release

The steps of a release are in `docs/development.md`, "Release".

## What the package exports

- **`src/index.ts` is the public API, types included.** To remove or rename a name is a breaking change. `tsc`
  reports a lost type export only when a test imports that type, and `check:package` compares values only. So compare
  the names before and after when you touch the file.
- A new name that services should use also goes into the import block of `AGENTS_INSTRUCTION.md`.

## Peer packages

- **`knex`, `kysely` and `@mikro-orm/core` are optional peers, and a service needs only the one that it uses.**
  One value import of them at the top of a file makes that package mandatory for every service: the
  import of the library then fails where the package is missing. The way to load them is in `.claude/rules/adapters.md`.
- **Never make a package a peer that no code loads, such as the driver `mysql2`.** GitHub Packages serves no
  `peerDependenciesMeta`, so npm and pnpm install every peer in every service
  (`docs/adr/0008-mysql2-is-no-peer-package.md`). The version of `mysql2` that a service needs stands in the README,
  the upgrade page and `AGENTS_INSTRUCTION.md`, and no install reports an older one.
- **A range begins at the version in which the known faults are fixed.** When Knex, Kysely or MikroORM gets a new
  advisory, raise the range, and say so in the changelog and the upgrade page. To narrow a range is a breaking
  change. For `mysql2`, raise the version in those three documents and the dev dependency.
- **Look for faults in the advisories of each repository,** `github.com/<owner>/<repo>/security/advisories`. OSV and
  `npm audit` miss most of them: many have a GHSA number and no CVE.
- **The suite runs on the lowest versions of the ranges too,** in a copy, before a range changes. The dev
  dependencies are the newest ones, so a green run in the repository says nothing about the lowest.
- MikroORM brings a `mysql2` of its own, below that version. So a service with MikroORM on MySQL must override it,
  and the upgrade page says how. Try an install with npm and with pnpm when that version moves.
- The repository overrides `mysql2` for itself too, in `pnpm-workspace.yaml`. `$mysql2` there means the version of the
  dev dependency in `package.json`, so raise it only in `package.json`.
- `engines` asks for Node.js 22.17, because MikroORM 7 does. The Kysely adapter also loads an ES module with
  `require()`, which needs 22.12. A second CI job runs on exactly 22.17.0, so do not use an API that is newer.
- The library uses `Intl.NumberFormat`, in `utils/client-value.ts`. Every official build of Node.js has it.
- MikroORM 7 is a dev dependency of the workspace package `tests/mikro-orm-7`, never of the root: the root has
  version 6, and one package cannot hold both.
- `pnpm-lock.yaml` changes together with `package.json`. CI installs with `--frozen-lockfile`.

## The build

- SWC writes CommonJS into `dist/`, and `tsc` writes only the declarations, with the options of `tsconfig.build.json`.
  SWC checks no types.
- **`exportInteropAnnotation` in `.swcrc` makes named imports work in an ES module. Never add `jsc.minify`:** its
  `compress` step removes the hint that this option writes, and `import { ConditionBuilder }` then fails when a
  service starts (`docs/library-workarounds.md`, "Minifying removes the names of the exports").
- **Do not add a second build for ES modules.** `import` and `require()` must load the same copy. With two copies,
  an `instanceof ConditionInputError` fails for an error of the other copy, and a service answers 500 for bad input.

## `pnpm check:package`

- It reads `dist/`, so run `pnpm build` first.
- It packs the library, installs the pack into an empty folder, and loads it with `import` and with `require()`: once
  with all peers, once without each of them. The values must be the same in both ways and in the packed types. It also
  compiles an ES module app with `nodenext` against the packed types.
- The tests load `src/`, so nothing else notices a fault of the build, of `exports` or of `files`.

## What gets published

- `files` in `package.json` decides: `dist/`, `src/`, `docs/*.md`, `docs/adr/*.md`, `README.md`, `CHANGELOG.md` and
  `AGENTS_INSTRUCTION.md`. Services and their AI agents read the documents in `node_modules`. A new folder of
  documents would be missing there until it is listed.
- **Add no `.npmignore` and no `.eslintignore`.** npm does not read `.npmignore` beside a `files` list, and ESLint 9
  does not read `.eslintignore`: its ignores are in `eslint.config.mjs`. Both files would only look as if they worked.

## The workflows

- `.github/workflows/test.yml` runs for every pull request and every push to `main`, and `publish.yml` calls it
  before a publish. It has the three database servers as services, and it fails when a test was skipped. Its second
  job runs the SQLite tests, the build and `check:package` on the oldest Node.js.
- `publish.yml` starts from a published GitHub Release, or by hand. A version with a suffix gets the npm tag `next`,
  every other one `latest`. A push publishes nothing. Every start that publishes needs a tag that equals the version.
- **The job that publishes installs none of the dependencies and restores no cache.** It holds the right to publish,
  and their code must not run beside that right. It sets up pnpm and takes the finished `dist/` from the job `test`.
