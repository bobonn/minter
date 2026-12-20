import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PLUGIN = join(ROOT, 'plugin')
const BIN = join(ROOT, 'minter.ts')

const { MINTER_DIR: _unused, CLAUDE_ENV_FILE: _env, CLAUDE_PROJECT_DIR: _project, ...ENV } = process.env

const json = (path: string): any => JSON.parse(readFileSync(path, 'utf8'))

const CONFIG = `
format: md
schema:
  card:
    description: a product card
    x-location: "cards/\${slug}.md"
    type: object
    additionalProperties: false
    required: [title]
    properties:
      title: { type: string, description: what it is }
      content: { type: string, description: notes, x-content: true }
`

interface Run { code: number | null, stdout: string }

/** Runs one of the plugin's hook scripts the way Claude Code does: the event on stdin. */
async function hook (script: string, input: unknown, env: Record<string, string | undefined>, cwd?: string): Promise<Run> {
  return await new Promise((done) => {
    const child = execFile(process.execPath, [join(PLUGIN, 'scripts', script)], { env: { ...ENV, ...env }, cwd }, (error, stdout) => {
      done({ code: error === null ? 0 : (error.code as number), stdout })
    })
    child.stdin!.end(JSON.stringify(input))
  })
}

/** A minter that runs this checkout, where npm would have installed the package. */
function shim (data: string): void {
  mkdirSync(join(data, 'node_modules/.bin'), { recursive: true })
  const path = join(data, 'node_modules/.bin/minter')
  writeFileSync(path, `#!/bin/sh\nexec "${process.execPath}" --disable-warning=ExperimentalWarning "${BIN}" "$@"\n`)
  chmodSync(path, 0o755)
}

/** A folder holding an npm that logs each call to calls.log, then installs this checkout or fails. */
function fakeNpm (dir: string, works: boolean): string {
  const fakes = join(dir, works ? 'npm-works' : 'npm-fails')
  mkdirSync(fakes, { recursive: true })
  const body = works
    ? `mkdir -p "$3/node_modules/.bin"\nprintf '#!/bin/sh\\nexec "%s" --disable-warning=ExperimentalWarning "%s" "$@"\\n' "${process.execPath}" "${BIN}" > "$3/node_modules/.bin/minter"\nchmod +x "$3/node_modules/.bin/minter"\n`
    : 'echo "npm error 404 no such package" >&2\nexit 1\n'
  writeFileSync(join(fakes, 'npm'), `#!/bin/sh\necho call >> "${fakes}/calls.log"\n${body}`)
  chmodSync(join(fakes, 'npm'), 0o755)
  return fakes
}

const calls = (fakes: string): number => existsSync(join(fakes, 'calls.log')) ? readFileSync(join(fakes, 'calls.log'), 'utf8').split('\n').filter(Boolean).length : 0

