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
    '/project/minter.yaml': config,
    '/cli/schemas/config.schema.json': metaschema,
    ...extra
  })
  return validateConfig(deps, loadConfig(deps)).map(({ at, problem }) => `${at}: ${problem}`)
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

  it('accepts a default that is a number or a boolean', () => {
    assert.deepEqual(check(sound.replace('    properties:\n', `    properties:
      priority:
        type: integer
        description: how urgent
        default: 2
      done:
        type: boolean
        description: finished
        default: false
`)), [])
  })

  it('catches a default of another type than its field', () => {
    const problems = check(sound.replace('    properties:\n', `    properties:
      priority:
        type: integer
        description: how urgent
        default: high
      estimate:
        type: number
        description: hours
        default: true
      done:
        type: boolean
        description: finished
        default: "no"
      code:
        type: string
        description: a code
        default: 01
      share:
        type: integer
        description: a whole number
        default: 1.5
`))
    assert.deepEqual(problems, [
      'schema.log.properties.priority.default: "high" is not an integer',
      'schema.log.properties.estimate.default: true is not a number',
      'schema.log.properties.done.default: "no" is not true or false',
      'schema.log.properties.code.default: 1 is not text — put the value in quotes',
      'schema.log.properties.share.default: 1.5 is not an integer'
    ])
  })

  it('accepts a list for the default of a list', () => {
    assert.deepEqual(check(sound.replace('    properties:\n', `    properties:
      tags:
        type: array
        items: { type: string }
        description: labels
        default: [inbox, "\${now:YYYY}"]
      sizes:
        type: array
        items: { type: integer }
        description: whole numbers
        default: [1, 2]
`)), [])
  })

  it('catches one value for the default of a list, a list for one value, and an item that does not fit', () => {
    const problems = check(sound.replace('    properties:\n', `    properties:
      tags:
        type: array
        items: { type: string }
        description: labels
        default: inbox
      kind:
        type: string
        description: one kind
        default: [draft]
      sizes:
        type: array
        items: { type: integer }
        description: whole numbers
        default: [1, big]
      stages:
        type: array
        items: { type: string, enum: [todo, done] }
        description: stages
        default: [todo, later]
      dates:
        type: array
        items: { type: string }
        description: days
        default: ["\${tomorrow}"]
`))
    assert.deepEqual(problems, [
      'schema.log.properties.tags.default: "inbox" is not a list — write it in brackets: [inbox]',
      'schema.log.properties.kind.default: ["draft"] is a list, and the field holds one value',
      'schema.log.properties.sizes.default: "big" is not an integer',
      'schema.log.properties.stages.default: "later" is not one of todo | done',
      'schema.log.properties.dates.default: unknown template "${tomorrow}" — have now, uuid'
    ])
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

  it('says where each problem is apart from what it is', () => {
    const deps = testDeps({
      '/project/minter.yaml': sound.replace('format: md', 'format: json'),
      '/cli/schemas/config.schema.json': metaschema
    })
    assert.deepEqual(validateConfig(deps, loadConfig(deps)), [{ at: 'format', problem: 'unknown "json" — have md' }])
  })

  it('places a problem of an entity schema inside that entity', () => {
    const problems = check(sound.replace('        description: body\n', '        description: body\n        minLength: many\n'))
    assert.ok(problems.some((line) => line.startsWith('schema.log.properties.content.minLength: ')), problems.join('\n'))
  })

  it('catches a template no source answers', () => {
    const problems = check(sound.replace('        x-content: true', '        default: "${tomorrow}"'))
    assert.ok(problems.some((line) => line.includes('unknown template "${tomorrow}"')))
  })

  it('accepts a multiline default written in place', () => {
    const skeleton = ['        default: |', '          # Title', '', '          ## Sections'].join('\n')
    assert.deepEqual(check(sound.replace('        x-content: true', skeleton)), [])
  })

  it('names a name in braces that lacks the $ of a placeholder', () => {
    assert.deepEqual(check(sound.replace('x-location: "log/\${now:YYYYMMDD}.md"', 'x-location: "log/{slug}/{{day}}-\${uuid}.md"')), [
      'schema.log.x-location: {slug} is not a placeholder — write ${slug}',
      'schema.log.x-location: {day} is not a placeholder — write ${day}'
    ])
  })

  it('names a location the format does not keep entries at', () => {
    assert.deepEqual(check(sound.replace('x-location: "log/\${now:YYYYMMDD}.md"', 'x-location: "../../.zshenv"')), [
      'schema.log.x-location: "../../.zshenv" does not end in .md — format md keeps each entry in a .md file'
    ])
  })

  it('names a location that leads out of the folder of minter.yaml', () => {
    assert.deepEqual(check(sound.replace('x-location: "log/\${now:YYYYMMDD}.md"', 'x-location: "../notes/\${uuid}.md"')), [
      'schema.log.x-location: "../notes/${uuid}.md" leads out of the folder of minter.yaml — format md keeps each entry in that folder or below'
    ])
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

  it('names a type it does not know in one line, with the closest type', () => {
    assert.deepEqual(check(sound.replace('        type: string', '        type: strin')), [
      'schema.log.properties.content.type: "strin" is not a type — did you mean string?'
    ])
    assert.deepEqual(check(sound.replace('        type: string', '        type: [text, "null"]')), [
      'schema.log.properties.content.type: "text" is not a type — have array, boolean, integer, null, number, object, string'
    ])
  })

  it('names in one line a value a keyword does not take', () => {
    assert.deepEqual(check(sound.replace('        type: string', '        type: array\n        items: 5')), [
      'schema.log.properties.content.items: 5 is not what items takes'
    ])
  })

  it('names a field a requirement or a condition names but the entity does not declare', () => {
    const config = sound.replace('    type: object\n', `    type: object
    required: [title, content]
    if: { required: [kind], properties: { kind: { const: draft } } }
    then: { required: [content] }
    allOf:
      - if: { properties: { content: { const: "" } } }
        then: { required: [url] }
        else: { properties: { stamp: { type: string } } }
`)
    assert.deepEqual(check(config), [
      'schema.log.required: "title" is not a field — have content',
      'schema.log.if.required: "kind" is not a field — have content',
      'schema.log.if.properties: "kind" is not a field — have content',
      'schema.log.allOf.0.then.required: "url" is not a field — have content',
      'schema.log.allOf.0.else.properties: "stamp" is not a field — have content'
    ])
  })
})
