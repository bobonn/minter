// SessionStart: in a minter folder, installs minter, puts it on PATH and tells Claude about the folder.
import { appendFileSync } from 'node:fs'
import { binDir, ensureMinter, entities, knownRoots, problems, version } from './lib.mjs'

const roots = knownRoots()
if (roots.length === 0) process.exit(0)

const wanted = version()
const failure = ensureMinter()
if (failure !== null) {
  console.log(`Installing minter ${wanted} failed, so the minter hooks are off in this session for ${roots.join(', ')}. npm said:\n${failure}`)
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
    'Create entries with `minter new <entity> ... --json` in that folder; `minter help <entity> --json` lists the fields.',
    'A hook validates every markdown edit there.',
    found.length === 0 ? 'Right now every entry is valid.' : `Right now minter validate reports:\n${found.map((line) => `- ${line}`).join('\n')}`
  ].join('\n'))
}
