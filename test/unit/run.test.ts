import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { run } from '../../src/cli/run.ts'
import { testDeps, type TestDeps } from '../helpers/memory.ts'

const metaschema = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../schemas/config.schema.json'), 'utf8'
)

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
        default: final
      content:
        type: string
        description: the entry itself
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
        description: the card
        x-content: true
`

const deps = (stdin = '', extra: Record<string, string> = {}): TestDeps => testDeps({
  '/project/mint.yaml': config,
  '/cli/schemas/config.schema.json': metaschema,
  ...extra
}, stdin)

describe('mint (no command)', () => {
  it('lists the commands', async () => {
    const result = await run([], deps())
    assert.equal(result.code, 0)
    assert.match(result.out.join('\n'), /mint <command>[\s\S]*new[\s\S]*validate[\s\S]*schema[\s\S]*help/)
  })

  it('fails on a command that does not exist', async () => {
    const result = await run(['nonsense'], deps())
    assert.equal(result.code, 1)
    assert.match(result.err.join('\n'), /no such command "nonsense"/)
    assert.match(result.out.join('\n'), /mint <command>/)
  })
})

describe('mint new', () => {
  it('writes an entry and prints its path', async () => {
    const context = deps()
    const result = await run(['new', 'log', 'the body of the entry'], context)
    assert.equal(result.code, 0)
    assert.deepEqual(result.out, ['/project/log/20260928T173045123Z.md'])
    assert.match(context.fs.files.get(result.out[0]!)!, /^---\nkind: final\n---\n\nthe body of the entry\n$/)
  })

  it('takes the body from stdin when there is no argument', async () => {
    const context = deps('from stdin\n')
    const result = await run(['new', 'log'], context)
    assert.match(context.fs.files.get(result.out[0]!)!, /from stdin/)
  })

  it('fills a location placeholder from its option', async () => {
    const context = deps()
    const result = await run(['new', 'person', '--name', 'someone', '--title', 'Dev', 'the body'], context)
    assert.deepEqual(result.out, ['/project/people/someone.md'])
  })

  it('refuses when the location has nothing to fill it', async () => {
    const result = await run(['new', 'person', '--title', 'Dev', 'the body'], deps())
    assert.equal(result.code, 1)
    assert.match(result.err.join(''), /missing --name, the location needs it/)
  })

  it('refuses a value the schema does not allow', async () => {
    const context = deps()
    const result = await run(['new', 'log', '--kind', 'unlisted', 'the body'], context)
    assert.equal(result.code, 1)
    assert.match(result.err.join(''), /not one of draft \| final/)
    assert.equal(context.fs.files.size, 2)
  })

  it('prints without writing on a dry run', async () => {
    const context = deps()
    const result = await run(['new', 'log', 'the body', '--dry-run'], context)
    assert.equal(result.code, 0)
    assert.equal(context.fs.files.size, 2)
    assert.match(result.out.join(''), /kind: final/)
  })

  it('answers machines with JSON', async () => {
    const result = await run(['new', 'log', 'the body', '--json', '--dry-run'], deps())
    const payload = JSON.parse(result.out[0]!) as { entity: string, dryRun: boolean }
    assert.equal(payload.entity, 'log')
    assert.equal(payload.dryRun, true)
  })

  it('lists the entities when asked for none', async () => {
    const result = await run(['new'], deps())
    assert.match(result.out.join(''), /one of: log, person/)
  })
})

describe('mint validate', () => {
  it('reports a clean set', async () => {
    const context = deps('', { '/project/log/20260928T173045123Z.md': '---\nkind: draft\n---\n\nthe body\n' })
    const result = await run(['validate'], context)
    assert.equal(result.code, 0)
    assert.deepEqual(result.out, ['log, person: 1 entry, all valid'])
  })

  it('exits 1 and names the file when something is off', async () => {
    const context = deps('', { '/project/log/20260928T173045123Z.md': '---\nkind: unlisted\n---\n' })
    const result = await run(['validate'], context)
    assert.equal(result.code, 1)
    assert.match(result.err[0]!, /20260928T173045123Z\.md: "kind": not one of/)
    assert.match(result.err.at(-1)!, /1 problem/)
  })

  it('checks one entity when named', async () => {
    const context = deps('', { '/project/log/20260928T173045123Z.md': '---\nkind: draft\n---\n' })
    const result = await run(['validate', 'log'], context)
    assert.deepEqual(result.out, ['log: 1 entry, all valid'])
  })
})

describe('mint schema', () => {
  it('prints the schema of an entity', async () => {
    const result = await run(['schema', 'log'], deps())
    assert.match(result.out.join(''), /^log:\n {2}x-location:/)
  })

  it('prints its fields as JSON', async () => {
    const result = await run(['schema', 'log', '--json'], deps())
    const fields = JSON.parse(result.out[0]!) as Array<{ name: string }>
    assert.deepEqual(fields.map((field) => field.name), ['kind', 'content'])
  })

  it('validates the config', async () => {
    const result = await run(['schema', 'validate'], deps())
    assert.equal(result.code, 0)
    assert.match(result.out[0]!, /mint\.yaml: valid — format md, 2 entities/)
  })

  it('refuses an entity that is not there', async () => {
    const result = await run(['schema', 'ghost'], deps())
    assert.equal(result.code, 1)
    assert.match(result.err.join(''), /no schema for "ghost" — have log, person/)
  })
})

describe('mint help', () => {
  it('explains a command', async () => {
    const result = await run(['help', 'new'], deps())
    assert.match(result.out.join(''), /mint new <entity> <content>/)
  })

  it('explains an entity, with the options its location needs', async () => {
    const result = await run(['help', 'person'], deps())
    const text = result.out.join('')
    assert.match(text, /--title\s+job title \(required\)/)
    assert.match(text, /--name\s+part of the location \(required\)/)
  })

  it('opens with what the entity is for', async () => {
    const result = await run(['help', 'person'], deps())
    assert.match(result.out.join(''), /^person\n\none card per person\n\nfields\n/)
  })

  it('marks the body as the default argument', async () => {
    const result = await run(['help', 'log'], deps())
    assert.match(result.out.join(''), /--content\s+the entry itself \(default argument\)/)
  })
})
