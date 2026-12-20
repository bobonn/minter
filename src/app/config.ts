import { dirname, join, resolve } from 'node:path'
import { own } from '../domain/own.ts'
import { parse } from 'yaml'
import type { Config, EntitySchema } from '../domain/types.ts'
import type { Deps } from './ports.ts'

const NAME = 'minter.yaml'
const ALSO = 'minter.yml'

/** Where minter looks when neither --config nor $MINTER_DIR says. */
const defaultDirs = (deps: Deps): string[] => [deps.cwd, join(deps.home, '.minter')]

/** Where a config may be, most explicit first: --config, $MINTER_DIR, the working directory, ~/.minter. */
export function candidates (deps: Deps): string[] {
  if (deps.config) return [resolve(deps.cwd, deps.config)]
  const dirs = deps.env.MINTER_DIR ? [resolve(deps.cwd, deps.env.MINTER_DIR)] : defaultDirs(deps)
  return dirs.flatMap((dir) => [join(dir, NAME), join(dir, ALSO)])
}

/** The first candidate that exists, if any. */
export const findConfig = (deps: Deps): string | undefined =>
  candidates(deps).find((path) => deps.fs.exists(path))

/** Why there is no config, worded for where minter was told to look, with what to do about it. */
export function whyNoConfig (deps: Deps): string {
  if (deps.config) return `--config ${deps.config}: no such file (${resolve(deps.cwd, deps.config)})`
  if (deps.env.MINTER_DIR) {
    return [
      `no config found in $MINTER_DIR (${resolve(deps.cwd, deps.env.MINTER_DIR)}): looked for ${NAME} and ${ALSO}.`,
      `Create ${NAME} there, or unset MINTER_DIR to look in the working directory and ~/.minter.`
    ].join('\n')
  }
  return [
    'no config found. Looked in:',
    ...defaultDirs(deps).map((dir) => `  ${join(dir, NAME)} (or ${ALSO})`),
    `Create ${NAME} in one of these (minter help config shows how), or pass --config <path>.`
  ].join('\n')
}

/** True when the path is a folder: its parent lists it as one. */
export function configPath (deps: Deps): string {
  const found = findConfig(deps)
  if (!found) throw new Error(whyNoConfig(deps))
  if (deps.config && deps.fs.folder(found)) throw new Error(`--config ${deps.config}: a folder, not a file — pass the path of its ${NAME}`)
  return found
}

/** Entries live relative to the directory the config was found in. */
export function loadConfig (deps: Deps): Config {
  const file = configPath(deps)
  let parsed: { format?: string, schema?: Record<string, EntitySchema> }
  const text = deps.fs.read(file)
  try {
    parsed = parse(text, { logLevel: 'error' })
  } catch (error) {
    const reason = (error as Error).message.split('\n')[0]?.replace(/:$/, '')
    throw new Error(`${file} does not parse: ${reason}`)
  }
  return { root: dirname(file), file, format: parsed.format ?? 'md', schema: parsed.schema ?? {} }
}

export const entities = (config: Config): string[] => Object.keys(config.schema)

export function entity (config: Config, name: string): EntitySchema {
  const found = own(config.schema, name)
  if (!found) throw new Error(`no schema for "${name}" — have ${entities(config).join(', ')}`)
  return found
}
