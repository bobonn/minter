import { formats } from '../domain/document.ts'
import { expand } from '../domain/template.ts'
import type { Config, EntitySchema } from '../domain/types.ts'
import { validator } from '../domain/validation.ts'
import type { Deps } from './ports.ts'
import { sourcesFor } from './sources.ts'

const problem = (where: string, what: string): string => `${where}: ${what}`

/** What the metaschema cannot state: rules about our own annotations. */
function annotations (deps: Deps, config: Config, name: string, schema: EntitySchema): string[] {
  const found = validator().schema(schema).map((line) => problem(`schema.${name}`, line))
  const sources = sourcesFor(deps)
  const bodies: string[] = []

  for (const [field, rule] of Object.entries(schema.properties ?? {})) {
    const at = `schema.${name}.properties.${field}`
    if (rule['x-content']) bodies.push(field)
    if (rule.default === undefined) continue
    try {
      const value = expand(rule.default, sources)
      if (rule.enum && !rule.enum.includes(value) && value === rule.default) {
        found.push(problem(`${at}.default`, `"${value}" is not one of ${rule.enum.join(' | ')}`))
      }
    } catch (error) {
      found.push(problem(`${at}.default`, (error as Error).message))
    }
  }
  if (bodies.length > 1) found.push(problem(`schema.${name}`, `more than one x-content property: ${bodies.join(', ')}`))
  return found
}

/** Every problem in the config: its shape by the metaschema, the rest by us. */
export function validateConfig (deps: Deps, config: Config): string[] {
  const metaschema = JSON.parse(deps.fs.read(deps.metaschema)) as object
  const found = validator().config(metaschema, { format: config.format, schema: config.schema })

  if (!formats().includes(config.format)) {
    found.push(problem('format', `unknown "${config.format}" — have ${formats().join(', ')}`))
  }
  for (const [name, schema] of Object.entries(config.schema)) found.push(...annotations(deps, config, name, schema))
  return found
}
