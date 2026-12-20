import { formatNote } from '../domain/formats.ts'
import type { Field, Typed } from '../domain/types.ts'

const KIND: Record<Typed, string> = { integer: 'integer', number: 'number', boolean: 'true | false' }

export type Extra = [flags: string, description: string]

/** Field lines plus any extra flags of the command itself, all aligned to one column. */
/** Two bounds as one phrase: both, either, or nothing when there are none. */
function between (low: number | undefined, high: number | undefined, unit = ''): string | null {
  if (low !== undefined && high !== undefined) return `${low} to ${high}${unit}`
  if (low !== undefined) return `at least ${low}${unit}`
  return high === undefined ? null : `at most ${high}${unit}`
}

/** The bounds of a field in words: of its number, the length of its text, its pattern, how many items. */
function bounds (field: Field): Array<string | null> {
  const strict = [
    field.exclusiveMinimum === undefined ? null : `above ${field.exclusiveMinimum}`,
    field.exclusiveMaximum === undefined ? null : `below ${field.exclusiveMaximum}`
  ]
  const number = strict.some(Boolean)
    ? [field.minimum === undefined ? null : `at least ${field.minimum}`, strict[0],
        field.maximum === undefined ? null : `at most ${field.maximum}`, strict[1]].filter(Boolean).join(', ')
    : between(field.minimum, field.maximum)
  return [
    number || null,
    between(field.minLength, field.maxLength, ' characters'),
    field.pattern === undefined ? null : `matches ${field.pattern}`,
    between(field.minItems, field.maxItems, ' items')
  ]
}

/** The fields as help lists them, then the extra options; a field in `located` is part of the location. */
export function fieldHelp (fields: Field[], extra: Extra[] = [], located: string[] = []): string {
  const flags = (field: Field): string => `  --${field.name}`
  const width = Math.max(...fields.map((field) => flags(field).length), ...extra.map(([f]) => f.length + 2)) + 2
  const lines = fields.map((field) => {
    // A default fills the field when its option is left out, so the option is not asked for.
    const asked = field.default === undefined
    const notes = [
      field.isContent ? 'default argument' : null,
      // The location takes its value whether or not it has a default.
      (asked && field.required) || located.includes(field.name) ? 'required' : null,
      located.includes(field.name) ? 'part of the location' : null,
      asked && field.requiredIf ? `required for ${Object.values(field.requiredIf).flat().join(', ')}` : null,
      field.type === 'array' ? 'repeatable' : null,
      field.type === 'array' ? (field.items && KIND[field.items]) : (field.type && KIND[field.type]),
      field.format ? formatNote(field.format) : null,
      ...bounds(field),
      field.values ? field.values.join(' | ') : null,
      field.default === undefined
        ? null
        : Array.isArray(field.default)
          ? `default [${field.default.join(', ')}]`
          : typeof field.default === 'string' && field.default.includes('\n') ? 'has a default' : `default ${String(field.default)}`
    ].filter(Boolean)
    return flags(field).padEnd(width) + field.description + (notes.length ? ` (${notes.join('; ')})` : '')
  })
  return [...lines, ...extra.map(([flag, description]) => `  ${flag}`.padEnd(width) + description)].join('\n')
}

export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** minter help config: how to write minter.yaml, for whoever has the binary and nothing else. */
export const CONFIG_HELP = `minter.yaml

One file declares every kind of entry, each an entity. Start from this one:

  format: md
  schema:
    note:
      description: a short note
      x-location: "notes/\${now:YYYY-MM-DD[T]HHmmssSSS}.md"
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

An entity is a JSON Schema written in YAML. Its keys:

  description   what the entity is; every field needs one too
  x-location    the path of a new entry, relative to minter.yaml, ending in .md:
                  \${now:<format>}  the time in UTC; tokens YYYY MM DD HH mm ss SSS, [text] as is
                  \${uuid}          a random id
                  \${<name>}        the option --<name> of minter new: one name, no / or \\
  required      the fields that must be filled in; any other may stay empty
  properties    the fields; each becomes an option --<field> of minter new
  x-content     true on the one field that holds the text below the front matter

additionalProperties: false refuses a field that properties does not list.

A field:

  type: string                 or integer, number, boolean, array with items: { type: string }
  enum: [todo, done]           the values allowed
  default: todo                what a field left out gets; "\${now:YYYY-MM-DD}" is today, a list
                               takes a list such as [inbox], and a block of lines on the x-content
                               field is the outline of a new entry
  format: date                 or time, date-time, email, uri, and the other JSON Schema formats
  minimum, maxLength, pattern  and the other rules of JSON Schema

Rules check a value only when there is one: an empty field breaks only required.

A field required only for some values of another:

  allOf:
    - if: { required: [status], properties: { status: { enum: [done] } } }
      then: { required: [finished] }

minter schema validate checks the file; minter help <entity> shows what minter read from it.

minter reads --config <path>; without it $MINTER_DIR/minter.yaml when MINTER_DIR is set, and
otherwise ./minter.yaml, then ~/.minter/minter.yaml.`
