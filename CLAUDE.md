# mint

A CLI that turns a JSON Schema into commands. It creates entries a config declares and checks the
ones already stored. It knows nothing about any particular project: everything specific lives in the
user's `mint.yaml`.

## Where code goes

Each layer may import from the layers below it, and never from the ones above.

| Layer           | Holds                                                        | May not                                  |
| --------------- | ------------------------------------------------------------ | ---------------------------------------- |
| `src/domain/`   | Schema reading, templates, documents, validation             | Touch the disk, the clock or the console |
| `src/app/`      | One file per use case, reaching the world through `ports.ts`  | Import from `src/cli/`                   |
| `src/cli/`      | Argument parsing and wording; `run(argv, deps)`               | Print, or exit                           |
| `src/adapters/` | The real file system, clock and uuids                         | —                                        |
| `mint.ts`       | Wiring: build the deps, run, print, exit                      | Decide anything                          |

A domain function returns the same answer for the same arguments, every time. That is what lets the
unit tests hand a use case a file system in memory and a clock that does not move.

## Rules

- **Put a new capability in `src/app/` as a use case.** Commands assemble and word things; they do
  not decide.
- **Reach the outside world through a port.** Add what you need to `Deps` in `src/app/ports.ts`,
  back it in `src/adapters/`, and hand the tests a fake.
- **Throw errors a reader can act on**, naming what went wrong and what the command accepts:
  `unknown agent "emacs" — have agents, claude, gemini`. `run` turns them into exit code 1.
- **Give every command `--json` and a non-zero code on failure.** People and agents call the same
  binary.
- **Write the interface in English**: help, errors, comments in the code.
- **Justify a new dependency.** `yaml` parses the config and `ajv` validates against it; anything
  else needs a reason you can defend.

## Where files go

| Path                         | What it is                                                 |
| ---------------------------- | ---------------------------------------------------------- |
| `mint.ts`                    | Entry point                                                |
| `src/`                       | The layers above                                           |
| `schemas/config.schema.json` | Metaschema of `mint.yaml`; `mint schema validate` reads it |
| `skill/SKILL.md`             | The skill agents install; `mint skill install` copies it   |
| `test/unit/`                 | One file per module, file system in memory, fixed clock    |
| `test/e2e/`                  | The real binary in a temporary directory                   |

List anything that ships under `files` in `package.json`, and resolve it through
`src/adapters/node.ts`. A path relative to the working directory breaks as soon as someone runs the
command from elsewhere.

## Before calling a change done

1. Write the test first: it fails before the change and passes after.
2. Run `npm run typecheck`.
3. Run `npm test`.

Node strips the types as it loads the file, so types never run and guard nothing. `npm test` is what
holds.
