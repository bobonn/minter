// SessionStart: installs minter at the plugin's version, puts it on the PATH of the session's
// shell, and tells Claude about each minter folder it works in. Never fails the session: what goes
// wrong is said, so Claude knows the checks are off.
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync } from 'node:fs'
import { binDir, dataDir, entities, installedVersion, knownRoots, problems, version } from './lib.mjs'

const wanted = version()

function install () {
  if (installedVersion() === wanted) return null
  mkdirSync(dataDir(), { recursive: true })
  const run = spawnSync('npm', ['install', '--prefix', dataDir(), '--no-audit', '--no-fund', '--save-exact', '--ignore-scripts', `@bobonn/minter@${wanted}`], {
    encoding: 'utf8', shell: process.platform === 'win32', timeout: 90_000
  })
  if (installedVersion() === wanted) return null
  return (run.stderr || run.stdout || String(run.error ?? `npm exited with ${run.status}`)).trim().split('\n').slice(-5).join('\n')
}

const failure = install()
const roots = knownRoots()

if (failure !== null) {
  if (roots.length > 0) {
    console.log(`minter ${wanted} could not be installed, so no hook checks the minter folder ${roots.join(', ')} in this session. npm said:\n${failure}`)
  }
  process.exit(0)
}

if (process.env.CLAUDE_ENV_FILE) {
  appendFileSync(process.env.CLAUDE_ENV_FILE, `export PATH=${JSON.stringify(binDir())}:"$PATH"\n`)
}

for (const root of roots) {
  const names = entities(root).map((entity) => entity.name)
  const found = problems(root, { schema: true })
  console.log([
    `${root} is a minter folder (minter ${wanted}, on PATH as \`minter\`). Entities: ${names.join(', ') || 'none'}.`,
    'Create an entry with `minter new <entity> ... --json`, run in that folder; `minter help <entity> --json` lists its fields. Do not write a new entry file directly: a hook refuses it.',
    'After every edit of a markdown file there, a hook runs `minter validate` and reports what broke.',
    found.length === 0 ? 'Right now every entry is valid.' : `Right now minter validate reports:\n${found.map((line) => `- ${line}`).join('\n')}`
  ].join('\n'))
}
