import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const BIN = resolve(dirname(fileURLToPath(import.meta.url)), '../../minter.ts')

/** process.env, minus MINTER_DIR: a developer's own shell can have it set, and config.ts
 *  looks nowhere else once it is, which would make these tests find whatever it points to. */
const { MINTER_DIR: _unused, ...ENV } = process.env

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
async function minter (args: string[], stdin?: string): Promise<Run> {
  const child = exec(BIN, ['--config', join(project, 'minter.yaml'), ...args], { env: ENV })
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
  project = mkdtempSync(join(tmpdir(), 'minter-e2e-'))
  writeFileSync(join(project, 'minter.yaml'), CONFIG)
})

after(() => { rmSync(project, { recursive: true, force: true }) })

describe('minter, end to end', () => {
  it('lists its commands', async () => {
    const { stdout, code } = await minter([])
    assert.equal(code, 0)
    assert.match(stdout, /new\s+create a new entry/)
  })

  it('validates its own config', async () => {
    const { stdout, code } = await minter(['schema', 'validate'])
    assert.equal(code, 0)
    assert.match(stdout, /minter\.yaml: valid — format md, 2 entities/)
  })

  it('writes a real file, with the defaults filled in', async () => {
    const { stdout, code } = await minter(['new', 'log', 'the first entry'])
    assert.equal(code, 0)
    const path = stdout.trim()
    const text = readFileSync(path, 'utf8')
    assert.match(text, /^---\nkind: final\ncaptured: \d{4}-\d{2}-\d{2}\n---\n\nthe first entry\n$/)
    assert.match(path, /log\/\d{8}T\d{9}Z\.md$/)
  })

  it('names a file from the location and takes the body from stdin, when the body is -', async () => {
    const { stdout, code } = await minter(['new', 'person', '--name', 'someone', '--title', 'Dev', '-'], 'the body from stdin')
    assert.equal(code, 0)
    assert.equal(stdout.trim(), join(project, 'people/someone.md'))
    assert.match(readFileSync(stdout.trim(), 'utf8'), /the body from stdin/)
  })

  it('keeps whole a character that stdin splits between two chunks', async () => {
    const body = '€'.repeat(100000)
    const { stdout, code } = await minter(['new', 'person', '--name', 'euro', '--title', 'Dev', '-'], body)
    assert.equal(code, 0)
    const text = readFileSync(stdout.trim(), 'utf8')
    assert.ok(!text.includes('\uFFFD'), 'no character was broken')
    assert.ok(text.includes(body))
  })

  it('finishes with stdin left open when the body is not -', async () => {
    const child = exec(BIN, ['--config', join(project, 'minter.yaml'), 'new', 'person', '--name', 'open', '--title', 'Dev'],
      { env: ENV, timeout: 5000 })
    const { stdout } = await child
    assert.equal(child.child.stdin?.writableEnded, false)
    assert.equal(stdout.trim(), join(project, 'people/open.md'))
  })

  it('writes all of a long output into a pipe before it exits', async () => {
    const body = 'x'.repeat(300_000)
    const { stdout, code } = await minter(['new', 'log', '-', '--dry-run'], body)
    assert.equal(code, 0)
    assert.ok(stdout.includes(body), `stdout held ${stdout.length} characters`)
  })

  it('falls back to the default written in the schema', async () => {
    const { stdout } = await minter(['new', 'person', '--name', 'other', '--title', 'Dev'])
    assert.match(readFileSync(stdout.trim(), 'utf8'), /# Title\n\n## Sections/)
  })

  it('refuses to overwrite and says so, with code 1', async () => {
    const { stderr, code } = await minter(['new', 'person', '--name', 'someone', '--title', 'Dev'], 'again')
    assert.equal(code, 1)
    assert.match(stderr, /already exists/)
  })

  it('writes nothing on a dry run', async () => {
    const before = readdirSync(join(project, 'log')).length
    const { stdout, code } = await minter(['new', 'log', 'should not be saved', '--dry-run'])
    assert.equal(code, 0)
    assert.match(stdout, /should not be saved/)
    assert.equal(readdirSync(join(project, 'log')).length, before)
  })

  it('validates everything it wrote', async () => {
    const { stdout, code } = await minter(['validate'])
    assert.equal(code, 0)
    assert.match(stdout, /log, person: \d+ entries, all valid/)
  })

  it('finds a broken entry, names it and exits 1', async () => {
    const broken = join(project, 'log/20260101T000000000Z.md')
    writeFileSync(broken, '---\nkind: unlisted\ncaptured: 2026-01-01\n---\n')
    const { stderr, code } = await minter(['validate', 'log'])
    assert.equal(code, 1)
    assert.match(stderr, /20260101T000000000Z\.md: "kind": not one of draft \| final/)
    rmSync(broken)
  })

  it('shows the escape in a file name, and never sends it to the terminal', async () => {
    const broken = join(project, 'people/\u001b[2Jx.md')
    writeFileSync(broken, '---\ntitle:\n---\n\nbody\n')
    const { stderr, code } = await minter(['validate', 'person'])
    rmSync(broken)
    assert.equal(code, 1)
    assert.ok(!stderr.includes('\u001b'), JSON.stringify(stderr))
    assert.match(stderr, /people\/\\u001b\[2Jx\.md: "title": must not be empty/)
  })

  it('ignores files the location could not have named', async () => {
    writeFileSync(join(project, 'log/README.md'), '# Log\n')
    writeFileSync(join(project, 'log/_template.md'), '---\nsource:\n---\n')
    const { code } = await minter(['validate', 'log'])
    assert.equal(code, 0)
  })

  it('answers agents with JSON and a status code', async () => {
    const { stdout } = await minter(['new', 'log', 'for an agent', '--json'])
    const payload = JSON.parse(stdout) as { entity: string, path: string, fields: Record<string, string> }
    assert.equal(payload.entity, 'log')
    assert.equal(payload.fields.kind, 'final')
    assert.ok(readFileSync(payload.path, 'utf8').includes('for an agent'))
  })

  it('explains an entity through help', async () => {
    const { stdout } = await minter(['help', 'person'])
    assert.match(stdout, /--name\s+part of the location \(required\)/)
  })

  it('exits 1 on a command it does not know', async () => {
    const { stderr, code } = await minter(['nonsense'])
    assert.equal(code, 1)
    assert.match(stderr, /no such command "nonsense"/)
  })

  it('finds the config in the working directory', async () => {
    const { stdout } = await exec(BIN, ['schema', 'validate'], { env: ENV, cwd: project })
    assert.match(stdout, /minter\.yaml: valid/)
  })

  it('takes the config from MINTER_DIR', async () => {
    const { stdout } = await exec(BIN, ['schema', 'validate'],
      { env: { ...ENV, MINTER_DIR: project }, cwd: tmpdir() })
    assert.match(stdout, /minter\.yaml: valid/)
  })

  it('prints the version in package.json', async () => {
    const pkg = JSON.parse(readFileSync(resolve(dirname(BIN), 'package.json'), 'utf8')) as { version: string }
    const { stdout } = await exec(BIN, ['--version'], { env: ENV, cwd: tmpdir() })
    assert.equal(stdout.trim(), pkg.version)
  })

  it('installs the skill through a linked directory, never through a linked SKILL.md', async () => {
    const root = mkdtempSync(join(tmpdir(), 'minter-links-'))
    const run = async (cwd: string): Promise<{ stderr: string, code: number }> =>
      await exec(BIN, ['skill', 'install', '--agents', 'claude'], { env: ENV, cwd })
        .then(() => ({ stderr: '', code: 0 }))
        .catch((error: { stderr?: string, code?: number }) => ({ stderr: error.stderr ?? '', code: error.code ?? 1 }))
    try {
      mkdirSync(join(root, 'dotfiles/skills'), { recursive: true })
      mkdirSync(join(root, 'kept/.claude'), { recursive: true })
      symlinkSync(join(root, 'dotfiles/skills'), join(root, 'kept/.claude/skills'))
      assert.equal((await run(join(root, 'kept'))).code, 0)
      assert.match(readFileSync(join(root, 'dotfiles/skills/minter/SKILL.md'), 'utf8'), /^---\nname: minter\n/)

      writeFileSync(join(root, 'victim.txt'), 'precious')
      mkdirSync(join(root, 'trap/.claude/skills/minter'), { recursive: true })
      symlinkSync(join(root, 'victim.txt'), join(root, 'trap/.claude/skills/minter/SKILL.md'))
      const refused = await run(join(root, 'trap'))
      assert.equal(refused.code, 1)
      assert.match(refused.stderr, /SKILL\.md is a link to .*victim\.txt — minter writes its own file there/)
      assert.equal(readFileSync(join(root, 'victim.txt'), 'utf8'), 'precious')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('takes __proto__ for no entity, and writes nothing for it', async () => {
    const { stdout, code } = await minter(['new', '__proto__', '--json'])
    assert.equal(code, 1)
    assert.match(stdout, /no schema for \\"__proto__\\" — have /)
    assert.ok(!existsSync(join(project, '__proto__')))
  })

  it('says which file stands where the skill needs a folder', async () => {
    const root = mkdtempSync(join(tmpdir(), 'minter-file-'))
    try {
      mkdirSync(join(root, '.claude'))
      writeFileSync(join(root, '.claude/skills'), '')
      const { stderr, code } = await exec(BIN, ['skill', 'install', '--agents', 'claude', '--dry-run'], { env: ENV, cwd: root })
        .then(() => ({ stderr: '', code: 0 }))
        .catch((error: { stderr?: string, code?: number }) => ({ stderr: error.stderr ?? '', code: error.code ?? 1 }))
      assert.equal(code, 1)
      assert.match(stderr, /\.claude\/skills is a file, not a folder — minter puts the skill in a folder there/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('checks the entries behind a linked folder, and ends at a link back up', async () => {
    const root = mkdtempSync(join(tmpdir(), 'minter-linked-'))
    try {
      mkdirSync(join(root, 'shared'))
      writeFileSync(join(root, 'shared/broken.md'), '---\ntitle:\n---\n')
      mkdirSync(join(root, 'log/tasks/work'), { recursive: true })
      writeFileSync(join(root, 'log/tasks/work/fine.md'), '---\ntitle: done\n---\n')
      writeFileSync(join(root, 'log/minter.yaml'), [
        'format: md',
        'schema:',
        '  task:',
        '    description: one piece of work',
        '    x-location: "tasks/${project}/${id}.md"',
        '    type: object',
        '    required: [title]',
        '    properties:',
        '      title: { type: string, description: what has to be done }',
        ''
      ].join('\n'))
      symlinkSync(join(root, 'shared'), join(root, 'log/tasks/home'))
      symlinkSync('..', join(root, 'log/tasks/work/loop'))
      const { stderr, code } = await exec(BIN, ['validate'], { env: ENV, cwd: join(root, 'log') })
        .then(() => ({ stderr: '', code: 0 }))
        .catch((error: { stderr?: string, code?: number }) => ({ stderr: error.stderr ?? '', code: error.code ?? 1 }))
      assert.equal(code, 1)
      assert.match(stderr, /tasks\/home\/broken\.md: "title": must not be empty/)
      assert.match(stderr, /1 problem in 1 of 2 entries/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('reads no entry and no config that is not a regular file, such as a link to /dev/zero', async () => {
    // The real path: on macOS the temporary folder is reached through a link, and minter names files by the real one.
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'minter-device-')))
    // Before the check, reading /dev/zero ate gigabytes and never ended: the timeout fails the test instead.
    const run = (args: string[]): Promise<Run> => exec(BIN, args, { env: ENV, cwd: root, timeout: 5000 })
      .then(({ stdout, stderr }) => ({ stdout, stderr, code: 0 }))
      .catch((error: { stdout?: string, stderr?: string, code?: number }) =>
        ({ stdout: error.stdout ?? '', stderr: error.stderr ?? '', code: error.code ?? 1 }))
    try {
      mkdirSync(join(root, 'people'))
      writeFileSync(join(root, 'minter.yaml'), CONFIG)
      writeFileSync(join(root, 'people/fine.md'), '---\ntitle: Dev\n---\n\nthe card\n')
      symlinkSync('/dev/zero', join(root, 'people/zero.md'))
      const entries = await run(['validate', 'person', '--json'])
      assert.equal(entries.code, 1)
      assert.deepEqual(JSON.parse(entries.stdout).problems, [{
        entity: 'person',
        path: join(root, 'people/zero.md'),
        problem: `cannot read: ${join(root, 'people/zero.md')} is not a regular file — minter reads only regular files`
      }])

      rmSync(join(root, 'minter.yaml'))
      symlinkSync('/dev/zero', join(root, 'minter.yaml'))
      const config = await run(['schema', 'validate', '--json'])
      assert.equal(config.code, 1)
      assert.deepEqual(JSON.parse(config.stdout), {
        error: `${join(root, 'minter.yaml')} is not a regular file — minter reads only regular files`
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('says where it looked when there is no config', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'minter-empty-'))
    const { stderr, code } = await exec(BIN, ['validate'], { env: { ...ENV, HOME: empty }, cwd: empty })
      .then(() => ({ stderr: '', code: 0 }))
      .catch((error: { stderr?: string, code?: number }) => ({ stderr: error.stderr ?? '', code: error.code ?? 1 }))
    rmSync(empty, { recursive: true, force: true })
    assert.equal(code, 1)
    assert.match(stderr, /no config found\. Looked in:\n  .*minter\.yaml \(or minter\.yml\)\n/)
    assert.match(stderr, /or pass --config <path>\./)
  })
})
