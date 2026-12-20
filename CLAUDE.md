# minter

A CLI that turns a JSON Schema into commands. It creates entries a config declares and checks the
ones already stored. It knows nothing about any particular project: everything specific lives in the
user's `minter.yaml`.

## Where code goes

Each layer may import from the layers below it, and never from the ones above.

| Layer           | Holds                                                        | May not                                  |
| --------------- | ------------------------------------------------------------ | ---------------------------------------- |
| `src/domain/`   | Schema reading, templates, documents, validation             | Touch the disk, the clock or the console |
| `src/app/`      | One file per use case, reaching the world through `ports.ts` | Import from `src/cli/`                   |
| `src/cli/`      | Argument parsing and wording; `run(argv, deps)`              | Print, or exit                           |
| `src/adapters/` | The real file system, clock and uuids                        | —                                        |
| `minter.ts`     | Wiring: build the deps, run, print, exit                     | Decide anything                          |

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
- **Justify a new dependency.** `yaml` parses the config, `ajv` validates against it and
  `ajv-formats` gives it formats such as `date`; anything else needs a reason you can defend.

## Where files go

| Path                         | What it is                                                     |
| ---------------------------- | -------------------------------------------------------------- |
| `minter.ts`                  | Entry point                                                    |
| `src/`                       | The layers above                                               |
| `schemas/config.schema.json` | Metaschema of `minter.yaml`; `minter schema validate` reads it |
| `skill/SKILL.md`             | The skill agents install; `minter skill install` copies it     |
| `skill/evals/`               | Tasks for an agent with the skill, and how each is graded      |
| `plugin/`                    | The Claude Code plugin: hooks that install and run minter      |
| `.claude-plugin/`            | The marketplace that lists the plugin                          |
| `test/unit/`                 | One file per module, file system in memory, fixed clock        |
| `test/e2e/`                  | The real binary in a temporary directory, and as installed     |
| `scripts/build.ts`           | Builds `dist/`, the JavaScript npm publishes                   |
| `scripts/checkVersion.ts`    | Checks an exact version handed to the Release workflow         |
| `scripts/syncPlugin.ts`      | Gives the plugin the package version and `skill/SKILL.md`      |
| `scripts/eval.ts`            | `npm run eval`: the evals of the skill, on this checkout       |
| `.github/workflows/`         | CI on master and pull requests; `release.yml` releases         |
| `.github/dependabot.yml`     | Raises the commits the workflows pin their actions to          |
| `RELEASING.md`               | How to pick a version and cut a release                        |

npm publishes `dist/` only: Node will not strip types under `node_modules`, so an installed copy
must be JavaScript. `dist/` mirrors the repository root, so a file that ships beside the code is
copied there by `scripts/build.ts` and resolved through `src/adapters/node.ts`;
`test/e2e/package.test.ts` installs the tarball and catches one left behind. A path relative to the
working directory breaks as soon as someone runs the command from elsewhere.

## The plugin

`plugin/` is a Claude Code plugin: hooks that install minter and run it while Claude edits a minter
folder.

- **Change the skill in `skill/SKILL.md` only**, then run `node scripts/syncPlugin.ts` to copy it
  into the plugin. Never edit `plugin/skills/` by hand, nor the plugin's version: a release sets it.
- **Keep the hooks silent outside a minter folder.** They run in every session of everyone who
  installs the plugin.
- **Write the hook scripts in plain JavaScript, with no dependencies.** They run before minter is
  installed.
- **Test a hook in `test/e2e/plugin.test.ts`**, with a fake npm: the tests never reach the network.

## Merging

A branch lands on `master` as one commit, and `master` only fast-forwards: squash the branch into a
single commit on top of the current `master`, then move `master` to it with `git merge --ff-only`.
If `master` has moved meanwhile, squash again on top of it.

## Releasing

Never bump `version`, create a `v*` tag or run `npm publish` yourself. A release is one run of the
Release workflow, started on `master` with the part of the version to raise or an exact version;
it bumps, tags, publishes and writes the GitHub release. `RELEASING.md` says which to pick and how
to start it, including through `gh api` alone.

## Before calling a change done

1. Write the test first: it fails before the change and passes after.
2. Run `npm run typecheck`.
3. Run `npm test`.
4. If the change alters what an agent reads or sees (`skill/SKILL.md`, help, errors, output), run
   `npm run eval -- --runs 1`, and every case should pass with the skill. It needs a logged-in
   `claude`, and on Linux `bubblewrap` and `socat` for the sandbox of the runs. One run of each case
   costs about $1.80; without `--runs 1`, three runs, about $5.50.

Node strips the types as it loads the file, so types never run and guard nothing. `npm test` is what
holds.
