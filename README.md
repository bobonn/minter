# minter

Keep a folder of markdown files in order. Describe each kind of file once in `minter.yaml`: its
fields, which of them must be filled in, where a new file goes. `minter` then creates files that
follow the description and checks the ones already there.

```
$ minter new note --title "Buy milk" "Two litres, the usual one."
notes/2026-12-19T175745164.md

$ minter validate
note: 1 entry, all valid
```

## Install

```sh
npm install --global @bobonn/minter
```

Needs Node 22.18 or later.

## Quick start

Put a `minter.yaml` in an empty folder:

```yaml
format: md
schema:
  note:
    description: a short note
    x-location: "notes/${now:YYYY-MM-DD[T]HHmmssSSS}.md"
    type: object
    required: [title]
    properties:
      title:
        type: string
        description: what the note is about
      content:
        type: string
        description: the note itself
        x-content: true
```

Create a note:

```sh
minter new note --title "Buy milk" "Two litres, the usual one."
```

It writes `notes/2026-12-19T175745164.md`:

```markdown
---
title: Buy milk
---

Two litres, the usual one.
```

A note without a title is refused:

```
$ minter new note "Just the text"
minter new: "title": must not be empty
```

See what a note takes, and check every note in the folder:

```sh
minter help note
minter validate
```

## Commands

```sh
minter new note --title "Call Anna" "About Friday"              # create an entry
minter new note --title "Call Anna" --content "About Friday"    # the text by its field's option
echo "About Friday" | minter new note --title "Call Anna" -     # the text from stdin
minter new note --title "Call Anna" "About Friday" --dry-run    # print the entry, write nothing

minter validate                # check every entry
minter validate note           # check the notes only

minter schema validate         # check minter.yaml
minter schema note             # the note as written in minter.yaml

minter help                    # the commands and the kinds of entry
minter help note               # the fields of a note
minter help new                # the options of a command
minter help config             # how to write minter.yaml
minter --version
```

- `minter new` writes the fields you leave out empty, and never overwrites a file.
- A command that refuses something, or finds a problem, exits with 1.
- `--json` on any command prints one JSON document on stdout, errors included.

## minter.yaml

`minter.yaml` holds `format: md` and, under `schema`, one entity per kind of entry. An entity is a
JSON Schema written in YAML, with these keys:

- `description` — what the entity is; `minter help` shows it.
- `x-location` — where a new entry goes, relative to `minter.yaml`.
- `type: object` and `properties` — the fields, each with its own `description`. Each field is
  an option of `minter new` and a line of the front matter.
- `required` — the fields that must be filled in.
- `additionalProperties: false` — refuse a field that `properties` does not list.
- `x-content: true` — on the one field that holds the text below the front matter.

`minter schema validate` checks the file. With this line at the top, an editor that reads YAML
schemas completes the keys and underlines mistakes:

```yaml
# yaml-language-server: $schema=https://unpkg.com/@bobonn/minter/dist/schemas/config.schema.json
```

### Fields

| In `minter.yaml`                             | On the command line                 |
| -------------------------------------------- | ----------------------------------- |
| `type: string`                               | `--title "Buy milk"`                |
| `type: integer`, or `number`                 | `--priority 2`                      |
| `type: boolean`                              | `--urgent true`, or `false`         |
| `type: array` with `items: { type: string }` | `--tags home --tags weekend`        |
| `enum: [todo, doing, done]`                  | `--status doing`, one of the values |
| `format: date`                               | `--due 2026-12-24`                  |

`format` also takes `time`, `date-time`, `email`, `uri` and the other formats of JSON Schema. The
other rules of JSON Schema work as well: `minimum`, `maximum`, `minLength`, `maxLength`, `pattern`.
`minter help <entity>` lists every field with its rules.

### Required fields

A field listed in `required` must be filled in. Any other field may stay empty; its rules check it
only when it holds a value.

A field can also be required only for some values of another one:

```yaml
allOf:
  - if:
      required: [status]
      properties:
        status: { enum: [done] }
    then:
      required: [finished]
```

Here `--finished` must be filled in when `--status` is `done`.

### Defaults

`default` fills a field you leave out:

```yaml
status:
  type: string
  description: where the work stands
  enum: [todo, doing, done]
  default: todo
created:
  type: string
  description: the day it was written down
  default: "${now:YYYY-MM-DD}"
tags:
  type: array
  items: { type: string }
  description: labels
  default: [inbox]
content:
  type: string
  description: the details
  x-content: true
  default: |
    ## Steps

    ## Notes
```

