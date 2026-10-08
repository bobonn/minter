import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { loadConfig } from '../../src/app/config.ts'
import { validateConfig } from '../../src/app/validateConfig.ts'
import { testDeps } from '../helpers/memory.ts'

/** The metaschema ships with the CLI, so tests check against the real one. */
const metaschema = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../schemas/config.schema.json'), 'utf8'
)

const check = (config: string, extra: Record<string, string> = {}): string[] => {
  const deps = testDeps({
    '/project/mint.yaml': config,
    '/cli/schemas/config.schema.json': metaschema,
    ...extra
  })
  return validateConfig(deps, loadConfig(deps))
}

const sound = `
format: md
schema:
  log:
    x-location: "log/\${now:YYYYMMDD}.md"
    description: what a log entry is
    type: object
    properties:
      content:
        type: string
        description: body
        x-content: true
`

describe('validateConfig', () => {
  it('says nothing about a sound config', () => {
    assert.deepEqual(check(sound), [])
  })

  it('names a format no storage answers', () => {
    const problems = check(sound.replace('format: md', 'format: json'))
    assert.ok(problems.some((line) => line === 'format: unknown "json" — have md'))
  })

  it('requires a location', () => {
    const problems = check(sound.replace('    x-location: "log/${now:YYYYMMDD}.md"\n', ''))
    assert.ok(problems.some((line) => line.includes("must have required property 'x-location'")))
  })

  it('requires a description of the entity itself', () => {
    const problems = check(sound.replace('    description: what a log entry is\n', ''))
    assert.ok(problems.some((line) => line.includes("must have required property 'description'")))
  })

  it('requires a description on every field', () => {
    const problems = check(sound.replace('        description: body\n', ''))
    assert.ok(problems.some((line) => line.includes("must have required property 'description'")))
  })

  it('requires at least one property', () => {
    const problems = check(`
format: md
schema:
  empty:
    x-location: empty
    description: an entity with nothing in it
    type: object
    properties: {}
`)
    assert.ok(problems.some((line) => line.includes('fewer than 1 properties')))
  })

  it('catches a default that is not one of its own values', () => {
    const problems = check(`
format: md
schema:
  log:
    x-location: "log/\${now:YYYYMMDD}.md"
    description: what a log entry is
    type: object
    properties:
      kind:
        type: string
        description: which kind it is
        enum: [draft, final]
        default: unlisted
`)
    assert.deepEqual(problems, ['schema.log.properties.kind.default: "unlisted" is not one of draft | final'])
  })

  it('catches a template no source answers', () => {
    const problems = check(sound.replace('        x-content: true', '        default: "${tomorrow}"'))
    assert.ok(problems.some((line) => line.includes('unknown template "${tomorrow}"')))
  })

  it('accepts a multiline default written in place', () => {
    const skeleton = ['        default: |', '          # Title', '', '          ## Sections'].join('\n')
    assert.deepEqual(check(sound.replace('        x-content: true', skeleton)), [])
  })

  it('allows only one body field', () => {
    const problems = check(`
format: md
schema:
  log:
    x-location: "log/\${now:YYYYMMDD}.md"
    description: what a log entry is
    type: object
    properties:
      one:
        type: string
        description: first
        x-content: true
      two:
        type: string
        description: second
        x-content: true
`)
    assert.deepEqual(problems, ['schema.log: more than one x-content property: one, two'])
  })
})
