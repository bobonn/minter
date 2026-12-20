import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const WORKFLOWS = join(ROOT, '.github/workflows')

interface Step { uses?: string, with?: Record<string, unknown> }
interface Workflow { jobs: Record<string, { steps?: Step[] }> }

const read = (file: string): Workflow => parse(readFileSync(join(WORKFLOWS, file), 'utf8')) as Workflow
const steps = (workflow: Workflow): Step[] => Object.values(workflow.jobs).flatMap((job) => job.steps ?? [])

describe('workflows', () => {
  for (const file of readdirSync(WORKFLOWS).filter((name) => name.endsWith('.yml'))) {
    it(`${file} runs each action of another repository at a commit, which no one can move`, () => {
      const remote = steps(read(file)).map((step) => step.uses).filter((uses) => uses !== undefined && !uses.startsWith('./'))
      assert.ok(remote.length > 0)
      for (const uses of remote) assert.match(uses!, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/)
    })
  }

  it('restores no cache in the release, where a job can push and publish', () => {
    const nodes = steps(read('release.yml')).filter((step) => step.uses?.startsWith('actions/setup-node@'))
    assert.ok(nodes.length > 0)
    for (const step of nodes) assert.equal(step.with?.['package-manager-cache'], false)
  })

  it('has Dependabot raise those commits', () => {
    const config = parse(readFileSync(join(ROOT, '.github/dependabot.yml'), 'utf8')) as { updates: Array<{ 'package-ecosystem': string }> }
    assert.ok(config.updates.some((update) => update['package-ecosystem'] === 'github-actions'))
  })
})
