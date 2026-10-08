---
name: mint
description: Create and validate structured markdown entries from a JSON Schema using the `mint` CLI. Use when a repository has a mint.yaml, when asked to add an entry of a declared entity (a note, a card, a record), when asked what fields an entity has, or when checking that stored files still match their schema. Covers mint new, mint validate, mint schema and mint help.
---

# mint

## What it does

A repository with a `mint.yaml` declares what its files look like. `mint` reads that declaration,
writes new files that match it, and checks the ones already there.

The declaration decides field names, which fields the file must carry, what values they take and
where the file goes. The same command therefore behaves differently in another repository.

## Words this skill uses

- An **entity** is one kind of file the config declares: a note, a card, a record. `mint help` lists
  the entities of the config it found.
- A **field** is one piece of an entry. Most fields become frontmatter, and one of them holds the
  body.
- A **location** is the path `mint` writes an entry to. It can contain placeholders, and a
  placeholder that `mint` cannot fill itself becomes a required option.

## Read the schema first

Never guess a field name. Ask:

```
mint help <entity>            # what the entity is for, then every field with its rules
mint schema <entity>          # the schema itself
mint schema <entity> --json   # the same, parsed
```

`mint help <entity>` marks each field with what governs it: `required`, `required for <values>`,
`repeatable`, `default argument`, the values an enum allows, the default.

## Create an entry

```
mint new <entity> "<body>" --<field> <value> ...
```

Pass the body as the positional argument, as the flag of the body field, or on stdin. Pick one.

A field marked `repeatable` takes its flag again for each value: `--tags a --tags b`. An option
described as `part of the location (required)` fills the path instead of the file. Fields you leave
out stay empty, and fields with a default fill themselves.

Print the entry before writing it:

```
mint new <entity> "..." --dry-run    # print it instead of writing it
mint new <entity> "..." --json       # {"entity", "path", "dryRun", "fields"}
```

`mint new` refuses to overwrite an existing file. Delete the file first when you mean to replace it.

## Check what is stored

```
mint validate                 # every entity
mint validate <entity>        # one of them
mint validate --json          # {"checked", "problems":[{entity, path, problem}]}
mint schema validate          # the config itself
```

Both commands exit 1 when they find something, so a hook or a script can gate on them.

## Where the config comes from

`mint` reads the first of these that exists, and searches nowhere else:

1. `--config <path>`, which works with any command
2. `$MINT_DIR/mint.yaml`
3. `./mint.yaml`
4. `~/.mint/mint.yaml`

`mint` reads the paths inside the config from the directory that config sits in.

## What an entity looks like

An entity is JSON Schema written in YAML, plus keywords of mint's own:

- **`x-location`** is the path `mint` writes the entry to. `${now:<format>}` and `${uuid}` fill
  themselves, and every other `${name}` becomes a required option of `mint new`.
- **`x-content`** marks the field that holds the body of the document. Every other field becomes
  frontmatter.

```yaml
format: md

schema:
  note:
    x-location: "notes/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"
    description: what a note is and what belongs in it
    type: object
    additionalProperties: false
    required: [title, content]
    properties:
      title:
        type: string
        description: one line naming the note
        minLength: 1
      content:
        type: string
        description: the note itself
        x-content: true
```

`required` means the key is present in the file, and `minLength: 1` means it holds something.
Conditions are ordinary `if`/`then`, which `mint help` prints as `required for <values>`.

## When a command fails

| Message                                   | What to do                                               |
| ----------------------------------------- | -------------------------------------------------------- |
| `no schema for "x" — have ...`            | Use one of the entity names the message lists.           |
| `missing --<name>, the location needs it` | Pass that option: the location has a placeholder for it. |
| `"<field>": must not be empty`            | Read `mint help <entity>` and fill the field.            |
| `"<field>": not one of ...`               | Use one of the values the message lists.                 |
| `unknown field "<name>"`                  | Remove the field, or declare it in the schema.           |
| `no config found — looked in ...`         | Run from the right directory, or pass `--config`.        |

Change the config rather than working around it. Every message above comes from the schema, and
editing `mint.yaml` is how the rules change.
