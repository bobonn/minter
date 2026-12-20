---
name: minter
description: Create and validate structured markdown entries from a JSON Schema using the `minter` CLI. Use when a repository has a minter.yaml or minter is named: to add an entry of a declared entity (a note, a card, a record), to tell what fields an entity has, to check that stored files still match their schema, to set up or change minter.yaml, or to install this skill for an agent. Covers minter new, minter validate, minter schema, minter help and minter skill.
---

# minter

`minter` creates markdown entries from the entities declared in `minter.yaml`, and checks the
entries already stored. Each repository declares its own entities, fields and locations.

- An **entity** is one kind of entry: a note, a task, a record.
- A **field** is one value of an entry. Fields are the front matter; one field may be the body.
- The **location** is the path of an entry. A location may need options of its own.

## Rules

- Pass `--json` to every command, and read the exit code first: 0 is success, 1 is failure.
- With `--json` the answer is one JSON document on stdout, errors included: `{"error": "..."}`, with
  `"problems"` when an entry breaks rules. Without it, errors go to stderr as
  `minter <command>: ...`.
- Take entity names, field names and values from `minter help`. Never guess them.
- An empty value is no value: `--title ""` is the same as leaving `--title` out.
- Change `minter.yaml` only when the user asks for it.

## Workflow

1. `minter help --json` — the entities.
2. `minter help <entity> --json` — the options and fields of one entity.
3. `minter new <entity> ... --json` — create the entry.
4. `minter validate --json` — check the entries after editing them by hand.

`minter help <command>` gives the options of a command; `minter help config`, the keys of
`minter.yaml`; `minter schema <entity>`, the entity as written there.

## Read an entity

```
minter help <entity> --json
```

```json
{
  "entity": "task",
  "description": "one piece of work",
  "location": "tasks/${project}/${id}.md",
  "options": [{ "name": "project", "description": "part of the location", "required": true }],
  "fields": [
    { "name": "title", "description": "what has to be done", "required": true },
    { "name": "priority", "description": "1 is the most urgent", "type": "integer", "default": 3, "minimum": 1, "maximum": 5 }
  ]
}
```

`options` and `fields` are both passed as `--<name> <value>`. An option's value is one name: no `/`,
`\` or `:`, and not `.` or `..`. A field may carry:

| Key | Means |
| --- | --- |
| `required: true` | Must be filled in. |
| `requiredIf: {"status": ["done"]}` | Must be filled in when `status` is `done`. |
| `default` | What the field gets when left out. A field with a default may always be left out. |
| `type` | `integer`, `number`, `boolean`, or `array`. No `type` is text. |
| `values` | The only values allowed. |
| `format` | How the value is written: `date` is `YYYY-MM-DD`; `minter help <entity>` spells out each one. |
| `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `minLength`, `maxLength`, `pattern` | Bounds of the value, as in JSON Schema; of each item in an `array`. |
| `minItems`, `maxItems` | How many items an `array` holds. |
| `isContent: true` | The body. |

Rules other than `required` and `requiredIf` check a value only when there is one.

## Create an entry

```
minter new <entity> [<body> | -] --<field> <value> ... --json
```

- Give the body once: as the argument, as its field's flag, or as `-` to read it from stdin. Pipe a
  long or multi-line body: `printf '%s' "$BODY" | minter new <entity> - ...`.
- Give a list one flag per item: `--tags a --tags b`. `--tags a,b` is one item, `a,b`.
- A field left out is written empty, or gets its default. A body you pass replaces the default.
- `--dry-run` checks the entry and answers as the real call would, writing nothing.
- `minter new` never overwrites. To replace an entry, delete its file, then create it again.

Success:

```json
{ "entity": "task", "path": "/abs/tasks/home/fix-tap.md", "dryRun": false, "fields": { "title": "Fix the kitchen tap" } }
```

Failure, with every problem of the entry:

```json
{ "error": "the entry does not match the schema of task", "problems": ["\"finished\": must not be empty"] }
```

Fix every item in `problems`, then call `minter new` again.

## Check stored entries

```
minter validate --json            # every entity
minter validate <entity> --json   # one entity
```

```json
{ "checked": 12, "problems": [{ "entity": "task", "path": "/abs/tasks/home/fix-tap.md", "problem": "no key \"title\"" }], "strays": ["/abs/tasks/home/notes.md"] }
```

- `problems` — fix the file at `path`, then run again until `problems` is empty. The command
  fails while there are any.
- `strays` — `.md` files in an entity's folder whose paths fit no location. They are not checked
  and do not make the command fail. One that is an entry with a wrong name goes to the path its
  location gives.

## Change an entity

Entities live in `minter.yaml` under `schema`, each a JSON Schema written in YAML:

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