describe('the Claude Code plugin', () => {
  it('has the version of the package, so its hooks install the minter released with it', () => {
    assert.equal(json(join(PLUGIN, '.claude-plugin/plugin.json')).version, json(join(ROOT, 'package.json')).version)
  })

  it('carries skill/SKILL.md unchanged (node scripts/syncPlugin.ts copies it)', () => {
    assert.equal(readFileSync(join(PLUGIN, 'skills/minter/SKILL.md'), 'utf8'), readFileSync(join(ROOT, 'skill/SKILL.md'), 'utf8'))
  })

  it('is listed by the marketplace at the root of the repository', () => {
    const marketplace = json(join(ROOT, '.claude-plugin/marketplace.json'))
    assert.deepEqual(marketplace.plugins.map((entry: { name: string, source: string }) => [entry.name, entry.source]), [['minter', './plugin']])
    assert.equal(json(join(PLUGIN, '.claude-plugin/plugin.json')).name, 'minter')
  })

  it('runs only scripts it ships, and has no bin/, which claude.ai refuses', () => {
    const commands = Object.values(json(join(PLUGIN, 'hooks/hooks.json')).hooks as Record<string, Array<{ hooks: Array<{ command: string }> }>>)
      .flat().flatMap((group) => group.hooks.map((entry) => entry.command))
    assert.ok(commands.length > 0)
    for (const command of commands) {
      const script = /\$\{CLAUDE_PLUGIN_ROOT\}\/(scripts\/[\w-]+\.mjs)/.exec(command)
      assert.ok(script, command)
      assert.ok(existsSync(join(PLUGIN, script[1])), command)
    }
    assert.ok(!readdirSync(PLUGIN).includes('bin'))
  })

  describe('hooks', () => {
    let dir: string
    let folder: string
    let data: string
    let env: Record<string, string>

    before(() => {
      dir = mkdtempSync(join(tmpdir(), 'minter-plugin-'))
      folder = join(dir, 'catalog')
      mkdirSync(join(folder, 'cards'), { recursive: true })
      writeFileSync(join(folder, 'minter.yaml'), CONFIG)
      writeFileSync(join(folder, 'cards', 'tea.md'), '---\ntitle: Tea\n---\n')
      // Where the plugin installs minter, with this checkout standing in for the npm package.
      data = join(dir, 'data')
      shim(data)
      env = { CLAUDE_PLUGIN_DATA: data, MINTER_DIR: folder }
    })

    after(() => rmSync(dir, { recursive: true, force: true }))

    it('tell Claude at the start about the folder, and put minter on the PATH', async () => {
      const envFile = join(dir, 'env.sh')
      const run = await hook('session-start.mjs', { hook_event_name: 'SessionStart' }, { ...env, CLAUDE_ENV_FILE: envFile })
      assert.equal(run.code, 0)
      assert.match(run.stdout, /is a minter folder/)
      assert.match(run.stdout, /Entities: card\./)
      assert.match(run.stdout, /every entry is valid/)
      assert.ok(readFileSync(envFile, 'utf8').includes(join(data, 'node_modules/.bin')))
    })

    it('say at the start that the checks are off when minter cannot be installed', async () => {
      const fakes = fakeNpm(dir, false)
      const run = await hook('session-start.mjs', {}, { ...env, CLAUDE_PLUGIN_DATA: join(dir, 'start-fails'), PATH: `${fakes}:/usr/bin:/bin` })
      assert.equal(run.code, 0)
      assert.match(run.stdout, /Installing minter [^ ]+ failed/)
      assert.match(run.stdout, /no such package/)
    })

    it('install nothing and say nothing at the start of a session with no minter folder', async () => {
      const fakes = fakeNpm(join(dir, 'idle'), true)
      const plain = join(dir, 'plain')
      mkdirSync(plain, { recursive: true })
      const run = await hook('session-start.mjs', {}, { CLAUDE_PLUGIN_DATA: join(dir, 'idle-data'), MINTER_DIR: undefined, PATH: `${fakes}:/usr/bin:/bin` }, plain)
      assert.equal(run.code, 0)
      assert.equal(run.stdout, '')
      assert.equal(calls(fakes), 0)
    })

    it('find a folder whose config is minter.yml', async () => {
      const yml = join(dir, 'yml')
      mkdirSync(join(yml, 'cards'), { recursive: true })
      writeFileSync(join(yml, 'minter.yml'), CONFIG)
      const run = await hook('guard-new-entry.mjs', { tool_name: 'Write', tool_input: { file_path: join(yml, 'cards', 'milk.md') } }, env)
      assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, 'deny')
    })

    it('install minter on the first edit of a minter folder the session started without', async () => {
      const fakes = fakeNpm(join(dir, 'late'), true)
      const path = join(folder, 'cards', 'tea.md')
      writeFileSync(path, '---\ntitle: Tea\ncolour: green\n---\n')
      const run = await hook('validate-after-edit.mjs', { tool_name: 'Edit', tool_input: { file_path: path } }, { CLAUDE_PLUGIN_DATA: join(dir, 'late-data'), PATH: `${fakes}:/usr/bin:/bin` })
      writeFileSync(path, '---\ntitle: Tea\n---\n')
      assert.equal(calls(fakes), 1)
      assert.match(JSON.parse(run.stdout).reason, /unknown field "colour"/)
    })

    it('say once that an edit went unchecked when minter cannot be installed, then leave npm alone for a while', async () => {
      const fakes = fakeNpm(join(dir, 'broken'), false)
      const input = { tool_name: 'Edit', tool_input: { file_path: join(folder, 'cards', 'tea.md') } }
      const first = await hook('validate-after-edit.mjs', input, { CLAUDE_PLUGIN_DATA: join(dir, 'broken-data'), PATH: `${fakes}:/usr/bin:/bin` })
      assert.match(JSON.parse(first.stdout).hookSpecificOutput.additionalContext, /Installing minter [^ ]+ failed/)
      await hook('validate-after-edit.mjs', input, { CLAUDE_PLUGIN_DATA: join(dir, 'broken-data'), PATH: `${fakes}:/usr/bin:/bin` })
      assert.equal(calls(fakes), 1)
    })

    it('refuse to write a new entry by hand, and name the minter new that creates it', async () => {
      const run = await hook('guard-new-entry.mjs', { tool_name: 'Write', tool_input: { file_path: join(folder, 'cards', 'milk.md') } }, env)
      const answer = JSON.parse(run.stdout).hookSpecificOutput
      assert.equal(answer.permissionDecision, 'deny')
      assert.match(answer.permissionDecisionReason, /minter new card/)
    })

    it('let a write through that overwrites an entry or lies outside every location', async () => {
      for (const path of [join(folder, 'cards', 'tea.md'), join(folder, 'README.md'), join(dir, 'elsewhere.md')]) {
        const run = await hook('guard-new-entry.mjs', { tool_name: 'Write', tool_input: { file_path: path } }, env)
        assert.equal(run.stdout, '', path)
      }
    })

    it('report a broken entry after an edit, and stay quiet once it is fixed', async () => {
      const path = join(folder, 'cards', 'tea.md')
      writeFileSync(path, '---\ntitle: Tea\ncolour: green\n---\n')
      const broken = await hook('validate-after-edit.mjs', { tool_name: 'Edit', tool_input: { file_path: path } }, env)
      const answer = JSON.parse(broken.stdout)
      assert.equal(answer.decision, 'block')
      assert.match(answer.reason, /cards\/tea\.md: unknown field "colour"/)
      writeFileSync(path, '---\ntitle: Tea\n---\n')
      const fixed = await hook('validate-after-edit.mjs', { tool_name: 'Edit', tool_input: { file_path: path } }, env)
      assert.equal(fixed.stdout, '')
    })

    it('catch an entry a shell command wrote in the folder', async () => {
      writeFileSync(join(folder, 'cards', 'cola.md'), '# Cola\n')
      const run = await hook('validate-after-edit.mjs', { tool_name: 'Bash', cwd: dir, tool_input: { command: `echo '# Cola' > ${folder}/cards/cola.md` } }, env)
      assert.match(JSON.parse(run.stdout).reason, /cards\/cola\.md: no front matter/)
      rmSync(join(folder, 'cards', 'cola.md'))
    })

    it('catch an entry a shell command wrote in a minter folder the session does not work in', async () => {
      writeFileSync(join(folder, 'cards', 'bread.md'), '# Bread\n')
      const run = await hook('validate-after-edit.mjs', { tool_name: 'Bash', cwd: dir, tool_input: { command: `echo '# Bread' > "${folder}/cards/bread.md"` } }, { ...env, MINTER_DIR: undefined })
      rmSync(join(folder, 'cards', 'bread.md'))
      assert.match(JSON.parse(run.stdout).reason, /cards\/bread\.md: no front matter/)
    })

    it('catch an entry a shell command wrote by a relative path after cd', async () => {
      writeFileSync(join(folder, 'cards', 'soup.md'), '# Soup\n')
      const run = await hook('validate-after-edit.mjs', { tool_name: 'Bash', cwd: dir, tool_input: { command: `cd ${folder} && echo '# Soup' > cards/soup.md` } }, { ...env, MINTER_DIR: undefined })
      rmSync(join(folder, 'cards', 'soup.md'))
      assert.match(JSON.parse(run.stdout).reason, /cards\/soup\.md: no front matter/)
    })

    it('leave edits outside minter folders alone', async () => {
      const run = await hook('validate-after-edit.mjs', { tool_name: 'Write', tool_input: { file_path: join(dir, 'elsewhere.md') } }, env)
      assert.equal(run.stdout, '')
    })
  })
})
