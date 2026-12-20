import { dirname } from 'node:path'
import type { Clock, Deps, FileSystem, Ids } from '../../src/app/ports.ts'

/**
 * A file system that lives in a Map: no disk, no cleanup, no order dependence. `links` holds the
 * symbolic links, each path to where it points: reading, writing and asking whether a path exists
 * go through them as they do on disk, and `link` is what tells one apart.
 */
export function memoryFileSystem (
  files: Record<string, string> = {},
  links: Record<string, string> = {}
): FileSystem & { files: Map<string, string>, links: Map<string, string> } {
  const store = new Map(Object.entries(files))
  const linked = new Map(Object.entries(links))
  const follow = (path: string): string => {
    for (const [from, to] of linked) {
      if (path === from) return follow(to)
      if (path.startsWith(`${from}/`)) return follow(to + path.slice(from.length))
    }
    return path
  }
  const directories = (): Set<string> => {
    const dirs = new Set<string>()
    for (const path of [...store.keys(), ...linked.keys()]) {
      for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) dirs.add(dir)
    }
    return dirs
  }

  return {
    files: store,
    links: linked,
    exists: (path) => store.has(follow(path)) || directories().has(follow(path)),
    read (path) {
      const text = store.get(follow(path))
      if (text === undefined) throw new Error(`ENOENT: ${path}`)
      return text
    },
    write (path, text) { store.set(follow(path), text) },
    mkdir () { /* directories exist by virtue of their files */ },
    link: (path) => linked.get(path),
    folder: (path) => directories().has(follow(path)),
    real: (path) => follow(path),
    list (dir) {
      const real = follow(dir)
      const seen = new Map<string, boolean>()
      for (const path of [...store.keys(), ...linked.keys()]) {
        if (!path.startsWith(`${real}/`)) continue
        const rest = path.slice(real.length + 1)
        const cut = rest.indexOf('/')
        // A link is listed as a link, as the disk lists one, whatever it points to.
        if (cut >= 0) seen.set(rest.slice(0, cut), true)
        else seen.set(rest, !linked.has(path) && directories().has(path))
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
  fs: FileSystem & { files: Map<string, string>, links: Map<string, string> }
}

/** Deps wired to memory, with a config already in place at /project. */
export function testDeps (files: Record<string, string>, stdin = '', links: Record<string, string> = {}): TestDeps {
  const fs = memoryFileSystem(files, links)
  return {
    fs,
    clock: fixedClock(),
    ids: countingIds(),
    cwd: '/project',
    home: '/home',
    env: {},
    readStdin: async () => stdin,
    metaschema: '/cli/schemas/config.schema.json',
    skill: '/cli/skill/SKILL.md',
    version: '0.0.0-test'
  }
}
