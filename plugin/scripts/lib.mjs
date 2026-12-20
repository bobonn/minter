// Shared by the plugin's hooks. Plain JavaScript with no dependencies: it runs from the plugin's
// cache under whatever Node the user has, before minter itself is installed.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Where cloud sessions of a Claude project keep the project's shared files. */
export const PROJECT_FILES = '/mnt/project-files'

/** The minter version this plugin installs: the plugin's own version. */
export const version = () => JSON.parse(readFileSync(join(PLUGIN_ROOT, '.claude-plugin/plugin.json'), 'utf8')).version

export const dataDir = () => process.env.CLAUDE_PLUGIN_DATA || join(homedir(), '.claude', 'plugins', 'data', 'minter-standalone')
export const binDir = () => join(dataDir(), 'node_modules', '.bin')
export const bin = () => join(binDir(), process.platform === 'win32' ? 'minter.cmd' : 'minter')

/** The version of the minter this plugin installed, or null when there is none that runs. */
export function installedVersion () {
  if (!existsSync(bin())) return null
  const run = spawnSync(bin(), ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' })
  return run.status === 0 ? run.stdout.trim() : null
}

/** How long a failed install keeps hooks from calling npm again, so a broken network does not
 *  slow down every edit. */
const RETRY_AFTER_MS = 10 * 60_000

/** Installs minter at the plugin's version unless it is there already. Returns null once it
 *  runs, or the last lines npm printed when it does not. Only called for a minter folder, so a
 *  session that has none never reaches npm. */
export function ensureMinter () {
  const wanted = version()
  if (installedVersion() === wanted) return null
  const failed = join(dataDir(), 'install-failed.txt')
  if (existsSync(failed) && Date.now() - statSync(failed).mtimeMs < RETRY_AFTER_MS) return readFileSync(failed, 'utf8')
  mkdirSync(dataDir(), { recursive: true })
  const run = spawnSync('npm', ['install', '--prefix', dataDir(), '--no-audit', '--no-fund', '--save-exact', '--ignore-scripts', `@bobonn/minter@${wanted}`], {
    encoding: 'utf8', shell: process.platform === 'win32', timeout: 90_000
  })
  if (installedVersion() === wanted) {
    rmSync(failed, { force: true })
    return null
  }
  const said = (run.stderr || run.stdout || String(run.error ?? `npm exited with ${run.status}`)).trim().split('\n').slice(-5).join('\n')
  writeFileSync(failed, said)
  return said
}

/** Runs minter with --json against the config in root; returns the exit code and the parsed answer. */
export function minter (root, args) {
  const config = configIn(root)
  const run = spawnSync(bin(), [...args, '--config', config, '--json'], {
    cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 60_000
  })
  let json
  try { json = JSON.parse(run.stdout) } catch { json = { error: (run.stderr || run.stdout || String(run.error ?? 'no output')).trim() } }
  return { code: run.status, json }
}

const CONFIG_NAMES = ['minter.yaml', 'minter.yml']

const configIn = (dir) => CONFIG_NAMES.map((name) => join(dir, name)).find((path) => existsSync(path))

/** The nearest folder at or above path that holds a minter.yaml, or null. */
export function findRoot (path) {
  let dir = resolve(path)
  for (;;) {
    if (configIn(dir) !== undefined) return dir
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** The minter folders a session works in: MINTER_DIR, the project, the working directory and the
 *  shared files of a Claude project, each with the nearest minter.yaml at or above it. */
export function knownRoots (cwd = process.cwd()) {
  const starts = [process.env.MINTER_DIR, process.env.CLAUDE_PROJECT_DIR, cwd, PROJECT_FILES]
  const roots = starts.filter((start) => start && existsSync(start)).map((start) => findRoot(start)).filter((root) => root !== null)
  return [...new Set(roots)]
}

export const inside = (root, path) => {
  const rel = relative(root, resolve(path))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

export const isConfig = (path) => CONFIG_NAMES.includes(path.split(sep).pop())

/** The entities of root with their locations, as `minter help` gives them. */
export function entities (root) {
  const { code, json } = minter(root, ['help'])
  if (code !== 0) return []
  return (json.entities ?? []).map((name) => ({ name, location: minter(root, ['help', name]).json.location })).filter((entity) => typeof entity.location === 'string')
}

/** A location such as notes/${now:YYYY}/${uuid}.md as a pattern: each ${...} is one name. */
export function locationPattern (location) {
  const parts = location.split(/\$\{[^}]*\}/).map((text) => text.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'))
  return new RegExp(`^${parts.join('[^/\\\\]+')}$`)
}

/** What is wrong in root, as lines a reader can act on; empty when everything is valid. */
export function problems (root, { schema = false } = {}) {
  const lines = []
  if (schema) {
    const { json } = minter(root, ['schema', 'validate'])
    if (json.error) lines.push(`minter.yaml: ${json.error}`)
    for (const problem of json.problems ?? []) lines.push(`minter.yaml: ${typeof problem === 'string' ? problem : JSON.stringify(problem)}`)
    if (lines.length > 0) return lines
  }
  const { code, json } = minter(root, ['validate'])
  if (json.error) return [json.error, ...(json.problems ?? []).map(String)]
  for (const problem of json.problems ?? []) lines.push(`${relative(root, problem.path)}: ${problem.problem}`)
  if (code !== 0 && lines.length === 0) lines.push('minter validate failed without naming a problem')
  return lines
}

export async function readInput () {
  let text = ''
  for await (const chunk of process.stdin) text += chunk
  try { return JSON.parse(text) } catch { return {} }
}
