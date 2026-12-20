import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { storage } from '../domain/document.ts'
import { Problems } from '../domain/problems.ts'
import { converted, fieldsOf, locationOf, withoutEmpty } from '../domain/schema.ts'
import { applyDefaults, expand, finest, notOneName, placeholders } from '../domain/template.ts'
import type { Config, Field, Given } from '../domain/types.ts'
import { validator } from '../domain/validation.ts'
import { entity } from './config.ts'
import type { Deps, FileSystem } from './ports.ts'
import { sourcesFor } from './sources.ts'

export interface Created {
  path: string
  text: string
  /** The fields as written, each value as its field's type; one that is not text and holds none is left out. */
  fields: Given
}

export interface NewEntry {
  entity: string
  given: Given
  params?: Record<string, string>
  dryRun?: boolean
}

/** Every field of the entity, those the caller left out empty: a list as an empty list. */
const complete = (fields: Field[], given: Given): Given =>
  ({ ...Object.fromEntries(fields.map((field) => [field.name, field.type === 'array' ? [] : ''])), ...given })

/**
 * Why the name of a new entry is taken, and, when the time makes it, how to have more: a location
 * names one entry a unit of its time, for each value of the options in it.
 */
function taken (path: string, location: string, params: string[]): string {
  const unit = finest(location)
  if (!unit || /\$\{uuid\b/.test(location)) return `${path} already exists`
  const options = params.map((name) => `--${name}`).join(' and ')
  const each = params.length ? ` for each ${options}` : ''
  const other = params.length ? `pass ${params.length === 1 ? 'another' : 'other'} ${options}, or ` : ''
  const add = unit === 'millisecond' ? 'add ${uuid}' : 'add a finer time or ${uuid}'
  return `${path} already exists — x-location "${location}" names one entry ${unit === 'hour' ? 'an' : 'a'} ${unit}${each}: ` +
    `${other}${add} to it to have more`
}

/**
 * The first folder on the way from `root` down to `dir` that a link takes out of `root`, and where
 * it leads; nothing when the folders that are there all stay in it.
 */
function linkOut (fs: FileSystem, root: string, dir: string): { link: string, to: string } | undefined {
  const top = fs.real(root)
  let at = root
  for (const step of relative(root, dir).split(sep).filter(Boolean)) {
    at = join(at, step)
    if (!fs.exists(at)) return undefined
    const to = fs.real(at)
    const rest = relative(top, to)
    if (rest.split(sep)[0] === '..' || isAbsolute(rest)) return { link: at, to }
  }
  return undefined
}

/**
 * Create one entry: check it against the schema, render it through the configured storage, write
 * it where the location says. The storage decides the format, the location decides the name.
 */
export function createEntry (deps: Deps, config: Config, request: NewEntry): Created {
  const schema = entity(config, request.entity)
  const store = storage(config.format)
  const location = locationOf(schema, request.entity)
  const refused = store.refuses(location)
  if (refused) throw new Error(`x-location "${location}" of ${request.entity} ${refused}`)
  const params = request.params ?? {}
  for (const [name, value] of Object.entries(params)) {
    const problem = notOneName(name, value)
    if (problem) throw new Error(problem)
  }
  const fields = fieldsOf(schema)
  const sources = sourcesFor(deps)
  const about = `the entry does not match the schema of ${request.entity}`
  const { given, wrong, fields: apart } = converted(fields, applyDefaults(fields, complete(fields, request.given), sources))
  const problems = [...wrong, ...validator().entry(schema, given, apart)]
  if (problems.length) throw new Problems(about, problems)

  const text = store.render(fields, given)

  // Filled in, a location can say what its template did not: ${now:[..]} is a .. of its own.
  const filled = expand(location, sources, params)
  const refusedFilled = store.refuses(filled)
  if (refusedFilled) throw new Error(`x-location "${location}" of ${request.entity}, filled in as "${filled}", ${refusedFilled}`)
  const path = resolve(config.root, filled)
  const out = linkOut(deps.fs, config.root, dirname(path))
  if (out) {
    throw new Error(`${path} leads out of ${config.root}, the folder of minter.yaml, through the link ${out.link} ` +
      `to ${out.to} — minter writes each entry in that folder or below`)
  }
  // A link is refused even when it leads nowhere: writing would create the file it points to.
  const target = deps.fs.link(path)
  if (target !== undefined) {
    throw new Error(`${path} is a link to ${target} — minter writes a file of its own, not through a link: ` +
      'remove the link, or give the entry another name')
  }
  if (deps.fs.exists(path)) throw new Error(taken(path, location, placeholders(location, sources)))

  if (!request.dryRun) {
    deps.fs.mkdir(dirname(path))
    deps.fs.write(path, text)
  }
  return { path, text, fields: withoutEmpty(fields, given) }
}