| Key | Means |
| --- | --- |
| `description` | Required on the entity and on every field. |
| `x-location` | The path of an entry, relative to `minter.yaml`. `${uuid}` and `${now:<format>}`, the time in UTC, fill themselves (tokens `YYYY MM DD HH mm ss SSS`, `[text]` kept as is). Every other `${name}` is a required option. |
| `required` | The fields that must be filled in. Every other field may stay empty. |
| `additionalProperties: false` | Refuses a field that `properties` does not list. |
| `x-content: true` | The body field. Its `default` is the outline of a new entry. |
| `type` | `string`, `integer`, `number`, `boolean`, or `array` with `items`. |
| `enum`, `format`, `minimum`, `maxLength`, `pattern`, ... | Rules of JSON Schema; they check a value only when there is one. `format` takes `date`, `time`, `date-time`, `email`, `uri` and the other formats of JSON Schema. |
| `default` | What a field left out gets; `"${now:YYYY-MM-DD}"` is today. A list takes a list: `[inbox]`. |
| `allOf` with `if`/`then` | A condition: the values in `enum` or `const`, the fields it requires in `then.required`. |

After every change run `minter schema validate --json`, and fix each problem at `at`:

```json
{ "file": "/abs/minter.yaml", "format": "md", "entities": ["task"], "problems": [{ "at": "schema.task.properties.title.type", "problem": "\"strin\" is not a type — did you mean string?" }] }
```

## Errors

| Message                                    | What to do                                                  |
| ------------------------------------------ | ----------------------------------------------------------- |
| `no schema for "x" — have ...`             | Use one of the listed entities.                             |
| `unknown option "--<name>" — have ...`     | Use one of the listed options.                              |
| `--<name> needs a value`                   | Give a value after the option.                              |
| `missing --<name>, the location needs it`  | Pass that option.                                           |
| `"<name>" is used in the file path ...`    | Pass one name: no `/`, `\` or `:`, not `.` or `..`.         |
| `x-location "..." ... does not end in .md` | Make `x-location` end in `.md`.                             |
| `x-location "..." ... leads out of ...`    | Keep `x-location` in the folder of `minter.yaml`.           |
| `<path> ... through the link ...`          | Tell the user which link leads out of the project.          |
| `the body is given twice ...`              | Give the body as the argument or as its flag, not both.     |
| `unexpected argument "..." — ...`          | The entity has no body: pass only `--<field> <value>`.      |
| `... already exists`                       | Pick another name, or delete the file first.                |
| `no key "<field>"`                         | Add the field to the file's front matter, and fill it.      |
| `"<field>": must not be empty`             | Fill the field.                                             |
| `"<field>": not one of ...`                | Use one of the listed values.                               |
| `"<field>": must be an integer, not ...`   | Give a value of that type; in a file, write it unquoted.    |
| `"<field>": read as the number ...`        | In the file, put the value in quotes.                       |
| `"<field>": "x" is not a date — ...`       | Write the value as the message says.                        |
| `unknown field "<name>"`                   | Remove the field, or declare it in `minter.yaml`.           |
| `"<field>" is the body of the entry ...`   | Move that text below the closing `---`.                     |
| `no front matter — ...`                    | Start the file with `---`, the fields, then `---`.          |
| `front matter is not closed — ...`         | Add a line `---` after the last field.                      |
| `front matter does not parse at line ...`  | Fix the YAML at that line.                                  |
| `front matter is a list, not keys ...`     | Write `key: value` lines between the two `---`.             |
| `<path> is a link to <target> — ...`       | Remove the link.                                            |
| `no config found. Looked in: ...`          | Run from the folder with `minter.yaml`, or pass `--config`. |
| `no config found in $MINTER_DIR (...)`     | Put `minter.yaml` there, or unset `MINTER_DIR`.             |
| `--config <path>: no such file (...)`      | Fix the path, relative to the working directory.            |
| `<path> does not parse: ...`               | Fix the YAML of `minter.yaml` at that line.                 |

## Where minter finds minter.yaml

1. `--config <path>`, given to any command.
2. Otherwise, when `MINTER_DIR` is set, `$MINTER_DIR/minter.yaml`, and nowhere else.
3. Otherwise `./minter.yaml`, then `~/.minter/minter.yaml`.

`minter.yml` works wherever `minter.yaml` does.

## Install the skill

```
minter skill install                          # into the .agents, .claude and .gemini folders here
minter skill install --agents claude,gemini   # into the ones named: agents, claude, gemini
minter skill install --agents claude --global # under the home folder
minter skill install --dry-run                # say what it would do, write nothing
```

Without `--agents` it fails when none of those folders is there.

## Version

If minter refuses a command or option described here, run `minter --version`. After upgrading
minter, run `minter skill install` again.
