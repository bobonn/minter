import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Clock, Deps, FileSystem, Ids } from '../app/ports.ts'

export const nodeFileSystem: FileSystem = {
  exists: (path) => existsSync(path),
  read: (path) => readFileSync(path, 'utf8'),
  write: (path, text) => { writeFileSync(path, text) },
  mkdir: (path) => { mkdirSync(path, { recursive: true }) },
  list: (dir) => readdirSync(dir, { withFileTypes: true })
    .map((item) => ({ name: item.name, directory: item.isDirectory() }))
}

export const systemClock: Clock = { now: () => new Date() }
export const randomIds: Ids = { uuid: () => randomUUID() }

const shipped = (path: string): string => resolve(dirname(fileURLToPath(import.meta.url)), '../..', path)

/** The metaschema and the skill ship with the CLI, so they are found relative to this file. */
export const shippedMetaschema = (): string => shipped('schemas/config.schema.json')
export const shippedSkill = (): string => shipped('skill/SKILL.md')

async function readStdin (): Promise<string> {
  if (process.stdin.isTTY) return ''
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
  skill: shippedSkill()
})
