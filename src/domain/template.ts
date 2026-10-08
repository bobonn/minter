import type { Field, Given } from './types.ts'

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

/** Names in `${...}` that no source answers: those are filled by the caller. */
export function placeholders (value: string, sources: Sources): string[] {
  const found = [...value.matchAll(TEMPLATE)].map(([, name]) => name as string)
  return [...new Set(found.filter((name) => !sources[name]))]
}

/**
 * Expand every `${name:argument}`. A known source answers itself; anything else is looked up in
 * `params`, and is an error when nothing supplies it.
 */
export function expand (value: string, sources: Sources, params: Record<string, string> = {}): string {
  return value.replace(TEMPLATE, (whole, name: string, argument?: string) => {
    const source = sources[name]
    if (source) return source(argument)
    const passed = params[name]
    if (passed) return passed
    throw new Error(`unknown template "${whole}" — have ${Object.keys(sources).join(', ')}`)
  })
}

/** Fill what the caller left empty with the declared defaults. */
export function applyDefaults (fields: Field[], given: Given, sources: Sources): Given {
  for (const field of fields) {
    if (!given[field.name] && field.default) given[field.name] = expand(field.default, sources)
  }
  return given
}
