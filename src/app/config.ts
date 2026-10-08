import { dirname, join, resolve } from 'node:path'
import { parse } from 'yaml'
import type { Config, EntitySchema } from '../domain/types.ts'
import type { Deps } from './ports.ts'

const NAME = 'mint.yaml'
const ALSO = 'mint.yml'

/** Where a config may be, most explicit first: --config, $MINT_DIR, the working directory, ~/.mint. */
export function candidates (deps: Deps): string[] {
  if (deps.config) return [resolve(deps.cwd, deps.config)]
  const dirs = deps.env.MINT_DIR
    ? [resolve(deps.env.MINT_DIR)]
    : [deps.cwd, join(deps.home, '.mint')]
  return dirs.flatMap((dir) => [join(dir, NAME), join(dir, ALSO)])
}

export function configPath (deps: Deps): string {
  const looked = candidates(deps)
  const found = looked.find((path) => deps.fs.exists(path))
  if (found) return found
  throw new Error(`no config found — looked in ${looked.join(', ')}`)
}

/** Entries live relative to the directory the config was found in. */
export function loadConfig (deps: Deps): Config {
  const file = configPath(deps)
  const parsed = parse(deps.fs.read(file)) as { format?: string, schema?: Record<string, EntitySchema> }
  return { root: dirname(file), file, format: parsed.format ?? 'md', schema: parsed.schema ?? {} }
}

export const entities = (config: Config): string[] => Object.keys(config.schema)

export function entity (config: Config, name: string): EntitySchema {
  const found = config.schema[name]
  if (!found) throw new Error(`no schema for "${name}" — have ${entities(config).join(', ')}`)
  return found
}
