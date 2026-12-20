import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadConfig } from '../../src/app/config.ts'
import { createEntry } from '../../src/app/createEntry.ts'
import type { Given } from '../../src/domain/types.ts'
import { testDeps } from '../helpers/memory.ts'
import { warned } from '../helpers/warned.ts'

const config = `
format: md
schema:
  log:
    x-location: "log/\${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"
    description: raw messages, one per entry
    type: object
    additionalProperties: false
    required: [kind]
    properties:
      kind:
        type: string
        description: kind
        enum: [draft, final]
        default: final
      content:
        type: string
        description: body
        x-content: true
  person:
    x-location: "people/\${name}.md"
    description: one card per person
    type: object
    additionalProperties: false
    required: [title]
    properties:
      title:
        type: string
        description: job title
        minLength: 1
      content:
        type: string
        description: card
        x-content: true
        default: |
          # Title

          ## Sections
`

const files = { '/project/minter.yaml': config }

describe('createEntry', () => {
  it('names the file from the location', () => {
    const deps = testDeps(files)
    const created = createEntry(deps, loadConfig(deps), { entity: 'log', given: { kind: 'final', content: 'x' } })
    assert.equal(created.path, '/project/log/20260928T173045123Z.md')
  })

  it('fills placeholders from the params', () => {
    const deps = testDeps(files)
    const created = createEntry(deps, loadConfig(deps), {
      entity: 'person',
      given: { title: 'Dev', content: 'the body' },
      params: { name: 'someone' }
    })
    assert.equal(created.path, '/project/people/someone.md')
  })

  for (const dryRun of [false, true]) {
    for (const location of ['../../.zshenv', 'people/${name}']) {
      it(`refuses a location that is not a .md file${dryRun ? ' on a dry run' : ''}: ${location}`, () => {
        const deps = testDeps({ '/project/minter.yaml': config.replace('"people/${name}.md"', `"${location}"`) })
        const before = [...deps.fs.files.keys()]
        assert.throws(
          () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'x' }, dryRun }),
          { message: `x-location "${location}" of person does not end in .md — format md keeps each entry in a .md file` }
        )
        assert.deepEqual([...deps.fs.files.keys()], before)
      })
    }
  }

  for (const name of ['../../escaped', 'a/b', 'a\\b', 'a:s', 'C:', '10:30', '..', '.', '\u001b[31mx', 'bell\u0007', 'a\tb', 'a\u009bb']) {
    it(`refuses a part of the path that is not one name: ${JSON.stringify(name)}`, () => {
      const deps = testDeps(files)
      assert.throws(
        () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name } }),
        { message: `"name" is used in the file path and cannot contain "/", "\\", ":" or control characters, or be "." or ".." — got "${name}"` }
      )
      assert.deepEqual([...deps.fs.files.keys()], ['/project/minter.yaml'])
    })
  }

  for (const name of ['v1.2', 'two words', '...', '.hidden']) {
    it(`takes a part of the path that is one name: ${name}`, () => {
      const deps = testDeps(files)
      const created = createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name } })
      assert.equal(created.path, `/project/people/${name}.md`)
    })
  }

  it('lets a field outside the path hold a slash', () => {
    const deps = testDeps(files)
    const created = createEntry(deps, loadConfig(deps), {
      entity: 'person', given: { title: 'Dev/Ops', content: 'x' }, params: { name: 'someone' }
    })
    assert.match(deps.fs.files.get(created.path) ?? '', /title: Dev\/Ops/)
  })

  it('writes what it says it wrote', () => {
    const deps = testDeps(files)
    const config = loadConfig(deps)
    const created = createEntry(deps, config, { entity: 'log', given: { kind: 'draft', content: 'the body' } })
    assert.equal(deps.fs.files.get(created.path), created.text)
    assert.match(created.text, /^---\nkind: draft\n---\n\nthe body\n$/)
  })

  it('writes nothing on a dry run', () => {
    const deps = testDeps(files)
    const created = createEntry(deps, loadConfig(deps), {
      entity: 'log',
      given: { kind: 'final', content: 'x' },
      dryRun: true
    })
    assert.ok(!deps.fs.files.has(created.path))
    assert.ok(created.text.length > 0)
  })

  it('refuses to overwrite a named entry', () => {
    const deps = testDeps({ ...files, '/project/people/taken.md': 'already here' })
    const config = loadConfig(deps)
    assert.throws(
      () => createEntry(deps, config, { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'taken' } }),
      /already exists/
    )
  })

  it('refuses a name made of the time when it is taken, at once, and says how to have more', () => {
    const deps = testDeps({ ...files, '/project/log/20260928T173045123Z.md': 'taken' })
    let asked = 0
    const now = deps.clock.now
    deps.clock.now = () => { asked++; return now() }
    assert.throws(() => createEntry(deps, loadConfig(deps), { entity: 'log', given: { kind: 'final', content: 'x' } }), {
      message: '/project/log/20260928T173045123Z.md already exists — x-location "log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md" ' +
        'names one entry a millisecond: add ${uuid} to it to have more'
    })
    assert.equal(asked, 1)
  })

  it('says which options name the entry along with the time', () => {
    const daily = config.replace('x-location: "people/${name}.md"', 'x-location: "people/${now:YYYY-MM-DD}-${name}.md"')
    const deps = testDeps({ '/project/minter.yaml': daily, '/project/people/2026-09-28-taken.md': 'taken' })
    assert.throws(
      () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'taken' } }),
      {
        message: '/project/people/2026-09-28-taken.md already exists — x-location "people/${now:YYYY-MM-DD}-${name}.md" ' +
          'names one entry a day for each --name: pass another --name, or add a finer time or ${uuid} to it to have more'
      }
    )
  })

  it('says an hour, not a hour', () => {
    const hourly = config.replace('x-location: "log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"', 'x-location: "log/${now:YYYYMMDDHH}.md"')
    const deps = testDeps({ '/project/minter.yaml': hourly, '/project/log/2026092817.md': 'taken' })
    assert.throws(() => createEntry(deps, loadConfig(deps), { entity: 'log', given: { kind: 'final', content: 'x' } }), {
      message: '/project/log/2026092817.md already exists — x-location "log/${now:YYYYMMDDHH}.md" ' +
        'names one entry an hour: add a finer time or ${uuid} to it to have more'
    })
  })

  it('refuses a link where the entry would go, even one that leads nowhere yet', () => {
    const deps = testDeps(files, '', { '/project/people/x.md': '/outside.txt' })
    assert.throws(
      () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'x' } }),
      { message: '/project/people/x.md is a link to /outside.txt — minter writes a file of its own, not through a link: ' +
        'remove the link, or give the entry another name' }
    )
    assert.ok(!deps.fs.files.has('/outside.txt'))
  })

  it('refuses the link on a dry run too', () => {
    const deps = testDeps(files, '', { '/project/people/x.md': '/outside.txt' })
    assert.throws(
      () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'x' }, dryRun: true }),
      /is a link to \/outside\.txt/
    )
  })

  it('refuses a link standing at a name made of the time, as at any name', () => {
    const deps = testDeps(files, '', { '/project/log/20260928T173045123Z.md': '/outside.txt' })
    assert.throws(() => createEntry(deps, loadConfig(deps), { entity: 'log', given: { kind: 'final', content: 'x' } }),
      /20260928T173045123Z\.md is a link to \/outside\.txt — minter writes a file of its own, not through a link/)
    assert.ok(!deps.fs.files.has('/outside.txt'))
  })

  it('refuses a folder of the project that a link takes out of it', () => {
    const deps = testDeps({ ...files, '/home/cards/old.md': 'old' }, '', { '/project/people': '/home/cards' })
    assert.throws(
      () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'x' } }),
      { message: '/project/people/x.md leads out of /project, the folder of minter.yaml, through the link /project/people ' +
        'to /home/cards — minter writes each entry in that folder or below' }
    )
    assert.ok(!deps.fs.files.has('/home/cards/x.md'))
  })

  it('refuses the folder a link takes out on a dry run too, and when the folders under the link are not there yet', () => {
    const deep = config.replace('x-location: "people/${name}.md"', 'x-location: "skills/${name}/SKILL.md"')
    const deps = testDeps({ '/project/minter.yaml': deep, '/home/.claude/skills/other/SKILL.md': 'other' }, '',
      { '/project/skills': '/home/.claude/skills' })
    for (const dryRun of [true, false]) {
      assert.throws(
        () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'helper' }, dryRun }),
        /^Error: \/project\/skills\/helper\/SKILL\.md leads out of \/project, the folder of minter\.yaml, through the link \/project\/skills to \/home\/\.claude\/skills/
      )
    }
    assert.ok(!deps.fs.files.has('/home/.claude/skills/helper/SKILL.md'))
  })

  it('writes through a link that stays in the project', () => {
    const deps = testDeps({ ...files, '/project/cards/old.md': 'old' }, '', { '/project/people': '/project/cards' })
    const created = createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'x' } })
    assert.equal(created.path, '/project/people/x.md')
    assert.ok(deps.fs.files.has('/project/cards/x.md'))
  })

  it('writes in a project that a link leads to', () => {
    const deps = testDeps({ '/data/project/minter.yaml': config }, '', { '/project': '/data/project' })
    createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'x' }, params: { name: 'x' } })
    assert.ok(deps.fs.files.has('/data/project/people/x.md'))
  })

  for (const location of ['../elsewhere/${name}.md', '/cards/${name}.md']) {
    it(`refuses a location that leads out of the folder of minter.yaml: ${location}`, () => {
      const deps = testDeps({ '/project/minter.yaml': config.replace('x-location: "people/${name}.md"', `x-location: "${location}"`) })
      const before = [...deps.fs.files.keys()]
      assert.throws(
        () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'the body' }, params: { name: 'someone' } }),
        { message: `x-location "${location}" of person leads out of the folder of minter.yaml — format md keeps each entry in that folder or below` }
      )
      assert.deepEqual([...deps.fs.files.keys()], before)
    })
  }

  it('refuses a location that leads out only once it is filled in', () => {
    const deps = testDeps({ '/project/minter.yaml': config.replace('x-location: "people/${name}.md"', 'x-location: "${now:[..]}/${name}.md"') })
    const before = [...deps.fs.files.keys()]
    assert.throws(
      () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: 'Dev', content: 'the body' }, params: { name: 'someone' } }),
      { message: 'x-location "${now:[..]}/${name}.md" of person, filled in as "../someone.md", leads out of the folder of minter.yaml — format md keeps each entry in that folder or below' }
    )
    assert.deepEqual([...deps.fs.files.keys()], before)
  })

  it('checks against the schema before writing anything', () => {
    const deps = testDeps(files)
    const config = loadConfig(deps)
    assert.throws(() => createEntry(deps, config, { entity: 'log', given: { kind: 'unlisted', content: 'x' } }),
      /not one of draft \| final/)
    assert.equal(deps.fs.files.size, 1)
  })

  it('gives every problem with the entry at once, as a list, and says what they are about', () => {
    const deps = testDeps(files)
    assert.throws(
      () => createEntry(deps, loadConfig(deps), { entity: 'person', given: { title: '', content: 'x', colour: 'red' }, params: { name: 'a' } }),
      {
        about: 'the entry does not match the schema of person',
        problems: ['"title": must not be empty', 'unknown field "colour"']
      }
    )
  })

  it('names a value of the wrong type together with the other problems, and that value once', () => {
    const typedConfig = `
format: md
schema:
  book:
    x-location: "books/\${slug}.md"
    description: a book
    type: object
    required: [title, rating]
    properties:
      title: { type: string, description: title, minLength: 1 }
      rating: { type: integer, description: from 1 to 5, minimum: 1 }
      pages: { type: integer, description: pages }
`
    const deps = testDeps({ '/project/minter.yaml': typedConfig })
    assert.throws(
      () => createEntry(deps, loadConfig(deps), { entity: 'book', given: { title: '', rating: 'great', pages: 'many' }, params: { slug: 'a' } }),
      {
        about: 'the entry does not match the schema of book',
        problems: ['"rating": must be an integer, not the text "great"', '"pages": must be an integer, not the text "many"', '"title": must not be empty']
      }
    )
  })

  it('refuses an entity that is not in the config', () => {
    const deps = testDeps(files)
    assert.throws(() => createEntry(deps, loadConfig(deps), { entity: 'ghost', given: {} }),
      /no schema for "ghost" — have log, person/)
  })
})

