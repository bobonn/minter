import type { Field, Given, Scalar } from './types.ts'
import { own } from './own.ts'

const TEMPLATE = /\$\{(\w+)(?::([^}]*))?\}/g

const pad = (n: number, width = 2): string => String(n).padStart(width, '0')

/** Format a UTC date by token: YYYY MM DD HH mm ss SSS. Text in [brackets] is kept as is. */
export function formatDate (date: Date, pattern?: string): string {
  if (!pattern) return date.toISOString().replace(/\.\d+Z$/, 'Z')
  const parts: Record<string, string> = {
    YYYY: String(date.getUTCFullYear()),
    MM: pad(date.getUTCMonth() + 1),
    DD: pad(date.getUTCDate()),
    dd: pad(date.getUTCDate()),
    HH: pad(date.getUTCHours()),
    mm: pad(date.getUTCMinutes()),
    ss: pad(date.getUTCSeconds()),
    SSS: pad(date.getUTCMilliseconds(), 3)
  }
  return pattern.replace(/\[([^\]]*)\]|YYYY|SSS|MM|DD|dd|HH|mm|ss/g,
    (token: string, literal?: string) => literal ?? parts[token] ?? token)
}

/** What a `${name:argument}` may read. Everything that touches the outside world lives here. */
export type Sources = Record<string, (argument?: string) => string>

const TOKENS: Record<string, string> = {
  YYYY: '\\d{4}', SSS: '\\d{3}', MM: '\\d{2}', DD: '\\d{2}', dd: '\\d{2}', HH: '\\d{2}', mm: '\\d{2}', ss: '\\d{2}'
}
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** What a value with templates looks like once filled: a regex recognising what we would write. */
export function pattern (value: string): RegExp {
  let out = ''
  let last = 0
  for (const match of value.matchAll(TEMPLATE)) {
    out += escape(value.slice(last, match.index))
    const [, name, format] = match
    if (name === 'uuid') out += UUID
    else if (name === 'now') {
      out += (format ?? '').replace(/\[([^\]]*)\]|YYYY|SSS|MM|DD|dd|HH|mm|ss|[^]/g,
        (token: string, literal?: string) => literal !== undefined ? escape(literal) : TOKENS[token] ?? escape(token))
    } else out += '[^/]+'
    last = (match.index ?? 0) + match[0].length
  }
  out += escape(value.slice(last))
  return new RegExp(`^${out}$`)
}

/**
 * Why a value cannot fill a placeholder of a location, or nothing when it can. A placeholder names
 * one file or directory, as `pattern` reads it back: a "/" or "\\" would reach into another
 * directory, "." or ".." would climb out of this one, a ":" names a drive or a hidden stream on
 * Windows, and a control character makes a name that nobody can read or type.
 */
export function notOneName (name: string, value: string): string | undefined {
  if (!/[/\\:\u0000-\u001f\u007f-\u009f]/.test(value) && value !== '.' && value !== '..') return undefined
  return `"${name}" is used in the file path and cannot contain "/", "\\", ":" or control characters, or be "." or ".." — got "${value}"`
}

/** Units of time a `${now}` can name, finest first, each with the token that names it. */
const UNITS = [
  ['millisecond', /SSS/], ['second', /ss/], ['minute', /mm/], ['hour', /HH/], ['day', /DD|dd/], ['month', /MM/], ['year', /YYYY/]
] as const

export type Unit = (typeof UNITS)[number][0]

/**
 * The finest unit of time the `${now}` in a value names: a location with `${now:YYYY-MM-DD}` names
 * one entry a day. Nothing when there is no `${now}`, or one that names no unit.
 */
export function finest (value: string): Unit | undefined {
  const formats = [...value.matchAll(TEMPLATE)]
    .filter(([, name]) => name === 'now')
    // Without a format, the time is written to the second; text in [brackets] names no unit.
    .map(([, , format]) => format === undefined ? 'ss' : format.replace(/\[[^\]]*\]/g, ''))
  return UNITS.find(([, token]) => formats.some((format) => token.test(format)))?.[0]
}

/** Names in braces without the `$` of a placeholder: `{slug}` where `${slug}` was meant. */
export const unmarked = (value: string): string[] =>
  [...value.matchAll(/(?<!\$)\{(\w+)\}/g)].map(([, name]) => name as string)

/** Names in `${...}` that no source answers: those are filled by the caller. */
export function placeholders (value: string, sources: Sources): string[] {
  const found = [...value.matchAll(TEMPLATE)].map(([, name]) => name as string)
  return [...new Set(found.filter((name) => !own(sources, name)))]
}

/**
 * Expand every `${name:argument}`. A known source answers itself; anything else is looked up in
 * `params`, and is an error when nothing supplies it.
 */
export function expand (value: string, sources: Sources, params: Record<string, string> = {}): string {
  return value.replace(TEMPLATE, (whole, name: string, argument?: string) => {
    const source = own(sources, name)
    if (source) return source(argument)
    const passed = own(params, name)
    if (passed) return passed
    throw new Error(`unknown template "${whole}" — have ${Object.keys(sources).join(', ')}`)
  })
}

/** Fill what the caller left empty, a list too, with the declared defaults, templates in text expanded. */
export function applyDefaults (fields: Field[], given: Given, sources: Sources): Given {
  const expanded = (value: Scalar): Scalar => typeof value === 'string' ? expand(value, sources) : value
  for (const field of fields) {
    const value = own(given, field.name)
    const unset = value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
    if (!unset || field.default === undefined) continue
    given[field.name] = Array.isArray(field.default) ? field.default.map(expanded) : expanded(field.default)
  }
  return given
}
