# mint

Describe an entity once, in a JSON Schema, and get a CLI that mints entries from it and checks the ones already
there. Options, help text and validation all come from the schema — there is nothing to wire up per entity.

Made for people and agents alike: readable help, `--json` on every command, non-zero exit on bad input.

## Install

```
npm install && npm link
```

## For agents

```
mint skill install                      # into the agent directories already here
mint skill install --agents claude      # into the ones you name: agents, claude, gemini
mint skill install --global             # under the home directory instead
mint skill install --dry-run            # say what would happen
```

The skill ships with the package as `skill/SKILL.md` and tells an agent how to read a schema and
work the commands. Installing again writes the newer copy, so the same command is the update; it
reports `installed`, `updated` or `unchanged` per place.

## Where the config comes from

Four places, first one that exists wins:

1. `--config <path>` — works with any command.
2. `$MINT_DIR/mint.yaml` — the project directory.
3. `./mint.yaml` — the working directory.
4. `~/.mint/mint.yaml` — the user-wide one.

Nothing else is searched. Each place accepts `mint.yml` too.

Locations are read from the directory the config sits in, and they may leave it: `../vault/log/...`
goes up, `/srv/notes/...` goes wherever it says. A config in `~/.mint` can therefore lay files out
across the whole machine.

## Use

```
mint new note "the body of the entry"
mint new note --content "the body" --kind draft --tags a --tags b
cat body.md | mint new note --kind draft

mint new note ... --dry-run     # print the entry instead of writing it
mint new note ... --json        # {"entity": "note", "path": "...", "fields": {...}}

mint validate                   # check stored entries against the schema
mint validate note --json       # one entity, machine readable

mint schema note                # the schema itself
mint schema note --json         # its fields, parsed
mint schema validate           # check the config

mint help                      # the commands
mint help log                  # what every field of an entry means
```

The body of an entry comes from `--content`, the positional argument or stdin, in that order. Fields left
unset stay empty. Both validators exit 1 when they find something.

## Config

One file at the project root holds everything: the storage format and a JSON Schema per entity.

```yaml
# yaml-language-server: $schema=path/to/mint/schemas/config.schema.json

format: md

schema:
  note:
    x-location: "notes/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"
    description: what a note is and what belongs in it

    type: object
    additionalProperties: false
    required: [kind, url, content]

    properties:
      kind:
        type: string
        description: which kind of note this is
        enum: [draft, final, scratch]
        default: scratch

      url:
        type: string
        description: where the note came from

      captured:
        type: string
        description: when the note was filed
        default: "${now:YYYY-MM-DD}"
        minLength: 1

      content:
        type: string
        description: the note itself
        minLength: 1
        x-content: true

    allOf:
      - if:
          required: [kind]
          properties:
            kind: { enum: [draft, final] }
        then:
          properties:
            url: { type: string, minLength: 1 }
```

Plain JSON Schema, written in YAML, plus two annotations of our own:

- `x-location` — the path of an entry, relative to the project root, and the only thing that names it.
  Required.
- `x-content` — this field is the body of the document rather than frontmatter. At most one per entity, written
  exactly as given: formatting it is the caller's business.

`description` is required twice over: on the entity, saying what it is for and what belongs in it, and on every
field. Both are what `mint help <entity>` prints, so an entity explains itself and needs no README beside it.

`x-location` is where naming happens. `${now:<format>}` and `${uuid}` fill themselves, so nothing is asked;
any other `${name}` stands for one path segment and becomes a required option of `mint new`:

```yaml
x-location: "notes/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"  # mint new note "..."
x-location: "cards/${name}.md"                        # mint new card --name second
x-location: "groups/${group}/items/${item}/README.md"
                                                      # mint new item --group first --item second
```

An existing file is never overwritten; a generated name that collides is simply drawn again.

A field of `type: array` takes its flag more than once — `--tags a --tags b` — and is written as a YAML
list.

Two conventions worth knowing:

- **`required` means the key is present, `minLength: 1` means it is filled in.** Listing every field under
  `required` keeps empty keys in the file, so a gap is visible rather than missing. An `enum` without an empty
  string has the same effect as `minLength`.
- **Conditions are ordinary `if`/`then`.** The example above makes `url` mandatory for `draft` and `final`,
  and the help prints it as `required for draft, final`.

`default` may hold a `${now}` template, always UTC, with an optional format: `${now:YYYY-MM-DD}`,
`${now:HH:mm:ss}`. Tokens are `YYYY MM DD HH mm ss SSS`; text in `[brackets]` stays literal.

A default spanning several lines is written in place, as a YAML block — that is how an entity gives new entries
a skeleton:

```yaml
content:
  type: string
  description: the card itself
  x-content: true
  default: |
    # Title

    ## Sections
```

The editor reads it too — the `yaml-language-server` line at the top points at the metaschema, so keys
are completed and mistakes underlined while typing.

## Storage

`format` decides how an entry is written. `md` makes a markdown file: schema fields become the frontmatter, the
`x-content` field becomes the body. Other formats are a matter of adding one module.

## Inside

Four layers, each one only knowing the one below it:

- `src/domain/` — schema, templates, documents, validation. Pure functions: no disk, no clock, no printing.
- `src/app/` — what the CLI does: load the config, create an entry, validate entries, validate the config.
  Everything from the outside world arrives through the ports in `src/app/ports.ts`.
- `src/cli/` — argument parsing and wording. `run(argv, deps)` returns `{ out, err, code }` and prints nothing.
- `src/adapters/` — the real file system, clock and uuids; `mint.ts` wires them together and exits.

That shape is what makes the tests cheap: unit tests hand the use cases an in-memory file system and a fixed
clock, so every path, timestamp and uuid is predictable, while the end-to-end tests run the real binary in a
temporary directory and read back the files it wrote.