describe('what the caller leaves out', () => {
  const books = `
format: md
schema:
  book:
    x-location: "books/\${slug}.md"
    description: a book
    type: object
    required: [title]
    properties:
      title: { type: string, description: the title }
      status: { type: string, description: where it stands, enum: [want, reading], default: want }
      rating: { type: integer, description: from 1 to 5 }
      added: { type: string, description: the day it was added, default: "\${now:YYYY-MM-DD}" }
      tags: { type: array, items: { type: string }, description: labels }
      shelves: { type: array, items: { type: string }, description: where it stands, default: [home] }
      notes:
        type: string
        description: free notes
        x-content: true
        default: |
          ## Quotes

          ## Thoughts
`
  const create = (given: Given) => {
    const deps = testDeps({ '/project/minter.yaml': books })
    return createEntry(deps, loadConfig(deps), { entity: 'book', given, params: { slug: 'ubik' } })
  }

  it('gives a field its default, and every other field an empty value, as minter new does', () => {
    assert.equal(create({ title: 'Ubik' }).text,
      '---\ntitle: Ubik\nstatus: want\nrating:\nadded: 2026-09-28\ntags: []\nshelves:\n  - home\n---\n\n## Quotes\n\n## Thoughts\n')
  })

  it('keeps what the caller passed over the default, the body too', () => {
    const created = create({ title: 'Ubik', status: 'reading', added: '2026-01-01', shelves: ['work'], notes: 'my notes' })
    assert.equal(created.text, '---\ntitle: Ubik\nstatus: reading\nrating:\nadded: 2026-01-01\ntags: []\nshelves:\n  - work\n---\n\nmy notes\n')
  })

  it('says it wrote the defaults it gave', () => {
    assert.deepEqual(create({ title: 'Ubik' }).fields,
      { title: 'Ubik', status: 'want', added: '2026-09-28', shelves: ['home'], notes: '## Quotes\n\n## Thoughts\n' })
  })
})

