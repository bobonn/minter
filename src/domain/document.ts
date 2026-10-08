import { parse as parseYaml } from 'yaml'
import type { Field, Given, Value } from './types.ts'

/** How entries are written to and read back from a store. */
export interface Storage {
  ext: string
  render (fields: Field[], given: Given): string
  parse (text: string): { fields: Given, content: string }
}

const quoted = (value: string): string => (/^[#@*&!|>%[{"']|:\s|\s$/.test(value) ? JSON.stringify(value) : value)

/** One frontmatter line: a scalar inline, a list indented below the key. */
function line (name: string, value: Value | undefined): string {
  if (Array.isArray(value)) {
    return value.length ? `${name}:\n${value.map((item) => `  - ${quoted(item)}`).join('\n')}` : `${name}: []`
  }
  return `${name}: ${value ? quoted(value) : ''}`.trimEnd()
}

export const markdown: Storage = {
  ext: 'md',

  /** Frontmatter from every field but the body, then the body exactly as given. */
  render (fields, given) {
    const frontmatter = fields.filter((field) => !field.isContent).map((field) => line(field.name, given[field.name]))
    const body = fields.find((field) => field.isContent)
    const text = String(given[body?.name ?? ''] ?? '').trim()
    return `---\n${frontmatter.join('\n')}\n---\n${text ? `\n${text}\n` : ''}`
  },

  /** Read back what render wrote: frontmatter into fields, the rest as the body. */
  parse (text) {
    const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text)
    if (!match) return { fields: {}, content: text.trim() }
    const parsed = (parseYaml(match[1] ?? '') ?? {}) as Record<string, unknown>
    const fields = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.map(String) : value == null ? '' : String(value)
    ]))
    return { fields, content: (match[2] ?? '').trim() }
  }
}

const STORAGES: Record<string, Storage> = { md: markdown }

export const formats = (): string[] => Object.keys(STORAGES)

export function storage (format: string): Storage {
  const found = STORAGES[format]
  if (!found) throw new Error(`unknown format "${format}" — have ${formats().join(', ')}`)
  return found
}
