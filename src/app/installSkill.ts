import { join } from 'node:path'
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

const unknown = (agents: string[]): string[] => agents.filter((agent) => !AGENTS[agent])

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

  return agents.map((agent) => {
    const path = join(base, AGENTS[agent] as string, name, 'SKILL.md')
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

/** The skill names itself in its frontmatter; the directory has to match. */
export function skillName (text: string): string {
  const found = /^---\n[\s\S]*?^name:[ \t]*(\S+)[ \t]*$/m.exec(text)
  if (!found) throw new Error('the skill has no name in its frontmatter')
  return found[1] as string
}
