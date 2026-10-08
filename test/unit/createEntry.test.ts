import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadConfig } from '../../src/app/config.ts'
import { createEntry } from '../../src/app/createEntry.ts'
import { testDeps } from '../helpers/memory.ts'

const config = `
format: md
schema:
  log:
    x-location: "log/\${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"
    description: raw messages, one per entry
    type: object
    additionalProperties: false
    required: [kind, content]
    properties:
      kind:
        type: string
        description: kind
        enum: [draft, final]
        default: final
      content:
        type: string
        description: body
        x-content: true
  person:
    x-location: "people/\${name}.md"
    description: one card per person
    type: object
    additionalProperties: false
    required: [title, content]
    properties:
      title:
        type: string
        description: job title
        minLength: 1
      content:
        type: string
        description: card
        x-content: true
        default: |
          # Title

          ## Sections
`

const files = { '/project/mint.yaml': config }

describe('createEntry', () => {
  it('names the file from the location', () => {
    const deps = testDeps(files)
    const created = createEntry(deps, loadConfig(deps), { entity: 'log', given: { kind: 'final', content: 'x' } })
    assert.equal(created.path, '/project/log/20260928T173045123Z.md')
  })

  it('fills placeholders from the params', () => {
    const deps = testDeps(files)
    const created = createEntry(deps, loadConfig(deps), {
      entity: 'person',
      given: { title: 'Dev', content: 'the body' },
      params: { name: 'someone' }
    })
    assert.equal(created.path, '/project/people/someone.md')
  })

  it('writes what it says it wrote', () => {
    const deps = testDeps(files)
    const config = loadConfig(deps)
    const created = createEntry(deps, config, { entity: 'log', given: { kind: 'draft', content: 'the body' } })
    assert.equal(deps.fs.files.get(created.path), created.text)
    assert.match(created.text, /^---\nkind: draft\n---\n\nthe body\n$/)
  })

  it('writes nothing on a dry run', () => {
    const deps = testDeps(files)
    const created = createEntry(deps, loadConfig(deps), {
      entity: 'log',
      given: { kind: 'final', content: 'x' },
      dryRun: true
    })
    assert.ok(!deps.fs.files.has(created.path))
    assert.ok(created.text.length > 0)
  })

  it('refuses to overwrite a named entry', () => {
    const deps = testDeps({ ...files, '/project/people/taken.md': 'already here' })
    const config = loadConfig(deps)
    assert.throws(
      () => createEntry(deps, config, { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'taken' } }),
      /already exists/
    )
  })

  it('steps over a generated name that is taken', () => {
    const deps = testDeps({ ...files, '/project/log/20260928T173045123Z.md': 'taken' })
    let tick = 0
    deps.clock.now = () => new Date(Date.UTC(2026, 8, 28, 17, 30, 45, 123 + tick++))
    const created = createEntry(deps, loadConfig(deps), { entity: 'log', given: { kind: 'final', content: 'x' } })
    assert.equal(created.path, '/project/log/20260928T173045124Z.md')
  })

  it('reaches outside the config directory when the location says so', () => {
    const elsewhere = config.replace('x-location: "people/${name}.md"', 'x-location: "../elsewhere/${name}.md"')
    const deps = testDeps({ '/project/mint.yaml': elsewhere })
    const created = createEntry(deps, loadConfig(deps), {
      entity: 'person',
      given: { title: 'Dev', content: 'the body' },
      params: { name: 'someone' }
    })
    assert.equal(created.path, '/elsewhere/someone.md')
  })

  it('takes an absolute location as it is', () => {
    const absolute = config.replace('x-location: "people/${name}.md"', 'x-location: "/cards/${name}.md"')
    const deps = testDeps({ '/project/mint.yaml': absolute })
    const created = createEntry(deps, loadConfig(deps), {
      entity: 'person',
      given: { title: 'Dev', content: 'the body' },
      params: { name: 'someone' }
    })
    assert.equal(created.path, '/cards/someone.md')
  })

  it('checks against the schema before writing anything', () => {
    const deps = testDeps(files)
    const config = loadConfig(deps)
    assert.throws(() => createEntry(deps, config, { entity: 'log', given: { kind: 'unlisted', content: 'x' } }),
      /not one of draft \| final/)
    assert.equal(deps.fs.files.size, 1)
  })

  it('refuses an entity that is not in the config', () => {
    const deps = testDeps(files)
    assert.throws(() => createEntry(deps, loadConfig(deps), { entity: 'ghost', given: {} }),
      /no schema for "ghost" — have log, person/)
  })
})

describe('loadConfig', () => {
  it('reads format and entities', () => {
    const config = loadConfig(testDeps(files))
    assert.equal(config.format, 'md')
    assert.deepEqual(Object.keys(config.schema), ['log', 'person'])
    assert.equal(config.root, '/project')
    assert.equal(config.file, '/project/mint.yaml')
  })

  it('takes the config named on the command line first', () => {
    const deps = testDeps({ ...files, '/elsewhere/mint.yaml': config })
    deps.config = '/elsewhere/mint.yaml'
    assert.equal(loadConfig(deps).file, '/elsewhere/mint.yaml')
  })

  it('then the directory MINT_DIR names', () => {
    const deps = testDeps({ ...files, '/elsewhere/mint.yaml': config })
    deps.env = { MINT_DIR: '/elsewhere' }
    assert.equal(loadConfig(deps).file, '/elsewhere/mint.yaml')
  })

  it('then the working directory', () => {
    assert.equal(loadConfig(testDeps(files)).file, '/project/mint.yaml')
  })

  it('then the home directory', () => {
    const deps = testDeps({ '/home/.mint/mint.yaml': config })
    assert.equal(loadConfig(deps).file, '/home/.mint/mint.yaml')
    assert.equal(loadConfig(deps).root, '/home/.mint')
  })

  it('looks nowhere else, and says where it looked', () => {
    const deps = testDeps({ '/elsewhere/mint.yaml': config })
    assert.throws(() => loadConfig(deps), /no config found — looked in \/project\/mint.yaml/)
  })
})
