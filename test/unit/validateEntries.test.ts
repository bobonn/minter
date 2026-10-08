import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadConfig } from '../../src/app/config.ts'
import { entryPaths, validateEntries } from '../../src/app/validateEntries.ts'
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
        description: which kind it is
        enum: [draft, final]
      content:
        type: string
        description: body
        x-content: true
  task:
    x-location: "groups/\${group}/items/\${item}/README.md"
    description: a unit of work
    type: object
    additionalProperties: false
    required: [status, content]
    properties:
      status:
        type: string
        description: state
        minLength: 1
      content:
        type: string
        description: body
        x-content: true
`

const entry = (kind: string): string => `---\nkind: ${kind}\n---\n\nthe body\n`

const files = {
  '/project/mint.yaml': config,
  '/project/log/20260928T173045123Z.md': entry('draft'),
  '/project/log/20260928T173045124Z.md': entry('final'),
  '/project/log/README.md': '# Log\n',
  '/project/log/_template.md': '---\nsource:\n---\n',
  '/project/log/notes.md': entry('draft'),
  '/project/groups/first/items/second/README.md': '---\nstatus: in progress\n---\n\nthe body\n'
}

describe('entryPaths', () => {
  const deps = testDeps(files)
  const loaded = loadConfig(deps)

  it('takes the files the location would have written', () => {
    assert.deepEqual(entryPaths(deps, loaded, 'log'), [
      '/project/log/20260928T173045123Z.md',
      '/project/log/20260928T173045124Z.md'
    ])
  })

  it('ignores a file whose name the location could not produce', () => {
    assert.ok(!entryPaths(deps, loaded, 'log').includes('/project/log/notes.md'))
  })

  it('ignores README and templates, because the location could not have named them', () => {
    const found = entryPaths(deps, loaded, 'log')
    assert.ok(!found.some((path) => path.endsWith('README.md') || path.includes('_template')))
  })

  it('walks into nested locations', () => {
    assert.deepEqual(entryPaths(deps, loaded, 'task'), ['/project/groups/first/items/second/README.md'])
  })

  it('finds entries a location points to outside the config directory', () => {
    const outside = config.replace('x-location: "log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"',
      'x-location: "../vault/log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"')
    const deps = testDeps({
      '/project/mint.yaml': outside,
      '/vault/log/20260928T173045123Z.md': entry('draft')
    })
    assert.deepEqual(entryPaths(deps, loadConfig(deps), 'log'), ['/vault/log/20260928T173045123Z.md'])
  })

  it('is empty when the location does not exist yet', () => {
    const bare = testDeps({ '/project/mint.yaml': config })
    assert.deepEqual(entryPaths(bare, loadConfig(bare), 'log'), [])
  })
})

describe('validateEntries', () => {
  it('counts what it checked and finds nothing wrong', () => {
    const deps = testDeps(files)
    const report = validateEntries(deps, loadConfig(deps))
    assert.equal(report.checked, 3)
    assert.deepEqual(report.problems, [])
  })

  it('checks one entity when asked', () => {
    const deps = testDeps(files)
    assert.equal(validateEntries(deps, loadConfig(deps), 'task').checked, 1)
  })

  it('reports a bad value with its path', () => {
    const broken = { ...files, '/project/log/20260928T173045125Z.md': entry('unlisted') }
    const deps = testDeps(broken)
    const report = validateEntries(deps, loadConfig(deps))
    assert.equal(report.problems.length, 1)
    assert.deepEqual(report.problems[0], {
      entity: 'log',
      path: '/project/log/20260928T173045125Z.md',
      problem: '"kind": not one of draft | final'
    })
  })

  it('ignores the body: it is not frontmatter', () => {
    const empty = { ...files, '/project/log/20260928T173045126Z.md': '---\nkind: draft\n---\n' }
    const deps = testDeps(empty)
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'log').problems, [])
  })

  it('reports a field the schema does not declare', () => {
    const extra = { ...files, '/project/log/20260928T173045127Z.md': '---\nkind: draft\ncolour: red\n---\n' }
    const deps = testDeps(extra)
    const report = validateEntries(deps, loadConfig(deps), 'log')
    assert.deepEqual(report.problems.map((problem) => problem.problem), ['unknown field "colour"'])
  })
})
