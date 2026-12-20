import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv'
import addFormats from 'ajv-formats'
import { FORMATS } from './formats.ts'
import { own } from './own.ts'
import { fieldsOf, withoutEmpty } from './schema.ts'
import type { ConfigProblem, EntitySchema } from './types.ts'

const KINDS: Record<string, string> = {
  string: 'text', integer: 'an integer', number: 'a number', boolean: 'true or false', array: 'a list', object: 'a mapping'
}

/** A value of the wrong type, and how to put it right. A number where text belongs only lacks quotes. */
function wrongType (field: string, wanted: string, data: unknown): string {
  if (wanted === 'string' && (typeof data === 'number' || typeof data === 'boolean')) {
    return `"${field}": read as the ${typeof data} ${String(data)}, not as text — put the value in quotes`
  }
  const got = typeof data === 'string' ? `the text ${JSON.stringify(data)}` : JSON.stringify(data)
  return `"${field}": must be ${KINDS[wanted] ?? wanted}, not ${got}`
}

/** A value not of its format, and how to write one when there is a common way. */
function wrongFormat (field: string, format: string, data: unknown): string {
  const { what, written } = own(FORMATS, format) ?? { what: `of the format ${format}` }
  return `"${field}": ${JSON.stringify(data)} is not ${what}${written ? ` — write it as ${written}` : ''}`
}

/** A bound and the word for which side of it a value must stay on. */
const BOUNDS: Record<string, string> = {
  minLength: 'at least', maxLength: 'at most', minItems: 'at least', maxItems: 'at most',
  minimum: 'at least', maximum: 'at most', exclusiveMinimum: 'above', exclusiveMaximum: 'below'
}

/** A value past a bound: the bound in words, and the value as it is, or its length or count. */
function outOfBounds (field: string, keyword: string, limit: unknown, data: unknown): string {
  const side = BOUNDS[keyword]!
  if (keyword.endsWith('Length')) return `"${field}": must be ${side} ${String(limit)} characters, not ${JSON.stringify(data)}`
  if (keyword.endsWith('Items')) return `"${field}": must hold ${side} ${String(limit)} items, not ${Array.isArray(data) ? data.length : JSON.stringify(data)}`
  return `"${field}": must be ${side} ${String(limit)}, not ${JSON.stringify(data)}`
}

/** Keywords whose values are data, not schemas: a `format` key inside them is not one. */
const DATA = new Set(['enum', 'const', 'default', 'examples'])

/** Every `format` a schema asks for, with where it is, as a dotted path. */
function formatsIn (schema: unknown, at: string[] = []): Array<{ at: string, format: string }> {
  if (!schema || typeof schema !== 'object') return []
  if (Array.isArray(schema)) return schema.flatMap((item, index) => formatsIn(item, [...at, String(index)]))
  return Object.entries(schema).flatMap(([key, value]) => {
    if (key === 'format' && typeof value === 'string' && at.at(-1) !== 'properties') return [{ at: [...at, key].join('.'), format: value }]
    return DATA.has(key) && at.at(-1) !== 'properties' ? [] : formatsIn(value, [...at, key])
  })
}

const isMap = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Where a schema holds schemas: as a map of them, as one, or as a list of them. */
const MAPS = new Set(['properties', 'patternProperties', 'definitions', '$defs', 'dependencies'])
const ONE = new Set(['additionalProperties', 'additionalItems', 'items', 'contains', 'propertyNames', 'if', 'then', 'else', 'not'])
const LISTS = new Set(['allOf', 'anyOf', 'oneOf', 'items'])

/** How many letters to change, add or drop to turn one word into the other. */
function distance (a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]!
}

/** The known word a slip of two letters or fewer away from this one; nothing when none is. */
function closest (word: string, known: string[]): string | undefined {
  const [near] = known.map((one) => [one, distance(word, one)] as const)
    .filter(([, apart]) => apart <= 2).sort(([, a], [, b]) => a - b)
  return near?.[0]
}

/** A key no keyword answers, with the keyword it is closest to, or what minter's own keys are. */
function unknownKey (key: string, known: string[]): string {
  const near = closest(key, known)
  if (near) return `unknown key — did you mean ${near}?`
  return key.startsWith('x-') ? 'unknown key — minter\'s own keys are x-location and x-content' : 'unknown key'
}

const TYPES = ['array', 'boolean', 'integer', 'null', 'number', 'object', 'string']

/** A type JSON Schema does not have, with the type it is closest to, or all of them. */
function unknownType (name: unknown): string {
  const near = typeof name === 'string' ? closest(name, TYPES) : undefined
  return `${JSON.stringify(name)} is not a type — ${near ? `did you mean ${near}?` : `have ${TYPES.join(', ')}`}`
}

/**
 * Errors of a schema against the metaschema, one line each. A value that fits none of the forms
 * its keyword takes fails each form and then the anyOf of them: that is one line, not several.
 */
function metaschemaProblems (errors: ErrorObject[]): ConfigProblem[] {
  const anyOf = errors.filter((error) => error.keyword === 'anyOf').map((error) => error.instancePath)
  const under = (path: string): string | undefined => anyOf.find((root) => path === root || path.startsWith(`${root}/`))
  return errors.flatMap((error) => {
    const root = under(error.instancePath)
    if (root === undefined) return [{ at: dotted(error.instancePath), problem: error.message ?? 'invalid' }]
    if (error.keyword !== 'anyOf' || error.instancePath !== root) return []
    const key = root.split('/').at(-1) ?? ''
    if (key !== 'type') return [{ at: dotted(root), problem: `${JSON.stringify(error.data)} is not what ${key} takes` }]
    const names: unknown[] = Array.isArray(error.data) ? error.data.filter((name) => !TYPES.includes(name)) : [error.data]
    return names.map((name) => ({ at: dotted(root), problem: unknownType(name) }))
  })
}

