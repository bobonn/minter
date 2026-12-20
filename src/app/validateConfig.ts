import { formats, storage } from '../domain/document.ts'
import { undeclared, wrongDefault } from '../domain/schema.ts'
import { expand, unmarked } from '../domain/template.ts'
import type { Config, ConfigProblem, EntitySchema } from '../domain/types.ts'
import { validator } from '../domain/validation.ts'
import type { Deps } from './ports.ts'
import { sourcesFor } from './sources.ts'

const problem = (at: string, what: string): ConfigProblem => ({ at, problem: what })

/** What the metaschema cannot state: rules about our own annotations. */
function annotations (deps: Deps, config: Config, name: string, schema: EntitySchema): ConfigProblem[] {
  const found = [...validator().schema(schema), ...undeclared(schema)]
    .map((one) => problem(['schema', name, one.at].filter(Boolean).join('.'), one.problem))
  const sources = sourcesFor(deps)
  const bodies: string[] = []
  for (const word of unmarked(schema['x-location'] ?? '')) {
    found.push(problem(`schema.${name}.x-location`, `{${word}} is not a placeholder — write \${${word}}`))
  }
  // Each format decides where it keeps entries; an unknown format is a problem of its own.
  const location = schema['x-location']
  const refused = typeof location === 'string' && formats().includes(config.format)
    ? storage(config.format).refuses(location)
    : undefined
  if (refused) found.push(problem(`schema.${name}.x-location`, `"${location}" ${refused}`))

  for (const [field, rule] of Object.entries(schema.properties ?? {})) {
    const at = `schema.${name}.properties.${field}`
    if (rule['x-content']) bodies.push(field)
    if (rule.default === undefined) continue
    const wrong = wrongDefault(rule, rule.default)
    if (wrong) {
      found.push(problem(`${at}.default`, wrong))
      continue
    }
    // A list keeps each item to the values its items may take; one value keeps to its own.
    const items = Array.isArray(rule.default) ? rule.default : [rule.default]
    const allowed = Array.isArray(rule.default) ? rule.items?.enum : rule.enum
    try {
      for (const item of items) {
        const value = typeof item === 'string' ? expand(item, sources) : item
        // One with a template is checked only for the template: what it expands to changes.
        if (allowed && !allowed.includes(value) && value === item) {
          found.push(problem(`${at}.default`, `"${value}" is not one of ${allowed.join(' | ')}`))
          break
        }
      }
    } catch (error) {
      found.push(problem(`${at}.default`, (error as Error).message))
    }
  }
  if (bodies.length > 1) found.push(problem(`schema.${name}`, `more than one x-content property: ${bodies.join(', ')}`))
  return found
}

/** Every problem in the config, each where it is: its shape by the metaschema, the rest by us. */
export function validateConfig (deps: Deps, config: Config): ConfigProblem[] {
  const metaschema = JSON.parse(deps.fs.read(deps.metaschema)) as object
  const found = validator().config(metaschema, { format: config.format, schema: config.schema })

  if (!formats().includes(config.format)) {
    found.push(problem('format', `unknown "${config.format}" — have ${formats().join(', ')}`))
  }
  for (const [name, schema] of Object.entries(config.schema)) found.push(...annotations(deps, config, name, schema))
  return found
}
