import type { ConfigProblem, EntitySchema, Field, Given, JsonSchema, Scalar, Typed } from './types.ts'

/** The values a condition asks for: `enum: [a, b]`, or `const: a`. */
const asked = (rule: JsonSchema): string[] =>
  rule.enum ? rule.enum.map(String) : rule.const !== undefined ? [String(rule.const)] : []

const TYPED: Typed[] = ['integer', 'number', 'boolean']
const typedOf = (rule?: JsonSchema): Typed | undefined => TYPED.find((type) => type === rule?.type)

/** Conditions of the form: when <field> is one of <values>, <target> must be filled in. */
function conditions (schema: EntitySchema): Map<string, Map<string, string[]>> {
  const out = new Map<string, Map<string, string[]>>()
  // A condition stands on the entity itself, or as one of the branches of its allOf.
  for (const branch of [schema, ...(schema.allOf ?? [])]) {
    const when = Object.entries(branch.if?.properties ?? {})
      .map(([field, rule]) => [field, asked(rule)] as const)
      .filter(([, values]) => values.length)
    if (!when.length) continue
    const targets = branch.then?.required ?? []
    for (const target of targets) {
      const on = out.get(target) ?? new Map<string, string[]>()
      for (const [field, values] of when) on.set(field, [...new Set([...(on.get(field) ?? []), ...values])])
      out.set(target, on)
    }
  }
  return out
}

/** A field's type as Field keeps it: a list with the type of its items, or a typed value. */
function typeOf (rule: JsonSchema): Pick<Field, 'type' | 'items'> {
  if (rule.type === 'array') {
    const items = typedOf(rule.items)
    return items ? { type: 'array', items } : { type: 'array' }
  }
  const type = typedOf(rule)
  return type ? { type } : {}
}

const BOUNDS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'maxLength'] as const

/**
 * The bounds a value keeps to: those of each item when it is a list, and of how many items it holds.
 * A least length or count of one is left out: an empty value is no value, so every value keeps to it.
 */
function boundsOf (rule: JsonSchema): Partial<Field> {
  const isNumber = (value: unknown): value is number => typeof value === 'number'
  const each = rule.type === 'array' ? rule.items ?? {} : rule
  const out: Partial<Field> = {}
  for (const key of BOUNDS) if (isNumber(each[key])) out[key] = each[key]
  if (isNumber(each.minLength) && each.minLength > 1) out.minLength = each.minLength
  if (typeof each.pattern === 'string') out.pattern = each.pattern
  if (rule.type === 'array' && isNumber(rule.minItems) && rule.minItems > 1) out.minItems = rule.minItems
  if (rule.type === 'array' && isNumber(rule.maxItems)) out.maxItems = rule.maxItems
  return out
}

/** The schema flattened into the fields a CLI can work with. */
export function fieldsOf (schema: EntitySchema): Field[] {
  const when = conditions(schema)
  const needed = new Set(schema.required ?? [])
  return Object.entries(schema.properties ?? {}).map(([field, rule]: [string, JsonSchema]) => ({
    name: field,
    description: rule.description ?? '',
    ...typeOf(rule),
    ...(rule.enum ? { values: rule.enum.filter((value) => value !== '').map(String) } : {}),
    ...(typeof (rule.format ?? rule.items?.format) === 'string' ? { format: rule.format ?? rule.items?.format } : {}),
    ...(rule.default !== undefined && rule.default !== '' && !(Array.isArray(rule.default) && !rule.default.length) ? { default: rule.default } : {}),
    ...boundsOf(rule),
    ...(needed.has(field) ? { required: true } : {}),
    ...(when.has(field) ? { requiredIf: Object.fromEntries(when.get(field)!) } : {}),
    ...(rule['x-content'] ? { isContent: true } : {})
  }))
}

/** The type of a field's values: its own, or that of its items when it is a list. */
const valueType = (field: Field): Typed | undefined => (field.type === 'array' ? field.items : field.type)

const EXPECTED: Record<Typed, string> = { integer: 'an integer', number: 'a number', boolean: 'true or false' }

