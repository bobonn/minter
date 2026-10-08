import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const BIN = resolve(dirname(fileURLToPath(import.meta.url)), '../../mint.ts')

/** process.env, minus MINT_DIR: a developer's own shell can have it set, and config.ts
 *  looks nowhere else once it is, which would make these tests find whatever it points to. */
const { MINT_DIR: _unused, ...ENV } = process.env

const CONFIG = `
format: md

schema:
  log:
    x-location: "log/\${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"
    description: what a log entry is
    type: object
    additionalProperties: false
    required: [kind, captured, content]
    properties:
      kind:
        type: string
        description: which kind it is
        enum: [draft, final]
        default: final
      captured:
        type: string
        description: when it was filed
        default: "\${now:YYYY-MM-DD}"
        minLength: 1
      content:
        type: string
        description: the entry itself
        x-content: true

  person:
    x-location: "people/\${name}.md"
    description: what a person card is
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
        default: |
          # Title

          ## Sections
`

let project: string

interface Run { stdout: string, stderr: string, code: number }

/** The real binary, in a real directory, exactly as a person or an agent would call it. */
async function mint (args: string[], stdin?: string): Promise<Run> {
  const child = exec(BIN, ['--config', join(project, 'mint.yaml'), ...args], { env: ENV })
  if (stdin !== undefined) { child.child.stdin?.end(stdin) } else { child.child.stdin?.end() }
  try {
    const { stdout, stderr } = await child
    return { stdout, stderr, code: 0 }
  } catch (error) {
    const failed = error as { stdout?: string, stderr?: string, code?: number }
    return { stdout: failed.stdout ?? '', stderr: failed.stderr ?? '', code: failed.code ?? 1 }
  }
}

before(() => {
  project = mkdtempSync(join(tmpdir(), 'mint-e2e-'))
  writeFileSync(join(project, 'mint.yaml'), CONFIG)
})

after(() => { rmSync(project, { recursive: true, force: true }) })

describe('mint, end to end', () => {
  it('lists its commands', async () => {
    const { stdout, code } = await mint([])
    assert.equal(code, 0)
    assert.match(stdout, /new\s+create a new entry/)
  })

  it('validates its own config', async () => {
    const { stdout, code } = await mint(['schema', 'validate'])
    assert.equal(code, 0)
    assert.match(stdout, /mint\.yaml: valid — format md, 2 entities/)
  })

  it('writes a real file, with the defaults filled in', async () => {
    const { stdout, code } = await mint(['new', 'log', 'the first entry'])
    assert.equal(code, 0)
    const path = stdout.trim()
    const text = readFileSync(path, 'utf8')
    assert.match(text, /^---\nkind: final\ncaptured: \d{4}-\d{2}-\d{2}\n---\n\nthe first entry\n$/)
    assert.match(path, /log\/\d{8}T\d{9}Z\.md$/)
  })

  it('names a file from the location and takes the body from stdin', async () => {
    const { stdout, code } = await mint(['new', 'person', '--name', 'someone', '--title', 'Dev'], 'the body from stdin')
    assert.equal(code, 0)
    assert.equal(stdout.trim(), join(project, 'people/someone.md'))
    assert.match(readFileSync(stdout.trim(), 'utf8'), /the body from stdin/)
  })

  it('falls back to the default written in the schema', async () => {
    const { stdout } = await mint(['new', 'person', '--name', 'other', '--title', 'Dev'])
    assert.match(readFileSync(stdout.trim(), 'utf8'), /# Title\n\n## Sections/)
  })

  it('refuses to overwrite and says so, with code 1', async () => {
    const { stderr, code } = await mint(['new', 'person', '--name', 'someone', '--title', 'Dev'], 'again')
    assert.equal(code, 1)
    assert.match(stderr, /already exists/)
  })

  it('writes nothing on a dry run', async () => {
    const before = readdirSync(join(project, 'log')).length
    const { stdout, code } = await mint(['new', 'log', 'should not be saved', '--dry-run'])
    assert.equal(code, 0)
    assert.match(stdout, /should not be saved/)
    assert.equal(readdirSync(join(project, 'log')).length, before)
  })

  it('validates everything it wrote', async () => {
    const { stdout, code } = await mint(['validate'])
    assert.equal(code, 0)
    assert.match(stdout, /log, person: \d+ entries, all valid/)
  })

  it('finds a broken entry, names it and exits 1', async () => {
    const broken = join(project, 'log/20260101T000000000Z.md')
    writeFileSync(broken, '---\nkind: unlisted\ncaptured: 2026-01-01\n---\n')
    const { stderr, code } = await mint(['validate', 'log'])
    assert.equal(code, 1)
    assert.match(stderr, /20260101T000000000Z\.md: "kind": not one of draft \| final/)
    rmSync(broken)
  })

  it('ignores files the location could not have named', async () => {
    writeFileSync(join(project, 'log/README.md'), '# Log\n')
    writeFileSync(join(project, 'log/_template.md'), '---\nsource:\n---\n')
    const { code } = await mint(['validate', 'log'])
    assert.equal(code, 0)
  })

  it('answers agents with JSON and a status code', async () => {
    const { stdout } = await mint(['new', 'log', 'for an agent', '--json'])
    const payload = JSON.parse(stdout) as { entity: string, path: string, fields: Record<string, string> }
    assert.equal(payload.entity, 'log')
    assert.equal(payload.fields.kind, 'final')
    assert.ok(readFileSync(payload.path, 'utf8').includes('for an agent'))
  })

  it('explains an entity through help', async () => {
    const { stdout } = await mint(['help', 'person'])
    assert.match(stdout, /--name\s+part of the location \(required\)/)
  })

  it('exits 1 on a command it does not know', async () => {
    const { stderr, code } = await mint(['nonsense'])
    assert.equal(code, 1)
    assert.match(stderr, /no such command "nonsense"/)
  })

  it('finds the config in the working directory', async () => {
    const { stdout } = await exec(BIN, ['schema', 'validate'], { env: ENV, cwd: project })
    assert.match(stdout, /mint\.yaml: valid/)
  })

  it('takes the config from MINT_DIR', async () => {
    const { stdout } = await exec(BIN, ['schema', 'validate'],
      { env: { ...ENV, MINT_DIR: project }, cwd: tmpdir() })
    assert.match(stdout, /mint\.yaml: valid/)
  })

  it('says where it looked when there is no config', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'mint-empty-'))
    const { stderr, code } = await exec(BIN, ['validate'], { env: { ...ENV, HOME: empty }, cwd: empty })
      .then(() => ({ stderr: '', code: 0 }))
      .catch((error: { stderr?: string, code?: number }) => ({ stderr: error.stderr ?? '', code: error.code ?? 1 }))
    rmSync(empty, { recursive: true, force: true })
    assert.equal(code, 1)
    assert.match(stderr, /no config found — looked in .*mint\.yaml/)
  })
})
