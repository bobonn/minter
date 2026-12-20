// PreToolUse on Write: refuses to create a file where minter puts an entry, and says which
// `minter new` creates it instead. Overwriting a file that exists is left to the edit check.
import { existsSync } from 'node:fs'
import { dirname, relative, sep } from 'node:path'
import { bin, ensureMinter, entities, findRoot, locationPattern, readInput } from './lib.mjs'

const input = await readInput()
const path = input.tool_input?.file_path
if (typeof path !== 'string' || existsSync(path)) process.exit(0)

const root = findRoot(dirname(path))
if (root === null || ensureMinter() !== null) process.exit(0)

const rel = relative(root, path).split(sep).join('/')
const entity = entities(root).find(({ location }) => locationPattern(location).test(rel))
if (entity === undefined) process.exit(0)

console.log(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: `${rel} is where minter puts a ${entity.name} entry (${entity.location}). Create it with \`minter new ${entity.name} ... --json\`, run in ${root}: \`minter help ${entity.name} --json\` lists the fields and options it takes. Edit the file afterwards if needed. If \`minter\` is not on PATH, it is ${bin()}.`
  }
}))
