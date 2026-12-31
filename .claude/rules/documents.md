---
paths:
  - "README.md"
  - "CHANGELOG.md"
  - "AGENTS_INSTRUCTION.md"
  - "CLAUDE.md"
  - "docs/**/*"
  - ".claude/rules/**/*"
---

# Documents, changelog, decision records and these rules

**Everything here is public:** the repository, the package, and also `CLAUDE.md` and these rule files. Write no name
of a service, a company, a colleague or a ticket, no path of one machine, and no weakness of a service.

## Who reads what

| File | Reader | In the package |
| --- | --- | --- |
| `README.md` | somebody who does not know the library: the problem, one example, install, links | yes |
| `docs/*.md` | a developer of a service, and the AI agent in that service | yes |
| `AGENTS_INSTRUCTION.md` | an AI agent in a service: the same facts, dense | yes |
| `CHANGELOG.md`, `docs/upgrading-to-*.md` | whoever raises the version in a service | yes |
| `docs/development.md`, `docs/library-workarounds.md`, `docs/adr/` | whoever changes the library | yes |
| `CLAUDE.md`, `.claude/rules/` | Claude Code in this repository | no |

Which document a change of the code touches: `docs/development.md`, "Which document to change".

## Writing for `docs/`

- **One page has one subject, and a fact has one home.** Other pages say it in half a sentence and link. The homes:
  operators in `building-conditions.md`, the meaning and the check in `condition-format.md`, `fields` and the errors
  for a client in `client-filters.md`, the dialect and text search in `adapters.md`.
- Plain English, one idea in a sentence. Explain a term where the reader meets it first. Many readers read English as
  a second language.
- **A page says what holds now.** "Before 3.0" belongs in `CHANGELOG.md`, in the upgrade page and in a decision record.
- **The README stays short,** about 120 lines. A new subject gets a page and a row in its table.
- **Every TypeScript example compiles and does what the text says.** Run it before the commit, also the lines with
  `@ts-expect-error`. An example that nobody ran can stop compiling without a sign.
- **The package takes `docs/*.md` and `docs/adr/*.md` and nothing else from `docs/`.** So no picture and no other
  folder, and a link from a packed page leads only to a packed file. `CLAUDE.md`, a rule file, a test or a script is
  named in code font, without a link.
- Links between documents are relative, also to headings. After you rename a heading, search for its anchor:
  `git grep -n '#old-anchor'`.
- **Never move or rename `AGENTS_INSTRUCTION.md`.** Services read it at that path in `node_modules`. When a page of
  `docs/` changes a fact, change it there too.

## `CHANGELOG.md`

- Add the entry in the same change as the code. Leave out what no service notices, such as refactoring and tests.
- An entry says how it was, how it is now, and what to do. "Before" is the last **released** version: when a change
  alters something unreleased, correct its entry and do not add a second one.
- Mark what can stop working code with **Breaking**. What closes a hole goes under "Security", and says plainly
  which versions are affected.

## Decision records

- The conventions and the index are in `docs/adr/README.md`.
- **Write only reasons and alternatives that somebody gave.** If nobody wrote the reason down, ask the user.
- An accepted record is not rewritten. Add a new one, and set the old one to `superseded by ADR NNNN`.
- A workaround for a fault of another package is no decision: it gets an entry in `docs/library-workarounds.md`.

## `CLAUDE.md` and the rule files

- **Budgets:** `CLAUDE.md` about 100 lines, a rule file at most 100. Cut or move something before you add.
- The test for a sentence: which mistake happens without it? If none, leave it out. Leave out also what a test
  already reports with a clear message.
- In `CLAUDE.md`: what every task needs, and what must be known before a file is written. A rule file loads only when
  a matching file is read, written or edited, which is too late for the first version of a new file.
- **Check that every pattern in `paths:` still matches a file.** A pattern without a match never loads, and nothing
  says so. A pattern without a slash, such as `README.md`, matches in every folder. `/package.json` matches only at
  the root. A new rule file also needs a row in "Read before you touch" of `CLAUDE.md`.
- Every statement is true in the code now, and says what breaks without the rule. No history, no counts, no line
  numbers.
- What a page of `docs/` says for people is linked from here, not repeated.
