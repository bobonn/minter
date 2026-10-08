import type { EntitySchema, Field, Given, JsonSchema } from './types.ts'

/** Conditions of the form: when <field> is one of <values>, <target> must be filled in. */
function conditions (schema: EntitySchema): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {}
  for (const branch of schema.allOf ?? []) {
    const when = Object.entries(branch.if?.properties ?? {})
      .map(([field, rule]) => [field, rule.enum ?? []] as const)
      .filter(([, values]) => values.length)
    const targets = [
      ...(branch.then?.required ?? []),
      ...Object.entries(branch.then?.properties ?? {}).filter(([, r]) => (r.minLength ?? 0) > 0).map(([n]) => n)
    ]
    for (const target of targets) {
      out[target] ??= {}
      for (const [field, values] of when) out[target]![field] = [...(out[target]![field] ?? []), ...values]
    }
  }
  return out
}

/** The schema flattened into the fields a CLI can work with. */
export function fieldsOf (schema: EntitySchema): Field[] {
  const when = conditions(schema)
  return Object.entries(schema.properties ?? {}).map(([field, rule]: [string, JsonSchema]) => ({
    name: field,
    description: rule.description ?? '',
    ...(rule.type === 'array' ? { type: 'array' } : {}),
    ...(rule.enum ? { values: rule.enum.filter((value) => value !== '') } : {}),
    ...(rule.default ? { default: rule.default } : {}),
    ...((rule.minLength ?? 0) > 0 || (rule.enum && !rule.enum.includes('')) ? { required: true } : {}),
    ...(when[field] ? { requiredIf: when[field] } : {}),
    ...(rule['x-content'] ? { isContent: true } : {})
  }))
}

export const locationOf = (schema: EntitySchema, name: string): string => schema['x-location'] ?? name

/** The directory a location starts in: everything before the first template, without a trailing slash. */
export function locationRoot (location: string): string {
  const cut = location.indexOf('${')
  const head = cut < 0 ? location : location.slice(0, cut)
  return head.replace(/[^/]*$/, '').replace(/\/$/, '')
}

export const contentField = (fields: Field[]): Field | undefined => fields.find((field) => field.isContent)

/** True when the field must be filled in, given what the caller passed. */
export function isRequired (field: Field, given: Given): boolean {
  if (field.required) return true
  return Object.entries(field.requiredIf ?? {}).some(([on, values]) => values.includes(String(given[on] ?? '')))
}

/** The same schema without its body field: what a stored frontmatter is checked against. */
export function frontmatterSchema (schema: EntitySchema): EntitySchema {
  const copy = structuredClone(schema)
  const properties = copy.properties ?? {}
  const body = Object.entries(properties).find(([, rule]) => rule['x-content'])?.[0]
  if (!body) return copy
  delete properties[body]
  copy.required = (copy.required ?? []).filter((field) => field !== body)
  const branches = (copy.allOf ?? []).filter((branch) => !JSON.stringify(branch).includes(`"${body}"`))
  // An empty allOf is not a valid schema, so it goes away entirely.
  if (branches.length) copy.allOf = branches
  else delete copy.allOf
  return copy
}