/** The text of an option as the type its field declares; a value that already has a type passes. */
function convert (name: string, type: Typed | undefined, value: Scalar): Scalar {
  if (type === undefined || typeof value !== 'string') return value
  if (type === 'boolean' && (value === 'true' || value === 'false')) return value === 'true'
  if (type === 'integer' && /^[-+]?\d+$/.test(value)) return Number(value)
  if (type === 'number' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  throw new Error(`"${name}": must be ${EXPECTED[type]}, not the text ${JSON.stringify(value)}`)
}

/**
 * Why a default does not fit the type its field declares; nothing when it does, or no type is
 * declared. The default of a list is a list, each item of the type of the list's items.
 */
export function wrongDefault (rule: JsonSchema, value: Scalar | Scalar[]): string | undefined {
  if (rule.type === 'array') {
    if (!Array.isArray(value)) return `${JSON.stringify(value)} is not a list — write it in brackets: [${String(value)}]`
    return value.map((item) => wrongDefault(rule.items ?? {}, item)).find(Boolean)
  }
  if (Array.isArray(value)) return `${JSON.stringify(value)} is a list, and the field holds one value`
  if (rule.type === 'string') return typeof value === 'string' ? undefined : `${String(value)} is not text — put the value in quotes`
  const type = typedOf(rule)
  if (type === undefined) return undefined
  const fits = type === 'integer' ? Number.isInteger(value) : typeof value === (type === 'boolean' ? 'boolean' : 'number')
  return fits ? undefined : `${JSON.stringify(value)} is not ${EXPECTED[type]}`
}

/** An empty text or an empty list in a declared field: no value at all, an option not passed, a bare key. */
const emptyValue = (field: Field | undefined, value: unknown): boolean =>
  field !== undefined && (value === '' || (Array.isArray(value) && value.length === 0))

/** What the caller passed, as far as it fits its fields' types, and what does not. */
export interface Converted {
  given: Given
  /** One line per value that is not of its field's type. */
  wrong: string[]
  /** The fields those values belong to; they keep the text they were given. */
  fields: Set<string>
}

/**
 * What the caller passed, each value as its field's type: "3" for an integer is 3, "true" for a
 * boolean is true. A field left empty stays empty, whatever its type: it holds no value. A value
 * that is not of its type is named, and kept as it was given.
 */
export function converted (fields: Field[], given: Given): Converted {
  const out: Converted = { given: {}, wrong: [], fields: new Set() }
  const as = (name: string, type: Typed | undefined, value: Scalar): Scalar => {
    try {
      return convert(name, type, value)
    } catch (error) {
      out.wrong.push((error as Error).message)
      out.fields.add(name)
      return value
    }
  }
  // Built from entries, so that a field named __proto__ is a key like any other.
  out.given = Object.fromEntries(Object.entries(given).map(([name, value]) => {
    const field = fields.find((one) => one.name === name)
    const type = field && valueType(field)
    return [name, Array.isArray(value) ? value.map((item) => as(name, type, item)) : value === '' ? value : as(name, type, value)]
  }))
  return out
}

/** A record without its empty values: those hold no value. A field the schema does not declare is kept. */
export function withoutEmpty<T> (fields: Field[], data: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(data).filter(([name, value]) => !emptyValue(fields.find((field) => field.name === name), value)))
}

/**
 * Every field a requirement or a condition names that the entity does not declare: in its
 * `required`, and in the `required` and `properties` of each if, then and else, on the entity and
 * in its allOf. Each with where it is inside the entity, as a dotted path.
 */
export function undeclared (schema: EntitySchema): ConfigProblem[] {
  const declared = Object.keys(schema.properties ?? {})
  if (!declared.length) return []
  const named = (part: unknown, at: string, keys: Array<'required' | 'properties'>): ConfigProblem[] => {
    if (!part || typeof part !== 'object') return []
    const { required, properties } = part as JsonSchema
    const names = {
      required: Array.isArray(required) ? required.map(String) : [],
      properties: properties && typeof properties === 'object' ? Object.keys(properties) : []
    }
    return keys.flatMap((key) => names[key].filter((name) => !declared.includes(name))
      .map((name) => ({ at: [at, key].filter(Boolean).join('.'), problem: `"${name}" is not a field — have ${declared.join(', ')}` })))
  }
  const branches: Array<[unknown, string]> = [[schema, ''], ...(schema.allOf ?? []).map((branch, index): [unknown, string] => [branch, `allOf.${index}`])]
  return [
    ...named(schema, '', ['required']),
    ...branches.flatMap(([branch, at]) => (['if', 'then', 'else'] as const).flatMap((key) =>
      named((branch as JsonSchema | undefined)?.[key], [at, key].filter(Boolean).join('.'), ['required', 'properties'])))
  ]
}

export const locationOf = (schema: EntitySchema, name: string): string => schema['x-location'] ?? name

/** The directory a location starts in: everything before the first template, without a trailing slash. */
export function locationRoot (location: string): string {
  const cut = location.indexOf('${')
  const head = cut < 0 ? location : location.slice(0, cut)
  return head.replace(/[^/]*$/, '').replace(/\/$/, '')
}

export const contentField = (fields: Field[]): Field | undefined => fields.find((field) => field.isContent)
