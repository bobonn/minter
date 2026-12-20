import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Clock, Deps, FileSystem, Ids } from '../app/ports.ts'

export const nodeFileSystem: FileSystem = {
  exists: (path) => existsSync(path),
  read (path) {
    // A device or a pipe, even behind a link, may never end or never begin: only a regular file is read.
    if (!statSync(path).isFile()) throw new Error(`${path} is not a regular file — minter reads only regular files`)
    return readFileSync(path, 'utf8')
  },
  write: (path, text) => { writeFileSync(path, text) },
  mkdir: (path) => { mkdirSync(path, { recursive: true }) },
  list: (dir) => readdirSync(dir, { withFileTypes: true })
    .map((item) => ({ name: item.name, directory: item.isDirectory() })),
  folder (path) {
    try {
      return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false
    } catch {
      return false
    }
  },
  real: (path) => realpathSync(path),
  link: (path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()
    ? resolve(dirname(path), readlinkSync(path))
    : undefined
}

export const systemClock: Clock = { now: () => new Date() }
export const randomIds: Ids = { uuid: () => randomUUID() }

const shipped = (path: string): string => resolve(dirname(fileURLToPath(import.meta.url)), '../..', path)

/** The metaschema and the skill ship with the CLI, so they are found relative to this file. */
export const shippedMetaschema = (): string => shipped('schemas/config.schema.json')
export const shippedSkill = (): string => shipped('skill/SKILL.md')

/**
 * The version in minter's own package.json: the first one above this file. That is two levels up in
 * a checkout (src/adapters) and three once installed (dist/src/adapters), and ours either way.
 */
export function packageVersion (): string {
  for (let dir = dirname(fileURLToPath(import.meta.url)); dir !== dirname(dir); dir = dirname(dir)) {
    const file = join(dir, 'package.json')
    if (existsSync(file)) return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version
  }
  throw new Error(`no package.json above ${fileURLToPath(import.meta.url)} — minter is installed incompletely`)
}

async function readStdin (): Promise<string> {
  if (process.stdin.isTTY) return ''
  // Decoded as a whole: a character split between two chunks is put back together.
  process.stdin.setEncoding('utf8')
  let text = ''
  for await (const chunk of process.stdin) text += chunk as string
  return text
}

export const nodeDeps = (): Deps => ({
  fs: nodeFileSystem,
  clock: systemClock,
  ids: randomIds,
  cwd: process.cwd(),
  home: homedir(),
  env: process.env,
  readStdin,
  metaschema: shippedMetaschema(),
  skill: shippedSkill(),
  version: packageVersion()
})
