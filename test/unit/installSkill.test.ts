import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AGENTS, installSkill, present, skillName } from '../../src/app/installSkill.ts'
import { testDeps } from '../helpers/memory.ts'

const SKILL = '---\nname: minter\ndescription: what it does\n---\n\n# minter\n'
const shipped = { '/cli/skill/SKILL.md': SKILL }

describe('skillName', () => {
  it('reads the name the skill gives itself', () => {
    assert.equal(skillName(SKILL), 'minter')
  })

  it('refuses a skill without one', () => {
    assert.throws(() => skillName('# minter\n'), /no name in its frontmatter/)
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
      '/project/.claude/skills/minter/SKILL.md',
      '/project/.agents/skills/minter/SKILL.md'
    ])
    assert.equal(deps.fs.files.get('/project/.claude/skills/minter/SKILL.md'), SKILL)
  })

  it('installs under the home directory when asked', () => {
    const deps = testDeps(shipped)
    const [placed] = installSkill(deps, deps.skill, { agents: ['claude'], global: true })
    assert.equal(placed!.path, '/home/.claude/skills/minter/SKILL.md')
  })

  it('goes to the agents already set up when none are named', () => {
    const deps = testDeps({ ...shipped, '/project/.agents/skills/other/SKILL.md': 'x' })
    const placed = installSkill(deps, deps.skill)
    assert.deepEqual(placed.map((p) => p.agent), ['agents'])
  })

  it('calls the second run an update when the text changed', () => {
    const deps = testDeps({ ...shipped, '/project/.claude/skills/minter/SKILL.md': 'old' })
    const [placed] = installSkill(deps, deps.skill, { agents: ['claude'] })
    assert.equal(placed!.outcome, 'updated')
    assert.equal(deps.fs.files.get('/project/.claude/skills/minter/SKILL.md'), SKILL)
  })

  it('calls it unchanged when the text is the same', () => {
    const deps = testDeps({ ...shipped, '/project/.claude/skills/minter/SKILL.md': SKILL })
    const [placed] = installSkill(deps, deps.skill, { agents: ['claude'] })
    assert.equal(placed!.outcome, 'unchanged')
  })

  it('writes nothing on a dry run', () => {
    const deps = testDeps(shipped)
    const placed = installSkill(deps, deps.skill, { agents: ['claude'], dryRun: true })
    assert.equal(placed[0]!.outcome, 'installed')
    assert.ok(!deps.fs.files.has('/project/.claude/skills/minter/SKILL.md'))
  })

  it('refuses a file where a folder of the skill goes, and writes nothing for any agent', () => {
    const deps = testDeps({ ...shipped, '/project/.claude/skills': 'not a folder' })
    for (const dryRun of [false, true]) {
      assert.throws(() => installSkill(deps, deps.skill, { agents: ['agents', 'claude'], dryRun }), {
        message: '/project/.claude/skills is a file, not a folder — minter puts the skill in a folder there: ' +
          'move the file away, or name other agents with --agents'
      })
    }
    assert.ok(!deps.fs.files.has('/project/.agents/skills/minter/SKILL.md'))
  })

  it('takes no name every object has, such as toString, for an agent', () => {
    const deps = testDeps(shipped)
    assert.throws(() => installSkill(deps, deps.skill, { agents: ['toString'] }),
      /unknown agent "toString" — have agents, claude, gemini/)
  })

  describe('where a link stands', () => {
    const linkAt = '/project/.claude/skills/minter/SKILL.md'
    const refusal = `${linkAt} is a link to /victim/notes.txt — minter writes its own file there, not through a link: ` +
      'remove the link and run again'
    const linked = (): ReturnType<typeof testDeps> =>
      testDeps({ ...shipped, '/victim/notes.txt': 'precious' }, '', { [linkAt]: '/victim/notes.txt' })

    it('refuses to write through a link at SKILL.md, and leaves what it points to alone', () => {
      const deps = linked()
      assert.throws(() => installSkill(deps, deps.skill, { agents: ['claude'] }), { message: refusal })
      assert.equal(deps.fs.files.get('/victim/notes.txt'), 'precious')
    })

    it('refuses on a dry run too', () => {
      const deps = linked()
      assert.throws(() => installSkill(deps, deps.skill, { agents: ['claude'], dryRun: true }), { message: refusal })
    })

    it('writes for no agent when one of them is refused', () => {
      const deps = linked()
      assert.throws(() => installSkill(deps, deps.skill, { agents: ['agents', 'claude'] }), { message: refusal })
      assert.ok(!deps.fs.files.has('/project/.agents/skills/minter/SKILL.md'))
    })

    it('installs through a linked skills directory, as dotfiles keep it', () => {
      const deps = testDeps({ ...shipped, '/dotfiles/skills/other/SKILL.md': 'x' }, '', { '/project/.claude/skills': '/dotfiles/skills' })
      const [placed] = installSkill(deps, deps.skill, { agents: ['claude'] })
      assert.deepEqual(placed, { agent: 'claude', path: '/project/.claude/skills/minter/SKILL.md', outcome: 'installed' })
      assert.equal(deps.fs.files.get('/dotfiles/skills/minter/SKILL.md'), SKILL)
    })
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