/** Every key of a schema that is no keyword, at whatever depth, with where it is as a dotted path. */
function unknownKeys (schema: unknown, known: string[], at: string[] = []): ConfigProblem[] {
  if (!isMap(schema)) return []
  return Object.entries(schema).flatMap(([key, value]) => {
    const here = [...at, key]
    if (!known.includes(key)) return [{ at: here.join('.'), problem: unknownKey(key, known) }]
    if (MAPS.has(key) && isMap(value)) return Object.entries(value).flatMap(([name, one]) => unknownKeys(one, known, [...here, name]))
    if (LISTS.has(key) && Array.isArray(value)) return value.flatMap((one, index) => unknownKeys(one, known, [...here, String(index)]))
    return ONE.has(key) ? unknownKeys(value, known, here) : []
  })
}

/**
 * ajv errors as lines a person reads, with the wrapper errors of if/then dropped. A required key
 * among `empty` was there with no value, which is what the line says.
 */
export function messages (errors: ErrorObject[] | null | undefined, empty: Set<string> = new Set()): string[] {
  return (errors ?? []).flatMap((error) => {
    const field = error.instancePath.replace(/^\//, '')
    switch (error.keyword) {
      case 'required': {
        const missing = String(error.params.missingProperty)
        return [empty.has(missing) ? `"${missing}": must not be empty` : `no key "${missing}"`]
      }
      case 'additionalProperties': return [`unknown field "${String(error.params.additionalProperty)}"`]
      case 'enum': return [`"${field}": not one of ${(error.params.allowedValues as string[]).join(' | ')}`]
      case 'type': return [wrongType(field, String(error.params.type), error.data)]
      case 'format': return [wrongFormat(field, String(error.params.format), error.data)]
      case 'if': return []
      case 'minLength': case 'maxLength': case 'minItems': case 'maxItems':
      case 'minimum': case 'maximum': case 'exclusiveMinimum': case 'exclusiveMaximum':
        return [outOfBounds(field, error.keyword, error.params.limit, error.data)]
      default: return [`"${field}": ${error.message ?? 'invalid'}`]
    }
  })
}

/** Where an ajv error sits, as a dotted path; empty at the top. */
const dotted = (instancePath: string): string => instancePath.replace(/^\//, '').replaceAll('/', '.')

export interface Validator {
  /**
   * Problems of one record against one entity schema. An empty field holds no value: only a
   * requirement can fail on it. Fields in `apart` already have a problem of their own and are not
   * named again.
   */
  entry (schema: EntitySchema, data: Record<string, unknown>, apart?: Set<string>): string[]
  /** Problems of the config against the metaschema; one about the whole of it is at `config`. */
  config (metaschema: object, data: unknown): ConfigProblem[]
  /** Problems of a schema taken as a JSON Schema in its own right, at paths inside it. */
  schema (schema: EntitySchema): ConfigProblem[]
}

/** `x-` keywords are ours, not JSON Schema's; declaring them keeps ajv from guessing. */
export function validator (): Validator {
  // verbose: errors carry the value they are about, which wrongType quotes back.
  // allowUnionTypes: a list of types, as the metaschema gives `default`, is JSON Schema, not a slip.
  // logger: the domain does not print; `minLength` in a `then` without its `type` is valid JSON Schema.
  const ajv = new Ajv({ allErrors: true, strictSchema: false, verbose: true, allowUnionTypes: true, logger: false, ownProperties: true })
  for (const keyword of ['x-content', 'x-location']) ajv.addKeyword(keyword)
  // ajv-formats is CommonJS: Node hands its module.exports to the import, which carries the plugin as .default too.
  addFormats.default(ajv)
  const known = Object.keys(ajv.formats)
  const keywords = Object.keys(ajv.RULES.keywords)
  const compiled = new Map<EntitySchema, ValidateFunction>()

  const compile = (schema: EntitySchema): ValidateFunction => {
    const hit = compiled.get(schema)
    if (hit) return hit
    const made = ajv.compile(schema)
    compiled.set(schema, made)
    return made
  }

  return {
    entry (schema, data, apart = new Set()) {
      const check = compile(schema)
      const kept = withoutEmpty(fieldsOf(schema), data)
      const empty = new Set(Object.keys(data).filter((key) => !(key in kept)))
      if (check(kept)) return []
      const about = (error: ErrorObject): string =>
        error.keyword === 'required' ? String(error.params.missingProperty) : error.instancePath.split('/')[1] ?? ''
      return messages(check.errors?.filter((error) => !apart.has(about(error))), empty)
    },
    config (metaschema, data) {
      const check = ajv.compile(metaschema)
      if (check(data)) return []
      return (check.errors ?? []).map((error) => ({ at: dotted(error.instancePath) || 'config', problem: error.message ?? 'invalid' }))
    },
    schema (schema) {
      const unknown = [
        ...unknownKeys(schema, keywords),
        ...formatsIn(schema).filter(({ format }) => !known.includes(format))
          .map(({ at, format }) => ({ at, problem: `unknown format "${format}" — have ${known.join(', ')}` }))
      ]
      if (ajv.validateSchema(schema)) return unknown
      return [...metaschemaProblems(ajv.errors ?? []), ...unknown]
    }
  }
}
