// PostToolUse on Write, Edit, MultiEdit and Bash: when the call touched a minter folder, runs
// `minter validate` there and hands Claude every problem, so a broken or stray entry is fixed now,
// however it was written.
import { dirname, resolve } from 'node:path'
import { findRoot, inside, installedVersion, isConfig, knownRoots, problems, readInput } from './lib.mjs'

const input = await readInput()
if (installedVersion() === null) process.exit(0)

/** The minter folders this call may have changed, and whether it changed a minter.yaml. */
function touched () {
  const tool = input.tool_name
  if (tool === 'Bash') {
    const command = String(input.tool_input?.command ?? '')
    const cwd = input.cwd ?? process.cwd()
    return knownRoots(cwd)
      .filter((root) => command.includes(root) || (inside(root, resolve(cwd, 'x')) && /\.md\b|minter\.ya?ml|minter\s/.test(command)))
      .map((root) => ({ root, schema: /minter\.ya?ml/.test(command) }))
  }
  const path = input.tool_input?.file_path
  if (typeof path !== 'string' || !(path.endsWith('.md') || isConfig(path))) return []
  const root = findRoot(dirname(path))
  return root === null ? [] : [{ root, schema: isConfig(path) }]
}

const reports = touched().flatMap(({ root, schema }) => {
  const found = problems(root, { schema })
  return found.length === 0 ? [] : [`minter validate in ${root}:\n${found.map((line) => `- ${line}`).join('\n')}`]
})
if (reports.length === 0) process.exit(0)

console.log(JSON.stringify({
  decision: 'block',
  reason: `${reports.join('\n\n')}\n\nFix these before going on: \`minter help <entity> --json\` gives the fields, and \`minter validate --json\` checks again.`
}))
