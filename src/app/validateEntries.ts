import { isAbsolute, join, relative, resolve } from 'node:path'
import { storage, type Storage } from '../domain/document.ts'
import { own } from '../domain/own.ts'
import { contentField, fieldsOf, locationOf, locationRoot } from '../domain/schema.ts'
import { pattern } from '../domain/template.ts'
import type { Config, EntitySchema, Problem } from '../domain/types.ts'
import { validator, type Validator } from '../domain/validation.ts'
import { entities, entity } from './config.ts'
import type { Deps } from './ports.ts'

export interface Report {
  checked: number
  problems: Problem[]
  /** Files of the format in the folder of an entity that no location could have named: not checked. */
  strays: string[]
  /** Folders in the folder of an entity that could not be read; each is among the problems too. */
  unreadable: string[]
}

/** The files found under a folder, and the folders under it that could not be read, with why. */
interface Found {
  files: string[]
  unreadable: Array<{ path: string, reason: string }>
}

/**
 * Every file under `start` whose name `enter` takes, in the folders whose names it takes too,
 * folders behind a link included. Each folder is walked once, so a link back up ends; the folders
 * reached without a link are walked first, so a folder is named by its own path where it has one.
 * A folder that cannot be read is noted, and the walk goes on without it.
 */
function filesUnder (deps: Deps, start: string, enter: (name: string) => boolean = () => true): Found {
  const walked = new Set<string>()
  const linked: string[] = []
  const files: string[] = []
  const unreadable: Found['unreadable'] = []
  const walk = (dir: string): void => {
    let items: ReturnType<Deps['fs']['list']>
    try {
      const real = deps.fs.real(dir)
      if (walked.has(real)) return
      walked.add(real)
      items = deps.fs.list(dir)
    } catch (error) {
      unreadable.push({ path: dir, reason: (error as Error).message })
      return
    }
    for (const item of items) {
      if (!enter(item.name)) continue
      const path = join(dir, item.name)
      if (item.directory) walk(path)
      else if (deps.fs.folder(path)) linked.push(path)
      else files.push(path)
    }
  }
  walk(start)
  for (let next = linked.shift(); next !== undefined; next = linked.shift()) walk(next)
  return { files, unreadable }
}

/**
 * Every file under the entity's location whose path matches what the location would produce, and
 * the folders there that could not be read.
 */
export function entryPaths (deps: Deps, config: Config, name: string): Found {
  const location = locationOf(entity(config, name), name)
  const start = resolve(config.root, locationRoot(location))
  if (!deps.fs.exists(start)) return { files: [], unreadable: [] }

  // Both sides absolute, so a location reaching outside the config's directory still matches.
  const matches = pattern(resolve(config.root, location))
  const found = filesUnder(deps, start)
  return { files: found.files.filter((path) => matches.test(path)).sort(), unreadable: found.unreadable }
}

/**
 * Files of the format in the folders of the named entities that no entity's location could have
 * named. Hidden files and folders are left alone, and so is a folder that holds minter.yaml: the
 * rest of the project lives there. A folder that cannot be read is a problem the entries report.
 */
function strays (deps: Deps, config: Config, store: Storage, names: string[]): string[] {
  const named = entities(config).map((name) => pattern(resolve(config.root, locationOf(entity(config, name), name))))
  const found = new Set<string>()
  for (const name of names) {
    const start = resolve(config.root, locationRoot(locationOf(entity(config, name), name)))
    const near = relative(start, config.root)
    const holdsConfig = !near.startsWith('..') && !isAbsolute(near)
    if (holdsConfig || !deps.fs.exists(start)) continue
    for (const path of filesUnder(deps, start, (item) => !item.startsWith('.')).files) {
      if (store.holds(path) && !named.some((matches) => matches.test(path))) found.add(path)
    }
  }
  return [...found].sort()
}

type Stored = { fields: Record<string, unknown>, content: string }

/** One stored entry, frontmatter and body, or why there is none to check: the file did not read or parse. */
function stored (deps: Deps, store: Storage, path: string): Stored | { problem: string } {
  let text: string
  try {
    text = deps.fs.read(path)
  } catch (error) {
    return { problem: `cannot read: ${(error as Error).message}` }
  }
  try {
    return store.parse(text)
  } catch (error) {
    return { problem: (error as Error).message }
  }
}

/**
 * What the schema checks in one entry: the frontmatter, with the body under the name of its field,
 * as minter new checks it. A field of that name in the frontmatter is a problem of its own.
 */
function problems (check: Validator, schema: EntitySchema, body: string | undefined, entry: Stored): string[] {
  if (body === undefined) return check.entry(schema, entry.fields)
  const misplaced = own(entry.fields, body)
  const fields = Object.fromEntries(Object.entries(entry.fields).filter(([name]) => name !== body))
  return [
    ...(misplaced === undefined ? [] : [`"${body}" is the body of the entry: write it after the front matter, not as a field in it`]),
    ...check.entry(schema, { ...fields, [body]: entry.content })
  ]
}

/**
 * Check stored entries against their schema, body included. A file that cannot be read, or whose
 * frontmatter is missing or does not parse, is a problem of that file, and a folder that cannot be
 * read is one of that folder: the check goes on to the next.
 */
export function validateEntries (deps: Deps, config: Config, only?: string): Report {
  const store = storage(config.format)
  const check = validator()
  const names = only ? [only] : entities(config)
  const found: Problem[] = []
  const unreadable: string[] = []
  let checked = 0

  for (const name of names) {
    const schema = entity(config, name)
    const body = contentField(fieldsOf(schema))?.name
    const { files, unreadable: folders } = entryPaths(deps, config, name)
    for (const path of files) {
      checked++
      const entry = stored(deps, store, path)
      const lines = 'problem' in entry ? [entry.problem] : problems(check, schema, body, entry)
      found.push(...lines.map((problem) => ({ entity: name, path, problem })))
    }
    for (const { path, reason } of folders) {
      found.push({ entity: name, path, problem: `cannot read the folder: ${reason}` })
      if (!unreadable.includes(path)) unreadable.push(path)
    }
  }
  return { checked, problems: found, strays: strays(deps, config, store, names), unreadable }
}
