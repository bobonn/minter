import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const { MINTER_DIR: _unused, ...BASE } = process.env
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  name: string
  dependencies: Record<string, string>
}

const CONFIG = `
format: md
schema:
  note:
    x-location: "notes/\${name}.md"
    description: a note
    type: object
    required: [content]
    properties:
      content:
        type: string
        description: the note itself
        x-content: true
`

/** Whether the checkout has a dist/, and when it was last built: packing must not change either. */
const distState = (): string => {
  const dist = join(ROOT, 'dist')
  return existsSync(dist) ? `built at ${statSync(dist).mtimeMs}` : 'absent'
}
const distBefore = distState()

let work: string
let bin: string
let home: string
let empty: string
let project: string

/**
 * The package as npm publishes it, installed the way a user installs it: from the tarball, into
 * node_modules. Node refuses to strip types under node_modules, so this is where a .ts entry point,
 * or a shipped file left out of the tarball, would show.
 *
 * Packed from a copy of the checkout: `npm pack` runs prepack, which rebuilds dist/, and doing that
 * in the checkout itself would replace a developer's dist/ and race with another test run.
 * Installed offline: the dependencies come from the checkout's node_modules, and the registry is an
 * address nothing answers on, so a test that passes asked the network for nothing.
 */
before(async () => {
  work = realpathSync(mkdtempSync(join(tmpdir(), 'minter-package-')))

  const checkout = join(work, 'checkout')
  const skipped = ['node_modules', '.git', 'dist', '.eval']
  cpSync(ROOT, checkout, { recursive: true, filter: (src) => !skipped.includes(relative(ROOT, src).split(sep)[0] ?? '') })
  symlinkSync(join(ROOT, 'node_modules'), join(checkout, 'node_modules'), 'junction')
  await exec('npm', ['pack', '--silent', '--pack-destination', work], { cwd: checkout, env: BASE })
  const tarball = readdirSync(work).find((name) => name.endsWith('.tgz'))
  assert.ok(tarball, 'npm pack made no tarball')

  const install = join(work, 'install')
  mkdirSync(install)
  writeFileSync(join(install, 'package.json'), '{ "private": true }')
  const dependencies = Object.keys(PACKAGE.dependencies).map((name) => join(ROOT, 'node_modules', name))
  await exec('npm', ['install', '--offline', '--no-audit', '--no-fund', join(work, tarball), ...dependencies], {
    cwd: install,
    env: { ...BASE, npm_config_registry: 'http://127.0.0.1:9/' }
  })
  bin = join(install, 'node_modules', '.bin', 'minter')

  home = join(work, 'home')
  empty = join(work, 'empty')
  project = join(work, 'project')
  for (const dir of [home, empty, project]) mkdirSync(dir)
  writeFileSync(join(project, 'minter.yaml'), CONFIG)
}, { timeout: 180_000 })

after(() => { rmSync(work, { recursive: true, force: true }) })

interface Run { stdout: string, stderr: string, code: number }

/** The installed binary, in a directory of its own, with a home that holds no config. */
async function minter (args: string[], cwd = empty): Promise<Run> {
  try {
    const { stdout, stderr } = await exec(bin, args, { cwd, env: { ...BASE, HOME: home } })
    return { stdout, stderr, code: 0 }
  } catch (error) {
    const failed = error as { stdout?: string, stderr?: string, code?: number }
    return { stdout: failed.stdout ?? '', stderr: failed.stderr ?? '', code: failed.code ?? 1 }
  }
}

describe('minter, as published', () => {
  it('explains itself where there is no config', async () => {
    const { stdout, stderr, code } = await minter(['--help'])
    assert.equal(code, 0, stderr)
    assert.match(stdout, /new\s+create a new entry/)
    assert.match(stdout, /no config here yet/)
  })

  it('prints the version of the package installed', async () => {
    const installed = join(dirname(dirname(bin)), ...PACKAGE.name.split('/'), 'package.json')
    const { version } = JSON.parse(readFileSync(installed, 'utf8')) as { version: string }
    const { stdout, code } = await minter(['--version'])
    assert.equal(code, 0)
    assert.equal(stdout.trim(), version)
  })

  it('installs the skill it ships with, unchanged, where there is no config', async () => {
    const agents = join(work, 'agents')
    mkdirSync(agents)
    const { stdout, stderr, code } = await minter(['skill', 'install', '--agents', 'claude', '--json'], agents)
    assert.equal(code, 0, stderr)
    const path = join(agents, '.claude', 'skills', 'minter', 'SKILL.md')
    assert.deepEqual(JSON.parse(stdout), [{ agent: 'claude', path, outcome: 'installed', dryRun: false }])
    assert.equal(readFileSync(path, 'utf8'), readFileSync(join(ROOT, 'skill', 'SKILL.md'), 'utf8'))
  })

  it('ships the skill alone, without the evals that test it', () => {
    const skill = join(dirname(dirname(bin)), ...PACKAGE.name.split('/'), 'dist', 'skill')
    assert.deepEqual(readdirSync(skill), ['SKILL.md'])
  })

  it('finds the metaschema it ships with, for a config named from elsewhere', async () => {
    const { stdout, stderr, code } = await minter(['--config', join(project, 'minter.yaml'), 'schema', 'validate'])
    assert.equal(code, 0, stderr)
    assert.match(stdout, /valid — format md, 1 entity/)
  })

  it('leaves the checkout as it was: packing builds dist/ in a copy', () => {
    assert.equal(distState(), distBefore)
  })
})
