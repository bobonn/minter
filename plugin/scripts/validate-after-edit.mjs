// PostToolUse: after a change in a minter folder, runs `minter validate` and hands Claude the problems.
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { bin, ensureMinter, findRoot, inside, isConfig, knownRoots, problems, readInput, version } from './lib.mjs'

const input = await readInput()

/** The markdown files and minter configs a shell command names. */
const PATHS = /([~.]?[\w./-]*\/[^\s'"`;|&<>()]*\.(?:md|ya?ml))/g

/** The folders a shell command changes into. */
const CD = /(?:^|[;&|(\n]\s*)cd\s+['"]?([^\s'"`;|&<>()]+)/g

/** The minter folders this call may have changed, and whether it changed a minter.yaml. */
function touched () {
  const tool = input.tool_name
  if (tool === 'Bash') {
    const command = String(input.tool_input?.command ?? '')
    const cwd = input.cwd ?? process.cwd()
    const home = (path) => path.replace(/^~(?=\/|$)/, homedir())
    // A relative path may follow a `cd` in the same command.
    const bases = [cwd, ...[...command.matchAll(CD)].map((match) => resolve(cwd, home(match[1])))]
    const named = [...command.matchAll(PATHS)].flatMap((match) => bases.map((base) => findRoot(dirname(resolve(base, home(match[1]))))))
    const known = knownRoots(cwd).filter((root) => command.includes(root) || (inside(root, resolve(cwd, 'x')) && /\.md\b|minter\.ya?ml|minter\s/.test(command)))
    return [...new Set([...named, ...known])].filter((root) => root !== null).map((root) => ({ root, schema: /minter\.ya?ml/.test(command) }))
  }
  const path = input.tool_input?.file_path
  if (typeof path !== 'string' || !(path.endsWith('.md') || isConfig(path))) return []
  const root = findRoot(dirname(path))
  return root === null ? [] : [{ root, schema: isConfig(path) }]
}

const folders = touched()
if (folders.length === 0) process.exit(0)

// Installs minter on first need: a minter folder can appear mid-session.
const failure = ensureMinter()
if (failure !== null) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      additionalContext: `Installing minter ${version()} failed, so this edit of ${folders.map(({ root }) => root).join(', ')} went unchecked. npm said:\n${failure}`
    }
  }))
  process.exit(0)
}

const reports = folders.flatMap(({ root, schema }) => {
  const found = problems(root, { schema })
  return found.length === 0 ? [] : [`minter validate in ${root}:\n${found.map((line) => `- ${line}`).join('\n')}`]
})
if (reports.length === 0) process.exit(0)

console.log(JSON.stringify({
  decision: 'block',
  reason: `${reports.join('\n\n')}\n\nFix these before going on: \`minter help <entity> --json\` gives the fields, and \`minter validate --json\` checks again. The minter binary: ${bin()}.`
}))
