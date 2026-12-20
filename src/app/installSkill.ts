import { join, relative, sep } from 'node:path'
import { own } from '../domain/own.ts'
import type { Deps } from './ports.ts'

/** Where each agent keeps its skills, relative to a home or a project directory. */
export const AGENTS: Record<string, string> = {
  agents: '.agents/skills',
  claude: '.claude/skills',
  gemini: '.gemini/skills'
}

export type Outcome = 'installed' | 'updated' | 'unchanged'

export interface Placement {
  agent: string
  path: string
  outcome: Outcome
}

export interface InstallRequest {
  /** Agents to install for; empty means every agent whose directory already exists. */
  agents?: string[]
  /** Install under the home directory instead of the working directory. */
  global?: boolean
  dryRun?: boolean
}

const unknown = (agents: string[]): string[] => agents.filter((agent) => !own(AGENTS, agent))

/** Agents that already keep skills here, so an unasked-for install goes where it is wanted. */
export function present (deps: Deps, base: string): string[] {
  return Object.entries(AGENTS)
    .filter(([, where]) => deps.fs.exists(join(base, where.split('/')[0] as string)))
    .map(([agent]) => agent)
}

/**
 * Put the skill where the named agents read skills from. Writing over an existing copy is how it
 * is updated, so running this again is the update.
 */
export function installSkill (deps: Deps, source: string, request: InstallRequest = {}): Placement[] {
  const bad = unknown(request.agents ?? [])
  if (bad.length) throw new Error(`unknown agent "${bad[0]}" — have ${Object.keys(AGENTS).join(', ')}`)

  const base = request.global ? deps.home : deps.cwd
  const agents = request.agents?.length ? request.agents : present(deps, base)
  if (!agents.length) {
    throw new Error(`no agent directories in ${base} — name them with --agents ${Object.keys(AGENTS).join(',')}`)
  }

  const text = deps.fs.read(source)
  const name = skillName(text)
  const paths = agents.map((agent) => join(base, AGENTS[agent] as string, name, 'SKILL.md'))

  for (const path of paths) {
    const blocked = fileInTheWay(deps, base, join(path, '..'))
    if (blocked) {
      throw new Error(`${blocked} is a file, not a folder — minter puts the skill in a folder there: move the file away, or name other agents with --agents`)
    }
  }

  // A link would have the skill written over whatever it points to. Every path is checked before
  // any is written, so a refusal leaves no agent half done.
  for (const path of paths) {
    const target = deps.fs.link(path)
    if (target !== undefined) {
      throw new Error(`${path} is a link to ${target} — minter writes its own file there, not through a link: remove the link and run again`)
    }
  }

  return agents.map((agent, i) => {
    const path = paths[i] as string
    const outcome: Outcome = !deps.fs.exists(path)
      ? 'installed'
      : deps.fs.read(path) === text ? 'unchanged' : 'updated'

    if (!request.dryRun && outcome !== 'unchanged') {
      deps.fs.mkdir(join(base, AGENTS[agent] as string, name))
      deps.fs.write(path, text)
    }
    return { agent, path, outcome }
  })
}

/** The first path from `base` down to `dir` that is there but is not a folder. */
function fileInTheWay (deps: Deps, base: string, dir: string): string | undefined {
  let at = base
  for (const step of relative(base, dir).split(sep)) {
    at = join(at, step)
    if (!deps.fs.exists(at)) return undefined
    if (!deps.fs.folder(at)) return at
  }
  return undefined
}

/** The skill names itself in its frontmatter; the directory has to match. */
export function skillName (text: string): string {
  const found = /^---\n[\s\S]*?^name:[ \t]*(\S+)[ \t]*$/m.exec(text)
  if (!found) throw new Error('the skill has no name in its frontmatter')
  return found[1] as string
}