A default on the `x-content` field is the outline of every new entry; text you pass replaces it.

### Locations

`x-location` may hold:

- `${now:<format>}` — the current time, in UTC. Tokens: `YYYY MM DD HH mm ss SSS`; text in
  `[brackets]` stays as it is. `${now}` alone gives `2026-12-19T17:57:45Z`.
- `${uuid}` — a random id.
- any other `${name}` — a required option of `minter new`: `x-location: "tasks/${project}/${id}.md"`
  is filled by `minter new task --project home --id fix-tap`. Its value is one name: no `/`, `\`
  or `:`, and not `.` or `..`.

`minter validate` checks the files whose paths fit a location. The other `.md` files in an entity's
folder, such as `quotes/my-quote.md` for `quotes/${uuid}.md`, it lists as not checked.

## A fuller example

Tasks in a folder per project, each with a status, a priority, labels and the day it was done:

```yaml
format: md
schema:
  task:
    description: one piece of work
    x-location: "tasks/${project}/${id}.md"
    type: object
    additionalProperties: false
    required: [title, status]
    properties:
      title:
        type: string
        description: what has to be done
      status:
        type: string
        description: where the work stands
        enum: [todo, doing, done]
        default: todo
      priority:
        type: integer
        description: 1 is the most urgent
        minimum: 1
        maximum: 5
        default: 3
      tags:
        type: array
        description: labels to find it by
        items: { type: string }
      created:
        type: string
        description: the day it was written down
        format: date
        default: "${now:YYYY-MM-DD}"
      finished:
        type: string
        description: the day it was done
        format: date
      content:
        type: string
        description: the details
        x-content: true
        default: |
          ## Steps

          ## Notes
    allOf:
      - if:
          required: [status]
          properties:
            status: { enum: [done] }
        then:
          required: [finished]
```

```sh
minter help task
minter new task --project home --id fix-tap --title "Fix the kitchen tap" --priority 1 --tags plumbing --tags weekend
minter new task --project home --id fence --title "Paint the fence" --status done --finished 2026-12-18
echo "Ask about Saturday." | minter new task --project home --id plumber --title "Call the plumber" -
minter validate
```

`tasks/home/fix-tap.md`:

```markdown
---
title: Fix the kitchen tap
status: todo
priority: 1
tags:
  - plumbing
  - weekend
created: 2026-12-19
finished:
---

## Steps

## Notes
```

## Where minter finds minter.yaml

1. `--config <path>`, given to any command.
2. Otherwise, when `MINTER_DIR` is set, `$MINTER_DIR/minter.yaml`.
3. Otherwise `./minter.yaml`, then `~/.minter/minter.yaml`.

`minter.yml` works wherever `minter.yaml` does.

## With agents

Install the skill that teaches an agent to use minter:

```
minter skill install                         # into the .agents, .claude and .gemini folders already here
minter skill install --agents claude,gemini  # into the ones you name: agents, claude, gemini
minter skill install --global                # under your home folder
minter skill install --dry-run               # say what it would do, write nothing
```

When none of those folders is there, name one with `--agents`. Run it again after upgrading minter.

## As a Claude Code plugin

The `minter` plugin brings minter to every Claude Code session, in the cloud too, and keeps a minter
folder valid while Claude works in it. Add this repository as a marketplace and install the plugin:

```
/plugin marketplace add bobonn/minter
/plugin install minter@minter
```

On claude.ai: **Customize → Plugins → Add → Add marketplace**, `bobonn/minter`, then turn `minter` on.
A plugin turned on for your account reaches Claude Code in the terminal and in cloud sessions.

The plugin's version is the version of minter it installs. It:

- installs `@bobonn/minter` at that version when a session starts in a minter folder, or on the
  first edit of one, and puts `minter` on the shell's `PATH`;
- tells Claude about each minter folder it works in — `MINTER_DIR`, the project, the working
  directory, and `/mnt/project-files` in a Claude project — with its entities and what
  `minter validate` reports there;
- refuses a `Write` that would create a file where an entity's `x-location` puts entries, and names
  the `minter new` that creates it instead;
- runs `minter validate` after every `Write`, `Edit` or shell command that touches a markdown file
  or `minter.yaml` in a minter folder, and hands Claude each problem to fix;
- carries the skill that `minter skill install` installs.

A folder is a minter folder when it, or a folder above it, holds a `minter.yaml` or `minter.yml`.
Everywhere else the hooks do nothing: a session that never meets a minter folder never runs npm.

## License

[MIT](LICENSE)
