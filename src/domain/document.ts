import { parse as parseYaml, stringify, YAMLParseError } from 'yaml'
import type { Field, Given } from './types.ts'
import { own } from './own.ts'

/** How entries are written to and read back from a store. */
export interface Storage {
  /** Why an entry may not be kept where this x-location says, or undefined when it may. */
  refuses (location: string): string | undefined
  /** Whether a file found among the entries is one of this format's. */
  holds (path: string): boolean
  render (fields: Field[], given: Given): string
  /**
   * Values as YAML reads them; null, a bare key, is read as empty. Throws, saying what to fix, when
   * the file has no frontmatter, leaves it open, or holds one that does not read as keys with values.
   */
  parse (text: string): { fields: Record<string, unknown>, content: string }
}

/**
 * Frontmatter as YAML writes it: the library quotes whatever it would not read back unchanged, so
 * a " #", a null, a 01 or a line break survive the round trip. An empty field is written as a bare
 * key, and no line is folded.
 */
function frontmatter (fields: Field[], given: Given): string {
  const data = Object.fromEntries(fields.filter((field) => !field.isContent).map((field) => {
    const value = own(given, field.name)
    return [field.name, value === undefined || value === '' ? null : value]
  }))
  return Object.keys(data).length ? stringify(data, { lineWidth: 0, nullStr: '' }) : '\n'
}

/**
 * The frontmatter as YAML reads it, which must be keys with values. A YAML error names its place
 * in the frontmatter; one line down, past the opening ---, is its place in the file.
 */
function readFrontmatter (yaml: string): Record<string, unknown> {
  let parsed: unknown
  try {
    // What YAML only warns about it would print to stderr itself, the line of the file included.
    parsed = parseYaml(yaml, { logLevel: 'error' })
  } catch (error) {
    const what = (error as Error).message.split('\n')[0]!.replace(/ at line \d+, column \d+:?$/, '')
    const place = error instanceof YAMLParseError ? error.linePos?.[0] : undefined
    throw new Error(`front matter does not parse${place ? ` at line ${place.line + 1}, column ${place.col}` : ''}: ${what}`)
  }
  if (parsed == null) return {}
  if (Array.isArray(parsed)) throw new Error('front matter is a list, not keys with values')
  if (typeof parsed !== 'object') throw new Error(`front matter is ${typeof parsed === 'string' ? 'text' : `a ${typeof parsed}`}, not keys with values`)
  return parsed as Record<string, unknown>
}

/** Entries of format md are files of their own, named by their location, in the folder of the config or below. */
const EXTENSION = '.md'

export const markdown: Storage = {
  refuses (location) {
    if (!location.endsWith(EXTENSION)) return `does not end in ${EXTENSION} — format md keeps each entry in a ${EXTENSION} file`
    // A root, a drive or a .. would climb out of the folder; on Windows \ separates as / does.
    if (/^([/\\]|[A-Za-z]:)/.test(location) || location.split(/[/\\]/).includes('..')) {
      return 'leads out of the folder of minter.yaml — format md keeps each entry in that folder or below'
    }
    return undefined
  },

  holds (path) {
    return path.endsWith(EXTENSION)
  },

  /** Frontmatter from every field but the body, then the body exactly as given. */
  render (fields, given) {
    const body = fields.find((field) => field.isContent)
    const text = String((body && own(given, body.name)) ?? '').trim()
    return `---\n${frontmatter(fields, given)}---\n${text ? `\n${text}\n` : ''}`
  },

  /**
   * Read back what render wrote: frontmatter into fields, the rest as the body. A file saved on
   * Windows, with \r\n, or behind a byte order mark reads the same as one saved with \n. A ---
   * right after the opening one closes a frontmatter with nothing in it. render always writes one,
   * so a file without it, or with it left open, is refused rather than read as having no fields.
   */
  parse (text) {
    const match = /^\uFEFF?---\r?\n(?:---|([\s\S]*?)\r?\n---)(?:\r?\n)?([\s\S]*)$/.exec(text)
    if (!match) {
      throw new Error(/^\uFEFF?---(\r?\n|$)/.test(text)
        ? 'front matter is not closed — add a line --- after the last field'
        : 'no front matter — the file must start with a line ---, then the fields, then a line ---')
    }
    const parsed = readFrontmatter(match[1] ?? '')
    const empty = (value: unknown): unknown => (value === null ? '' : value)
    const fields = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.map(empty) : empty(value)
    ]))
    return { fields, content: (match[2] ?? '').trim() }
  }
}

const STORAGES: Record<string, Storage> = { md: markdown }

export const formats = (): string[] => Object.keys(STORAGES)

export function storage (format: string): Storage {
  const found = own(STORAGES, format)
  if (!found) throw new Error(`unknown format "${format}" — have ${formats().join(', ')}`)
  return found
}
