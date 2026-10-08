import { dirname, resolve } from 'node:path'
import { storage } from '../domain/document.ts'
import { fieldsOf, locationOf } from '../domain/schema.ts'
import { expand } from '../domain/template.ts'
import type { Config, Given } from '../domain/types.ts'
import { validator } from '../domain/validation.ts'
import { entity } from './config.ts'
import type { Deps } from './ports.ts'
import { sourcesFor } from './sources.ts'

export interface Created {
  path: string
  text: string
}

export interface NewEntry {
  entity: string
  given: Given
  params?: Record<string, string>
  dryRun?: boolean
}

/** A generated name can collide; re-expanding gives the next millisecond, or a fresh uuid. */
const generated = (location: string): boolean => /\$\{(now|uuid)\b/.test(location)

/**
 * Create one entry: check it against the schema, render it through the configured storage, write
 * it where the location says. The storage decides the format, the location decides the name.
 */
export function createEntry (deps: Deps, config: Config, request: NewEntry): Created {
  const schema = entity(config, request.entity)
  const problems = validator().entry(schema, request.given)
  if (problems.length) throw new Error(problems.join('\n  '))

  const store = storage(config.format)
  const text = store.render(fieldsOf(schema), request.given)

  const sources = sourcesFor(deps)
  const location = locationOf(schema, request.entity)
  // A location is read from where the config sits, so `../` and absolute paths reach outside it.
  let path = resolve(config.root, expand(location, sources, request.params ?? {}))
  for (let tries = 0; deps.fs.exists(path) && generated(location) && tries < 1000; tries++) {
    path = resolve(config.root, expand(location, sources, request.params ?? {}))
  }
  if (deps.fs.exists(path)) throw new Error(`${path} already exists`)

  if (!request.dryRun) {
    deps.fs.mkdir(dirname(path))
    deps.fs.write(path, text)
  }
  return { path, text }
}
