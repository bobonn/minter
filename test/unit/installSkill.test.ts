import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AGENTS, installSkill, present, skillName } from '../../src/app/installSkill.ts'
import { testDeps } from '../helpers/memory.ts'

const SKILL = '---\nname: mint\ndescription: what it does\n---\n\n# mint\n'
const shipped = { '/cli/skill/SKILL.md': SKILL }

describe('skillName', () => {
  it('reads the name the skill gives itself', () => {
    assert.equal(skillName(SKILL), 'mint')
  })

  it('refuses a skill without one', () => {
    assert.throws(() => skillName('# mint\n'), /no name in its frontmatter/)
  })
})

describe('present', () => {
  it('names the agents that already keep skills here', () => {
    const deps = testDeps({ ...shipped, '/project/.claude/skills/other/SKILL.md': 'x' })
    assert.deepEqual(present(deps, '/project'), ['claude'])
  })

  it('is empty where no agent has been set up', () => {
    assert.deepEqual(present(testDeps(shipped), '/project'), [])
  })
})

describe('installSkill', () => {
  it('writes the skill under every named agent', () => {
    const deps = testDeps(shipped)
    const placed = installSkill(deps, deps.skill, { agents: ['claude', 'agents'] })
    assert.deepEqual(placed.map((p) => p.path), [
      '/project/.claude/skills/mint/SKILL.md',
      '/project/.agents/skills/mint/SKILL.md'
    ])
    assert.equal(deps.fs.files.get('/project/.claude/skills/mint/SKILL.md'), SKILL)
  })

  it('installs under the home directory when asked', () => {
    const deps = testDeps(shipped)
    const [placed] = installSkill(deps, deps.skill, { agents: ['claude'], global: true })
    assert.equal(placed!.path, '/home/.claude/skills/mint/SKILL.md')
  })

  it('goes to the agents already set up when none are named', () => {
    const deps = testDeps({ ...shipped, '/project/.agents/skills/other/SKILL.md': 'x' })
    const placed = installSkill(deps, deps.skill)
    assert.deepEqual(placed.map((p) => p.agent), ['agents'])
  })

  it('calls the second run an update when the text changed', () => {
    const deps = testDeps({ ...shipped, '/project/.claude/skills/mint/SKILL.md': 'old' })
    const [placed] = installSkill(deps, deps.skill, { agents: ['claude'] })
    assert.equal(placed!.outcome, 'updated')
    assert.equal(deps.fs.files.get('/project/.claude/skills/mint/SKILL.md'), SKILL)
  })

  it('calls it unchanged when the text is the same', () => {
    const deps = testDeps({ ...shipped, '/project/.claude/skills/mint/SKILL.md': SKILL })
    const [placed] = installSkill(deps, deps.skill, { agents: ['claude'] })
    assert.equal(placed!.outcome, 'unchanged')
  })

  it('writes nothing on a dry run', () => {
    const deps = testDeps(shipped)
    const placed = installSkill(deps, deps.skill, { agents: ['claude'], dryRun: true })
    assert.equal(placed[0]!.outcome, 'installed')
    assert.ok(!deps.fs.files.has('/project/.claude/skills/mint/SKILL.md'))
  })

  it('refuses an agent it does not know', () => {
    const deps = testDeps(shipped)
    assert.throws(() => installSkill(deps, deps.skill, { agents: ['emacs'] }),
      /unknown agent "emacs" — have agents, claude, gemini/)
  })

  it('says what to do when nothing is set up here', () => {
    const deps = testDeps(shipped)
    assert.throws(() => installSkill(deps, deps.skill), /no agent directories in \/project — name them with --agents/)
  })

  it('knows where each agent keeps skills', () => {
    assert.deepEqual(Object.keys(AGENTS), ['agents', 'claude', 'gemini'])
  })
})