describe('loadConfig', () => {
  it('reads format and entities', () => {
    const config = loadConfig(testDeps(files))
    assert.equal(config.format, 'md')
    assert.deepEqual(Object.keys(config.schema), ['log', 'person'])
    assert.equal(config.root, '/project')
    assert.equal(config.file, '/project/minter.yaml')
  })

  it('reads what YAML only warns about, such as a directive it does not know or an unknown tag, and prints nothing', () => {
    const deps = testDeps({ '/project/minter.yaml': `%YAML 1.3\n---\n${config.replace('format: md', 'format: !foo md')}` })
    let format: string | undefined
    assert.deepEqual(warned(() => { format = loadConfig(deps).format }), [])
    assert.equal(format, 'md')
  })

  it('takes the config named on the command line first', () => {
    const deps = testDeps({ ...files, '/elsewhere/minter.yaml': config })
    deps.config = '/elsewhere/minter.yaml'
    assert.equal(loadConfig(deps).file, '/elsewhere/minter.yaml')
  })

  it('then the directory MINTER_DIR names', () => {
    const deps = testDeps({ ...files, '/elsewhere/minter.yaml': config })
    deps.env = { MINTER_DIR: '/elsewhere' }
    assert.equal(loadConfig(deps).file, '/elsewhere/minter.yaml')
  })

  it('reads a MINTER_DIR that is not absolute from the working directory', () => {
    const deps = testDeps({ ...files, '/project/notes/minter.yaml': config })
    deps.env = { MINTER_DIR: 'notes' }
    assert.equal(loadConfig(deps).file, '/project/notes/minter.yaml')
    deps.env = { MINTER_DIR: 'nowhere' }
    assert.throws(() => loadConfig(deps), /^Error: no config found in \$MINTER_DIR \(\/project\/nowhere\)/)
  })

  it('then the working directory', () => {
    assert.equal(loadConfig(testDeps(files)).file, '/project/minter.yaml')
  })

  it('then the home directory', () => {
    const deps = testDeps({ '/home/.minter/minter.yaml': config })
    assert.equal(loadConfig(deps).file, '/home/.minter/minter.yaml')
    assert.equal(loadConfig(deps).root, '/home/.minter')
  })

  it('looks nowhere else, and says where it looked and what to do', () => {
    const deps = testDeps({ '/elsewhere/minter.yaml': config })
    assert.throws(() => loadConfig(deps), {
      message: [
        'no config found. Looked in:',
        '  /project/minter.yaml (or minter.yml)',
        '  /home/.minter/minter.yaml (or minter.yml)',
        'Create minter.yaml in one of these (minter help config shows how), or pass --config <path>.'
      ].join('\n')
    })
  })

  it('calls a --config file that is not there missing, rather than not found', () => {
    const deps = testDeps(files)
    deps.config = 'prod.yaml'
    assert.throws(() => loadConfig(deps), { message: '--config prod.yaml: no such file (/project/prod.yaml)' })
  })

  it('says MINTER_DIR is the only place it looked when that is set', () => {
    const deps = testDeps(files)
    deps.env = { MINTER_DIR: '/notes' }
    assert.throws(() => loadConfig(deps), {
      message: [
        'no config found in $MINTER_DIR (/notes): looked for minter.yaml and minter.yml.',
        'Create minter.yaml there, or unset MINTER_DIR to look in the working directory and ~/.minter.'
      ].join('\n')
    })
  })
})
