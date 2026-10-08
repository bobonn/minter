import { join, resolve } from 'node:path'
import { storage } from '../domain/document.ts'
import { frontmatterSchema, locationOf, locationRoot } from '../domain/schema.ts'
import { pattern } from '../domain/template.ts'
import type { Config, Problem } from '../domain/types.ts'
import { validator } from '../domain/validation.ts'
import { entities, entity } from './config.ts'
import type { Deps } from './ports.ts'

export interface Report {
  checked: number
  problems: Problem[]
}

/** Every file under the entity's location whose path matches what the location would produce. */
export function entryPaths (deps: Deps, config: Config, name: string): string[] {
  const location = locationOf(entity(config, name), name)
  const start = resolve(config.root, locationRoot(location))
  if (!deps.fs.exists(start)) return []

  // Both sides absolute, so a location reaching outside the config's directory still matches.
  const matches = pattern(resolve(config.root, location))
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const item of deps.fs.list(dir)) {
      const path = join(dir, item.name)
      if (item.directory) walk(path)
      else if (matches.test(path)) found.push(path)
    }
  }
  walk(start)
  return found.sort()
}

/** Check stored entries against their schema. The body takes no part: it is not frontmatter. */
export function validateEntries (deps: Deps, config: Config, only?: string): Report {
  const store = storage(config.format)
  const check = validator()
  const names = only ? [only] : entities(config)
  const problems: Problem[] = []
  let checked = 0

  for (const name of names) {
    const schema = frontmatterSchema(entity(config, name))
    for (const path of entryPaths(deps, config, name)) {
      checked++
      const { fields } = store.parse(deps.fs.read(path))
      problems.push(...check.entry(schema, fields).map((problem) => ({ entity: name, path, problem })))
    }
  }
  return { checked, problems }
}
