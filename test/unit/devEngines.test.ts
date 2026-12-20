import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

interface Failure { isError: boolean }
interface Checks {
  checkDevEngines: (wanted: unknown, current: unknown) => Failure[]
  currentEnv: { devEngines: (env: { nodeVersion: string, npmVersion: string }) => unknown }
}

// npm compares devEngines with the Node it runs on. Its own checker, handed another version, says what npm would do there.
const npm = process.env.npm_execpath ?? execFileSync('sh', ['-c', 'command -v npm'], { encoding: 'utf8' }).trim()
const checks = createRequire(realpathSync(npm))('npm-install-checks') as Checks
const { devEngines } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devEngines?: unknown }

const refuses = (node: string): boolean =>
  devEngines !== undefined &&
  checks.checkDevEngines(devEngines, checks.currentEnv.devEngines({ nodeVersion: node, npmVersion: '11.0.0' })).some((failure) => failure.isError)

describe('devEngines', () => {
  it('has npm refuse to install or run scripts here on a Node that warns as it strips types', () => {
    for (const node of ['v22.17.0', 'v23.11.0', 'v24.0.0', 'v24.2.0']) assert.ok(refuses(node), node)
  })

  it('lets npm work here on every Node that strips types without a warning', () => {
    for (const node of ['v22.18.0', 'v22.23.5', 'v24.3.0', 'v26.0.0']) assert.ok(!refuses(node), node)
  })
})
