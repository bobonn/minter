import { dirname } from 'node:path'
import type { Clock, Deps, FileSystem, Ids } from '../../src/app/ports.ts'

/** A file system that lives in a Map: no disk, no cleanup, no order dependence. */
export function memoryFileSystem (files: Record<string, string> = {}): FileSystem & { files: Map<string, string> } {
  const store = new Map(Object.entries(files))
  const directories = (): Set<string> => {
    const dirs = new Set<string>()
    for (const path of store.keys()) {
      for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) dirs.add(dir)
    }
    return dirs
  }

  return {
    files: store,
    exists: (path) => store.has(path) || directories().has(path),
    read (path) {
      const text = store.get(path)
      if (text === undefined) throw new Error(`ENOENT: ${path}`)
      return text
    },
    write (path, text) { store.set(path, text) },
    mkdir () { /* directories exist by virtue of their files */ },
    list (dir) {
      const seen = new Map<string, boolean>()
      for (const path of store.keys()) {
        if (!path.startsWith(`${dir}/`)) continue
        const rest = path.slice(dir.length + 1)
        const cut = rest.indexOf('/')
        if (cut < 0) seen.set(rest, false)
        else seen.set(rest.slice(0, cut), true)
      }
      return [...seen].map(([name, directory]) => ({ name, directory }))
    }
  }
}

export const fixedClock = (iso = '2026-09-28T17:30:45.123Z'): Clock => ({ now: () => new Date(iso) })

export const countingIds = (): Ids => {
  let n = 0
  return { uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` }
}

export interface TestDeps extends Deps {
  fs: FileSystem & { files: Map<string, string> }
}

/** Deps wired to memory, with a config already in place at /project. */
export function testDeps (files: Record<string, string>, stdin = ''): TestDeps {
  const fs = memoryFileSystem(files)
  return {
    fs,
    clock: fixedClock(),
    ids: countingIds(),
    cwd: '/project',
    home: '/home',
    env: {},
    readStdin: async () => stdin,
    metaschema: '/cli/schemas/config.schema.json',
    skill: '/cli/skill/SKILL.md'
  }
}
