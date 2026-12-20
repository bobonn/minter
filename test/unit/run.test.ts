import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { run, type Result } from '../../src/cli/run.ts'
import { testDeps, type TestDeps } from '../helpers/memory.ts'

const metaschema = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../schemas/config.schema.json'), 'utf8'
)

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
        description: which kind it is
        enum: [draft, final]
        default: final
      content:
        type: string
        description: the entry itself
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
        description: the card
        x-content: true
`

const deps = (stdin = '', extra: Record<string, string> = {}): TestDeps => testDeps({
  '/project/minter.yaml': config,
  '/cli/schemas/config.schema.json': metaschema,
  ...extra
}, stdin)

describe('minter (no command)', () => {
  it('lists the commands', async () => {
    const result = await run([], deps())
    assert.equal(result.code, 0)
    assert.match(result.out.join('\n'), /minter <command>[\s\S]*new[\s\S]*validate[\s\S]*schema[\s\S]*help/)
  })

  it('fails on a command that does not exist', async () => {
    const result = await run(['nonsense'], deps())
    assert.equal(result.code, 1)
    assert.match(result.err.join('\n'), /no such command "nonsense"/)
    assert.match(result.out.join('\n'), /minter <command>/)
  })
})

/** Deps with no minter.yaml anywhere minter looks, or with the files given instead. */
const bare = (files: Record<string, string> = {}): TestDeps => testDeps({
  '/cli/schemas/config.schema.json': metaschema,
  ...files
})

describe('where the overview says the config comes from', () => {
  it('says MINTER_DIR, when set, is the only place looked in', async () => {
    const result = await run([], deps())
    assert.match(result.out.join('\n'), new RegExp([
      '--config <path> works with any command\\. Without it minter reads \\$MINTER_DIR/minter\\.yaml when',
      'MINTER_DIR is set, and otherwise \\./minter\\.yaml, then ~/\\.minter/minter\\.yaml\\.'
    ].join('\n')))
  })

  it('fits in 100 columns', async () => {
    const wide = (await run([], deps())).out.join('\n').split('\n').filter((line) => line.length > 100)
    assert.deepEqual(wide, [])
  })
})

describe('minter help config', () => {
  it('says how to write minter.yaml, with no config anywhere', async () => {
    const result = await run(['help', 'config'], bare())
    assert.equal(result.code, 0, result.err.join('\n'))
    const text = result.out.join('\n')
    for (const part of ['format: md', 'x-location', '${now:', '${uuid}', 'x-content', 'required:', 'default:', 'format: date', 'if:',
      'minter schema validate']) {
      assert.ok(text.includes(part), part)
    }
    assert.deepEqual(text.split('\n').filter((line) => line.length > 100), [])
  })

  it('gives the same text under --json', async () => {
    const text = (await run(['help', 'config'], bare())).out.join('\n')
    const json = JSON.parse((await run(['help', 'config', '--json'], bare())).out.join('\n')) as { topic: string, usage: string }
    assert.deepEqual(json, { topic: 'config', usage: text })
  })

  it('is named in the overview and in the help of help', async () => {
    assert.match((await run([], deps())).out.join('\n'), /minter help config for how to write minter\.yaml/)
    assert.match((await run(['help', 'help'], deps())).out.join('\n'), /config/)
  })
})

describe('minter without a usable config', () => {
  for (const argv of [[], ['--help'], ['help'], ['help', 'skill'], ['help', 'new'], ['new']]) {
    it(`still explains itself: minter ${argv.join(' ')}`, async () => {
      const result = await run(argv, bare())
      assert.equal(result.code, 0, result.err.join('\n'))
      assert.deepEqual(result.err, [])
    })
  }

  it('lists the commands and says how to get a config', async () => {
    const text = (await run([], bare())).out.join('\n')
    assert.match(text, /minter <command>[\s\S]*new[\s\S]*validate[\s\S]*schema[\s\S]*skill[\s\S]*help/)
    assert.match(text, /no config here yet:\ncreate minter\.yaml \(minter help config shows how\), or pass --config <path>/)
  })

  it('names the --config file that is not there, instead of suggesting --config', async () => {
    const result = await run(['--config', 'prod.yaml'], bare())
    assert.equal(result.code, 0, result.err.join('\n'))
    const text = result.out.join('\n')
    assert.match(text, /no config here yet:\n--config prod\.yaml: no such file \(\/project\/prod\.yaml\)/)
    assert.doesNotMatch(text, /or pass --config <path>/)
  })

  it('says a --config that is a folder is not a file', async () => {
    const result = await run(['validate', '--config', 'notes'], bare({ '/project/notes/minter.yaml': 'format: md\nschema: {}\n' }))
    assert.equal(result.code, 1)
    assert.equal(result.err.join('\n'), 'minter validate: --config notes: a folder, not a file — pass the path of its minter.yaml')
  })

  it('says MINTER_DIR is where it looked, when that is set', async () => {
    const deps = bare()
    deps.env = { MINTER_DIR: '/notes' }
    const text = (await run([], deps)).out.join('\n')
    assert.match(text, /no config here yet:\nno config found in \$MINTER_DIR \(\/notes\)[\s\S]*unset MINTER_DIR/)
  })

  it('says the same where a command lists the entities', async () => {
    const text = (await run(['help', 'new'], bare())).out.join('\n')
    assert.match(text, /<entity>\s+no config here yet: create minter\.yaml/)
  })

  it('names the options of minter new, with no entity at hand', async () => {
    const text = (await run(['help', 'new'], bare())).out.join('\n')
    assert.match(text, /<content>\s+the body; - reads it from stdin/)
    assert.match(text, /--<field> <value>\s+a field; repeat it for each item of a list/)
    assert.match(text, /--json\s+print the result as JSON/)
    assert.match(text, /--dry-run\s+print the entry instead of writing it/)
    assert.match(text, /already there is refused, not overwritten/)
  })

  it('says which files minter validate checks, and what it does with the rest', async () => {
    const text = (await run(['help', 'validate'], bare())).out.join('\n')
    assert.match(text, /each file whose path fits its x-location/)
    assert.match(text, /fit no location are listed and not checked/)
  })

  it('names the file and the reason when the config does not parse', async () => {
    const result = await run(['--help'], bare({ '/project/minter.yaml': 'format: md\nschema: [\n' }))
    assert.equal(result.code, 0)
    assert.match(result.out.join('\n'), /the config does not load:\n\/project\/minter\.yaml does not parse: /)
  })

  it('still refuses a command that needs the config, and says what to do', async () => {
    const result = await run(['new', 'log', 'text'], bare())
    assert.equal(result.code, 1)
    assert.match(result.err.join('\n'), /^minter new: no config found\. Looked in:\n/)
    assert.match(result.err.join('\n'), /\nCreate minter\.yaml in one of these \(minter help config shows how\), or pass --config <path>\.$/)
  })

  it('names the file when a command needs a config that does not parse', async () => {
    const result = await run(['validate'], bare({ '/project/minter.yaml': 'schema: [\n' }))
    assert.equal(result.code, 1)
    assert.match(result.err.join('\n'), /minter validate: \/project\/minter\.yaml does not parse: /)
  })
})

describe('-h, the short --help', () => {
  for (const prefix of [[], ['new'], ['new', 'log'], ['validate'], ['schema'], ['skill'], ['skill', 'install']]) {
    it(`answers as --help does: minter ${[...prefix, '-h'].join(' ')}`, async () => {
      const short = await run([...prefix, '-h'], deps())
      const long = await run([...prefix, '--help'], deps())
      assert.equal(short.code, 0, short.err.join('\n'))
      assert.deepEqual(short, long)
    })
  }

  for (const flag of ['--help', '-h']) {
    it(`explains help itself: minter help ${flag}`, async () => {
      const result = await run(['help', flag], deps())
      assert.equal(result.code, 0, result.err.join('\n'))
      assert.match(result.out.join('\n'), /^minter help \[<command> \| config \| <entity>\]/)
    })
  }
})

describe('minter --version', () => {
  const versioned = (): TestDeps => ({ ...bare(), version: '9.9.9' })

  for (const flag of ['--version', '-v']) {
    it(`prints the version, with no config: minter ${flag}`, async () => {
      const result = await run([flag], versioned())
      assert.deepEqual(result, { out: ['9.9.9'], err: [], code: 0 })
    })
  }

  it('answers machines with JSON', async () => {
    const result = await run(['--version', '--json'], versioned())
    assert.equal(result.code, 0)
    assert.deepEqual(JSON.parse(result.out.join('')), { version: '9.9.9' })
  })

  it('is listed in the overview', async () => {
    assert.match((await run([], versioned())).out.join('\n'), /minter --version prints the version/)
  })
})

describe('minter skill, which needs no config', () => {
  const skill = '---\nname: minter\ndescription: the skill\n---\n\nbody\n'
  const noConfig = (): TestDeps => bare({ '/cli/skill/SKILL.md': skill })

  it('installs for the agents named', async () => {
    const deps = noConfig()
    const result = await run(['skill', 'install', '--agents', 'claude', '--json'], deps)
    assert.equal(result.code, 0, result.err.join('\n'))
    assert.deepEqual(JSON.parse(result.out.join('')), [
      { agent: 'claude', path: '/project/.claude/skills/minter/SKILL.md', outcome: 'installed', dryRun: false }
    ])
    assert.equal(deps.fs.files.get('/project/.claude/skills/minter/SKILL.md'), skill)
  })

  it('installs under the home directory', async () => {
    const deps = noConfig()
    const result = await run(['skill', 'install', '--global', '--agents', 'claude'], deps)
    assert.equal(result.code, 0, result.err.join('\n'))
    assert.equal(deps.fs.files.get('/home/.claude/skills/minter/SKILL.md'), skill)
  })

  it('writes nothing on a dry run', async () => {
    const deps = noConfig()
    const result = await run(['skill', 'install', '--agents', 'claude', '--dry-run'], deps)
    assert.equal(result.code, 0, result.err.join('\n'))
    assert.equal(deps.fs.files.has('/project/.claude/skills/minter/SKILL.md'), false)
  })

  it('says on a dry run what it would do, not what it did', async () => {
    const deps = noConfig()
    deps.fs.write('/project/.gemini/skills/minter/SKILL.md', 'an older skill')
    const text = await run(['skill', 'install', '--agents', 'claude,gemini', '--dry-run'], deps)
    assert.deepEqual(text.out, [
      'would install: /project/.claude/skills/minter/SKILL.md (claude)',
      'would update: /project/.gemini/skills/minter/SKILL.md (gemini)'
    ])
    const json = await run(['skill', 'install', '--agents', 'claude', '--dry-run', '--json'], deps)
    assert.deepEqual(JSON.parse(json.out.join('\n')), [
      { agent: 'claude', path: '/project/.claude/skills/minter/SKILL.md', outcome: 'installed', dryRun: true }
    ])
  })
})

describe('fields that are numbers or booleans', () => {
  const tasks = `
format: md
schema:
  task:
    x-location: "tasks/\${name}.md"
    description: one task
    type: object
    additionalProperties: false
    required: [title]
    properties:
      title: { type: string, description: what to do, minLength: 1 }
      priority: { type: integer, description: how urgent, default: 2 }
      estimate: { type: number, description: hours }
      done: { type: boolean, description: finished }
      points: { type: array, items: { type: integer }, description: story points }
`
  const typedDeps = (files: Record<string, string> = {}): TestDeps => bare({ '/project/minter.yaml': tasks, ...files })

  it('writes what the options say, as numbers and booleans, and validates it', async () => {
    const deps = typedDeps()
    const made = await run(['new', 'task', '--name', 'a', '--title', 'T', '--priority', '3', '--estimate', '1.5',
      '--done', 'true', '--points', '1', '--points', '2'], deps)
    assert.equal(made.code, 0, made.err.join('\n'))
    assert.equal(deps.fs.files.get('/project/tasks/a.md'),
      '---\ntitle: T\npriority: 3\nestimate: 1.5\ndone: true\npoints:\n  - 1\n  - 2\n---\n')
    const checked = await run(['validate'], deps)
    assert.equal(checked.code, 0, checked.err.join('\n'))
  })

  it('fills the default and leaves the rest unset, which still validates', async () => {
    const deps = typedDeps()
    const made = await run(['new', 'task', '--name', 'b', '--title', 'T'], deps)
    assert.equal(made.code, 0, made.err.join('\n'))
    assert.match(deps.fs.files.get('/project/tasks/b.md') ?? '', /^---\ntitle: T\npriority: 2\nestimate:\ndone:\npoints: \[\]\n---\n$/)
    assert.equal((await run(['validate'], deps)).code, 0)
  })

  it('answers machines with the values as typed', async () => {
    const result = await run(['new', 'task', '--name', 'c', '--title', 'T', '--done', 'false', '--json'], typedDeps())
    assert.deepEqual(JSON.parse(result.out.join('')).fields, { title: 'T', priority: 2, done: false })
  })

  for (const [flag, value, message] of [
    ['--priority', 'high', '"priority": must be an integer, not the text "high"'],
    ['--estimate', 'soon', '"estimate": must be a number, not the text "soon"'],
    ['--done', 'yes', '"done": must be true or false, not the text "yes"']
  ]) {
    it(`refuses ${flag} ${value}, saying what it must be`, async () => {
      const deps = typedDeps()
      const result = await run(['new', 'task', '--name', 'd', '--title', 'T', flag!, value!], deps)
      assert.equal(result.code, 1)
      assert.equal(result.err.join('\n'), `minter new: ${message}`)
      assert.equal(deps.fs.files.has('/project/tasks/d.md'), false)
    })
  }

  it('lists every problem under what they are about, for people', async () => {
    const result = await run(['new', 'task', '--name', 'd', '--title', 'T', '--priority', 'high', '--estimate', 'soon'], typedDeps())
    assert.equal(result.code, 1)
    assert.deepEqual(result.err, [
      'minter new: the entry does not match the schema of task:',
      '  "priority": must be an integer, not the text "high"',
      '  "estimate": must be a number, not the text "soon"'
    ])
  })

  it('lists them for machines, one problem or many', async () => {
    const answer = async (...extra: string[]): Promise<unknown> =>
      JSON.parse((await run(['new', 'task', '--name', 'd', '--title', 'T', ...extra, '--json'], typedDeps())).out.join(''))
    assert.deepEqual(await answer('--priority', 'high', '--estimate', 'soon'), {
      error: 'the entry does not match the schema of task',
      problems: ['"priority": must be an integer, not the text "high"', '"estimate": must be a number, not the text "soon"']
    })
    assert.deepEqual(await answer('--priority', 'high'), {
      error: 'the entry does not match the schema of task',
      problems: ['"priority": must be an integer, not the text "high"']
    })
  })

  it('writes the list a list defaults to, and says it in help', async () => {
    const shelved = tasks.replace('      points: { type: array, items: { type: integer }, description: story points }',
      '      points: { type: array, items: { type: integer }, description: story points, default: [1, 2] }')
    const deps = typedDeps({ '/project/minter.yaml': shelved })
    const help = (await run(['help', 'task'], deps)).out.join('\n')
    assert.match(help, /--points\s+story points \(repeatable; integer; default \[1, 2\]\)/)
    const created = await run(['new', 'task', '--name', 'e', '--title', 'T', '--json'], deps)
    assert.deepEqual((JSON.parse(created.out.join('')) as { fields: object }).fields, { title: 'T', priority: 2, points: [1, 2] })
    const passed = await run(['new', 'task', '--name', 'f', '--title', 'T', '--points', '5', '--json'], deps)
    assert.deepEqual((JSON.parse(passed.out.join('')) as { fields: object }).fields, { title: 'T', priority: 2, points: [5] })
  })

  it('says what each field takes in help', async () => {
    const text = (await run(['help', 'task'], typedDeps())).out.join('\n')
    assert.match(text, /--priority\s+how urgent \(integer; default 2\)/)
    assert.match(text, /--estimate\s+hours \(number\)/)
    assert.match(text, /--done\s+finished \(true \| false\)/)
    assert.match(text, /--points\s+story points \(repeatable; integer\)/)
  })

  it('says in help how a field of a format is written', async () => {
    const dated = tasks.replace('      done: { type: boolean, description: finished }',
      '      done: { type: boolean, description: finished }\n      due: { type: string, description: the last day, format: date }\n' +
      '      mail: { type: string, description: who to tell, format: email }')
    const text = (await run(['help', 'task'], typedDeps({ '/project/minter.yaml': dated }))).out.join('\n')
    assert.match(text, /--due\s+the last day \(date: YYYY-MM-DD\)/)
    assert.match(text, /--mail\s+who to tell \(email\)/)
    const json = JSON.parse((await run(['help', 'task', '--json'], typedDeps({ '/project/minter.yaml': dated }))).out.join('')) as
      { fields: Array<{ name: string, format?: string }> }
    assert.equal(json.fields.find((field) => field.name === 'due')?.format, 'date')
  })

  it('says in help the bounds a field keeps to', async () => {
    const bounded = tasks.replace('      done: { type: boolean, description: finished }',
      '      done: { type: boolean, description: finished }\n' +
      '      stars: { type: integer, description: how good, minimum: 1, maximum: 5 }\n' +
      '      share: { type: number, description: what part, exclusiveMinimum: 0, maximum: 1 }\n' +
      '      code: { type: string, description: a code, minLength: 3, maxLength: 8, pattern: "^[a-z]+$" }\n' +
      '      nick: { type: string, description: a nickname, maxLength: 20 }\n' +
      '      scores: { type: array, items: { type: integer, minimum: 0 }, description: scores, minItems: 2, maxItems: 4 }')
    const text = (await run(['help', 'task'], typedDeps({ '/project/minter.yaml': bounded }))).out.join('\n')
    assert.match(text, /--stars\s+how good \(integer; 1 to 5\)/)
    assert.match(text, /--share\s+what part \(number; above 0, at most 1\)/)
    assert.match(text, /--code\s+a code \(3 to 8 characters; matches \^\[a-z\]\+\$\)/)
    assert.match(text, /--nick\s+a nickname \(at most 20 characters\)/)
    assert.match(text, /--scores\s+scores \(repeatable; integer; at least 0; 2 to 4 items\)/)
    const json = JSON.parse((await run(['help', 'task', '--json'], typedDeps({ '/project/minter.yaml': bounded }))).out.join('')) as
      { fields: Array<{ name: string, minimum?: number, maximum?: number }> }
    const stars = json.fields.find((field) => field.name === 'stars')
    assert.deepEqual([stars?.minimum, stars?.maximum], [1, 5])
  })

  it('asks to fill a required field that is not text, whether the option is missing or the key is bare', async () => {
    const deps = typedDeps({
      '/project/minter.yaml': tasks.replace('required: [title]', 'required: [title, estimate]'),
      '/project/tasks/bare.md': '---\ntitle: T\nestimate:\n---\n',
      '/project/tasks/gone.md': '---\ntitle: T\n---\n'
    })
    const made = await run(['new', 'task', '--name', 'e', '--title', 'T'], deps)
    assert.equal(made.err.join('\n'), 'minter new: "estimate": must not be empty')
    const checked = (await run(['validate'], deps)).err.join('\n')
    assert.match(checked, /bare\.md: "estimate": must not be empty/)
    assert.match(checked, /gone\.md: no key "estimate"/)
  })

  it('tells how to fix a stored value of the wrong type', async () => {
    const deps = typedDeps({ '/project/tasks/h.md': '---\ntitle: 01\npriority: "3"\n---\n' })
    const result = await run(['validate'], deps)
    assert.equal(result.code, 1)
    const text = result.err.join('\n')
    assert.match(text, /h\.md: "title": read as the number 1, not as text — put the value in quotes/)
    assert.match(text, /h\.md: "priority": must be an integer, not the text "3"/)
  })
})

describe('minter new', () => {
  it('writes an entry and prints its path from the working directory', async () => {
    const context = deps()
    const result = await run(['new', 'log', 'the body of the entry'], context)
    assert.equal(result.code, 0)
    assert.deepEqual(result.out, ['log/20260928T173045123Z.md'])
    assert.match(context.fs.files.get('/project/log/20260928T173045123Z.md')!, /^---\nkind: final\n---\n\nthe body of the entry\n$/)
  })

  it('prints the whole path of an entry outside the working directory', async () => {
    const context = deps()
    context.cwd = '/elsewhere'
    context.config = '/project/minter.yaml'
    const result = await run(['new', 'log', 'the body'], context)
    assert.deepEqual(result.out, ['/project/log/20260928T173045123Z.md'])
  })

  it('takes the body from stdin when the argument is -', async () => {
    const context = deps('from stdin\n')
    const result = await run(['new', 'log', '-'], context)
    assert.match(context.fs.files.get(`/project/${result.out[0]!}`)!, /\n\nfrom stdin\n$/)
  })

  /** Deps whose stdin never ends, as a pipe nobody closes, and that count how often it was read. */
  const openStdin = (): TestDeps & { reads: number } => {
    const context = Object.assign(deps(), { reads: 0 })
    context.readStdin = async () => { context.reads++; return await new Promise<string>(() => {}) }
    return context
  }
  const settled = async (pending: Promise<Result>): Promise<Result | 'hung'> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const hung = new Promise<'hung'>((done) => { timer = setTimeout(() => done('hung'), 500) })
    try {
      return await Promise.race([pending, hung])
    } finally {
      clearTimeout(timer)
    }
  }

  for (const argv of [['new', 'log'], ['new', 'log', 'a', '-', 'b'], ['new', 'log', '--content', '-']]) {
    it(`leaves stdin alone without a lone - for the body: minter ${argv.join(' ')}`, async () => {
      const context = openStdin()
      const result = await settled(run(argv, context))
      assert.notEqual(result, 'hung')
      assert.equal(context.reads, 0)
    })
  }

  it('writes the words around a - as they are, and a --content of - as a dash', async () => {
    const context = deps('from stdin\n')
    const words = await run(['new', 'log', 'a', '-', 'b'], context)
    assert.match(context.fs.files.get(`/project/${words.out[0]!}`)!, /\n\na - b\n$/)
    const flag = await run(['new', 'log', '--content', '-', '--dry-run'], deps('from stdin\n'))
    assert.match(flag.out.join('\n'), /\n\n-\n$/)
  })

  it('refuses a body given both as an argument and as its option', async () => {
    const context = deps()
    const result = await run(['new', 'log', '--content', 'one', 'two'], context)
    assert.equal(result.code, 1)
    assert.deepEqual(result.err, ['minter new: the body is given twice, as an argument and as --content — give it once'])
    assert.equal(context.fs.files.size, 2)
  })

  it('refuses an argument when the entity has no body to put it in', async () => {
    const context = testDeps({
      '/project/minter.yaml': config.replace(/\n {8}x-content: true/g, '')
    })
    const result = await run(['new', 'person', '--name', 'a', '--title', 'Dev', 'dune'], context)
    assert.equal(result.code, 1)
    assert.deepEqual(result.err, ['minter new: unexpected argument "dune" — person has no body field; give fields as --<field> <value>'])
  })

  it('fills a location placeholder from its option', async () => {
    const context = deps()
    const result = await run(['new', 'person', '--name', 'someone', '--title', 'Dev', 'the body'], context)
    assert.deepEqual(result.out, ['people/someone.md'])
  })

  it('refuses a value of the path that would leave its directory, and writes nothing', async () => {
    const context = deps()
    const result = await run(['new', 'person', '--name', '../../escaped', '--title', 'Dev', 'the body'], context)
    assert.equal(result.code, 1)
    assert.equal(result.err.join('\n'),
      'minter new: "name" is used in the file path and cannot contain "/", "\\", ":" or control characters, or be "." or ".." — got "../../escaped"')
    assert.deepEqual([...context.fs.files.keys()].filter((path) => path.endsWith('.md')), [])
  })

  it('refuses when the location has nothing to fill it', async () => {
    const result = await run(['new', 'person', '--title', 'Dev', 'the body'], deps())
    assert.equal(result.code, 1)
    assert.match(result.err.join(''), /missing --name, the location needs it/)
  })

  it('refuses a value the schema does not allow', async () => {
    const context = deps()
    const result = await run(['new', 'log', '--kind', 'unlisted', 'the body'], context)
    assert.equal(result.code, 1)
    assert.match(result.err.join(''), /not one of draft \| final/)
    assert.equal(context.fs.files.size, 2)
  })

  it('prints without writing on a dry run', async () => {
    const context = deps()
    const result = await run(['new', 'log', 'the body', '--dry-run'], context)
    assert.equal(result.code, 0)
    assert.equal(context.fs.files.size, 2)
    assert.match(result.out.join(''), /kind: final/)
  })

  it('answers machines with JSON', async () => {
    const result = await run(['new', 'log', 'the body', '--json', '--dry-run'], deps())
    const payload = JSON.parse(result.out[0]!) as { entity: string, dryRun: boolean }
    assert.equal(payload.entity, 'log')
    assert.equal(payload.dryRun, true)
  })

  it('lists the entities when asked for none', async () => {
    const result = await run(['new'], deps())
    assert.match(result.out.join(''), /one of: log, person/)
  })
})

describe('--config', () => {
  const other = config.replace('x-location: "people/${name}.md"', 'x-location: "elsewhere/${name}.md"')

  it('takes the config it names, wherever it stands before --', async () => {
    for (const argv of [
      ['--config', '/other/minter.yaml', 'new', 'person', '--name', 'a', '--title', 'Dev', 'body'],
      ['new', 'person', '--config=/other/minter.yaml', '--name', 'a', '--title', 'Dev', 'body']
    ]) {
      const context = deps('', { '/other/minter.yaml': other })
      const result = await run(argv, context)
      assert.deepEqual(result.out, ['/other/elsewhere/a.md'], result.err.join('\n'))
    }
  })

  for (const argv of [['validate', '--config'], ['validate', '--config='], ['validate', '--config', '--bogus'], ['--config'], ['--config', '--', 'validate']]) {
    it(`refuses --config without a path: minter ${argv.join(' ')}`, async () => {
      const result = await run(argv, deps())
      assert.equal(result.code, 1)
      assert.deepEqual(result.out, [])
      assert.deepEqual(result.err, ['minter: --config needs a path: --config <path> or --config=<path>'])
    })
  }

  for (const after of [['--config', 'other.yaml'], ['--config=other.yaml']]) {
    it(`leaves ${after.join(' ')} after -- to the command, as text`, async () => {
      const context = deps('', { '/project/other.yaml': other })
      const result = await run(['new', 'person', '--name', 'b', '--title', 'Dev', '--', ...after], context)
      assert.deepEqual(result.out, ['people/b.md'], result.err.join('\n'))
      assert.match(context.fs.files.get('/project/people/b.md') ?? '', new RegExp(`\n\n${after.join(' ')}\n$`))
    })
  }
})

describe('help as JSON', () => {
  const commands = ['new', 'validate', 'schema', 'skill', 'help']
  const answer = async (argv: string[], context = deps()): Promise<Record<string, unknown>> => {
    const result = await run(argv, context)
    assert.equal(result.code, 0, result.err.join('\n') + result.out.join('\n'))
    return JSON.parse(result.out.join('\n')) as Record<string, unknown>
  }

  for (const argv of [['help', '--json'], ['--json'], ['--help', '--json']]) {
    it(`lists the commands and entities: minter ${argv.join(' ')}`, async () => {
      const listed = await answer(argv)
      assert.deepEqual((listed.commands as Array<{ name: string }>).map((one) => one.name), commands)
      assert.ok((listed.commands as Array<{ summary: string }>).every((one) => one.summary.length > 0))
      assert.deepEqual(listed.entities, ['log', 'person'])
    })
  }

  it('says why there are no entities where there is no config', async () => {
    const listed = await answer(['help', '--json'], bare())
    assert.deepEqual(listed.entities, [])
    assert.match(String(listed.problem), /^no config here yet: /)
  })

  for (const argv of [['help', 'new', '--json'], ['new', '--help', '--json'], ['new', '--json'], ['help', '--help', '--json']]) {
    it(`gives a command's usage: minter ${argv.join(' ')}`, async () => {
      const usage = await answer(argv)
      assert.deepEqual(Object.keys(usage), ['command', 'usage'])
      assert.match(String(usage.usage), new RegExp(`^minter ${String(usage.command)} `))
    })
  }

  for (const [command, argv] of [
    ['validate', ['validate', '--help', '--json']],
    ['schema', ['schema', '--json']],
    ['skill', ['skill', '--json']]
  ] as Array<[string, string[]]>) {
    it(`gives the usage of ${command} when asked for help or for nothing it can do`, async () => {
      assert.equal((await answer(argv)).command, command)
    })
  }

  for (const argv of [['help', 'person', '--json'], ['new', 'person', '--help', '--json']]) {
    it(`describes an entity with all minter new needs: minter ${argv.join(' ')}`, async () => {
      const fields = JSON.parse((await run(['schema', 'person', '--json'], deps())).out.join('\n')) as unknown
      assert.deepEqual(await answer(argv), {
        entity: 'person',
        description: 'one card per person',
        location: 'people/${name}.md',
        options: [{ name: 'name', description: 'part of the location', required: true }],
        fields
      })
    })
  }

  it('answers an unknown topic with a JSON error', async () => {
    const result = await run(['help', 'ghost', '--json'], deps())
    assert.equal(result.code, 1)
    assert.deepEqual(JSON.parse(result.out.join('')), { error: 'no command or entity "ghost"' })
  })

  for (const argv of [['--help', '--bogus'], ['--json', '--bogus']]) {
    it(`refuses an option the overview does not take, as any command does: minter ${argv.join(' ')}`, async () => {
      const result = await run(argv, deps())
      assert.equal(result.code, 1)
      assert.match([...result.out, ...result.err].join('\n'), /unknown option \\?"--bogus\\?" — have --json, --help/)
    })
  }

  it('leaves help as text without --json', async () => {
    assert.match((await run(['help', 'person'], deps())).out.join('\n'), /^person\n\none card per person/)
  })
})

describe('--json when something goes wrong', () => {
  for (const [argv, context] of [
    [['new', 'person', '--name', 'a', '--json'], deps],
    [['new', 'ghost', '--json'], deps],
    [['new', 'log', '--bogus', '--json'], deps],
    [['validate', 'ghost', '--json'], deps],
    [['schema', 'ghost', '--json'], deps],
    [['skill', 'install', '--agents', 'emacs', '--json'], deps],
    [['frobnicate', '--json'], deps],
    [['validate', '--json', '--config'], deps],
    [['validate', '--config', '--json'], deps],
    [['validate', '--json'], () => bare()]
  ] as Array<[string[], () => TestDeps]>) {
    it(`answers with one JSON error on stdout and nothing on stderr: minter ${argv.join(' ')}`, async () => {
      const result = await run(argv, context())
      assert.equal(result.code, 1)
      assert.deepEqual(result.err, [])
      const answer = JSON.parse(result.out.join('\n')) as Record<string, unknown>
      assert.ok(Object.keys(answer).every((key) => ['error', 'problems'].includes(key)), Object.keys(answer).join())
      assert.ok(typeof answer.error === 'string' && answer.error.length > 0)
    })
  }

  it('says in the error what it says to people, without the command in front', async () => {
    const result = await run(['new', 'ghost', '--json'], deps())
    assert.deepEqual(JSON.parse(result.out.join('')), { error: 'no schema for "ghost" — have log, person' })
    const unknown = await run(['frobnicate', '--json'], deps())
    assert.deepEqual(JSON.parse(unknown.out.join('')),
      { error: 'no such command "frobnicate" — have new, validate, schema, skill, help' })
  })

  it('leaves a --json after -- to the command, as text', async () => {
    const context = deps()
    const result = await run(['new', 'log', '--', '--json'], context)
    assert.deepEqual(result.out, ['log/20260928T173045123Z.md'])
    assert.match(context.fs.files.get('/project/log/20260928T173045123Z.md')!, /\n\n--json\n$/)
  })

  it('still tells people in text', async () => {
    const result = await run(['new', 'ghost'], deps())
    assert.deepEqual(result.err, ['minter new: no schema for "ghost" — have log, person'])
  })
})

describe('options a command does not take', () => {
  it('names the unknown option and the ones the command has', async () => {
    const created = await run(['new', 'person', '--name', 'a', '--colour', 'red'], deps())
    assert.deepEqual(created.err, ['minter new: unknown option "--colour" — have --title, --content, --name, --json, --dry-run, --help'])
    const checked = await run(['validate', '-x'], deps())
    assert.deepEqual(checked.err, ['minter validate: unknown option "-x" — have --json, --help'])
  })

  it('says an option needs a value', async () => {
    const result = await run(['new', 'person', '--name', 'a', '--title'], deps())
    assert.deepEqual(result.err, ['minter new: --title needs a value: --title <value>'])
  })
})

describe('minter validate', () => {
  it('reports a clean set', async () => {
    const context = deps('', { '/project/log/20260928T173045123Z.md': '---\nkind: draft\n---\n\nthe body\n' })
    const result = await run(['validate'], context)
    assert.equal(result.code, 0)
    assert.deepEqual(result.out, ['log, person: 1 entry, all valid'])
  })

  it('lists the files that fit no location, and still exits 0', async () => {
    const context = deps('', {
      '/project/log/20260928T173045123Z.md': '---\nkind: draft\n---\n\nthe body\n',
      '/project/log/notes.md': 'by hand',
      '/project/people/sub/someone.md': 'one folder too deep'
    })
    const text = await run(['validate'], context)
    assert.equal(text.code, 0)
    assert.deepEqual(text.out, [
      'log, person: 1 entry, all valid',
      '\n2 files fit no location and were not checked:\n  log/notes.md\n  people/sub/someone.md'
    ])
    const json = await run(['validate', '--json'], context)
    assert.equal(json.code, 0)
    assert.deepEqual(JSON.parse(json.out.join('')), {
      checked: 1, problems: [], strays: ['/project/log/notes.md', '/project/people/sub/someone.md']
    })
  })

  it('lists them after the problems too', async () => {
    const result = await run(['validate'], deps('', {
      '/project/log/20260928T173045123Z.md': '---\nkind: unlisted\n---\n',
      '/project/log/notes.md': 'by hand'
    }))
    assert.equal(result.code, 1)
    assert.deepEqual(result.err.slice(-2), [
      '\n1 problem in 1 of 1 entry',
      '\n1 file fits no location and was not checked:\n  log/notes.md'
    ])
  })

  it('exits 1 and names the file when something is off', async () => {
    const context = deps('', { '/project/log/20260928T173045123Z.md': '---\nkind: unlisted\n---\n' })
    const result = await run(['validate'], context)
    assert.equal(result.code, 1)
    assert.match(result.err[0]!, /20260928T173045123Z\.md: "kind": not one of/)
    assert.match(result.err.at(-1)!, /1 problem/)
  })

  it('goes on past a file that does not parse, naming it, in text and in JSON', async () => {
    const files = {
      '/project/log/20260928T173045123Z.md': '---\nkind: [unclosed\n---\n',
      '/project/log/20260928T173045124Z.md': '---\nkind: unlisted\n---\n'
    }
    const text = await run(['validate'], deps('', files))
    assert.equal(text.code, 1)
    assert.match(text.err[0]!, /20260928T173045123Z\.md: front matter does not parse at line 2, column 16: /)
    assert.match(text.err[1]!, /20260928T173045124Z\.md: "kind": not one of/)
    assert.match(text.err.at(-1)!, /2 problems/)

    const json = await run(['validate', '--json'], deps('', files))
    assert.equal(json.code, 1)
    const report = JSON.parse(json.out.join('')) as { checked: number, problems: Array<{ path: string }> }
    assert.equal(report.checked, 2)
    assert.deepEqual(report.problems.map((problem) => problem.path), [
      '/project/log/20260928T173045123Z.md', '/project/log/20260928T173045124Z.md'
    ])
  })

  it('names each file from the working directory, and counts the entries at fault', async () => {
    const result = await run(['validate'], deps('', {
      '/project/log/20260928T173045123Z.md': '---\nkind: unlisted\ncolour: red\n---\n',
      '/project/log/20260928T173045124Z.md': '---\nkind: maybe\n---\n',
      '/project/log/20260928T173045125Z.md': '---\nkind: draft\n---\n'
    }))
    assert.equal(result.code, 1)
    assert.deepEqual(result.err, [
      'log/20260928T173045123Z.md: unknown field "colour"',
      'log/20260928T173045123Z.md: "kind": not one of draft | final',
      'log/20260928T173045124Z.md: "kind": not one of draft | final',
      '\n3 problems in 2 of 3 entries'
    ])
  })

  it('keeps whole the path of a file outside the working directory', async () => {
    const result = await run(['validate'], deps('', {
      '/project/minter.yaml': config.replace('x-location: "log/', 'x-location: "../vault/log/'),
      '/vault/log/20260928T173045123Z.md': '---\nkind: unlisted\n---\n'
    }))
    assert.deepEqual(result.err, ['/vault/log/20260928T173045123Z.md: "kind": not one of draft | final', '\n1 problem in 1 of 1 entry'])
  })

  it('counts a folder it could not read apart from the entries, in text and in JSON', async () => {
    const context = deps('', { '/project/log/20260928T173045123Z.md': '---\nkind: draft\n---\n', '/project/log/locked/x.txt': '' })
    const list = context.fs.list
    context.fs.list = (dir) => {
      if (dir === '/project/log/locked') throw new Error(`EACCES: permission denied, scandir '${dir}'`)
      return list(dir)
    }
    const text = await run(['validate'], context)
    assert.equal(text.code, 1)
    assert.deepEqual(text.err, [
      "log/locked: cannot read the folder: EACCES: permission denied, scandir '/project/log/locked'",
      '\n1 problem in 0 of 1 entry and in 1 folder it could not read'
    ])
    const json = await run(['validate', '--json'], context)
    assert.equal(json.code, 1)
    assert.deepEqual(JSON.parse(json.out.join('')), {
      checked: 1,
      problems: [{ entity: 'log', path: '/project/log/locked', problem: "cannot read the folder: EACCES: permission denied, scandir '/project/log/locked'" }],
      strays: []
    })
  })

  it('checks one entity when named', async () => {
    const context = deps('', { '/project/log/20260928T173045123Z.md': '---\nkind: draft\n---\n' })
    const result = await run(['validate', 'log'], context)
    assert.deepEqual(result.out, ['log: 1 entry, all valid'])
  })
})

describe('minter schema', () => {
  it('prints the schema of an entity', async () => {
    const result = await run(['schema', 'log'], deps())
    assert.match(result.out.join(''), /^log:\n {2}x-location:/)
  })

  it('prints its fields as JSON', async () => {
    const result = await run(['schema', 'log', '--json'], deps())
    const fields = JSON.parse(result.out[0]!) as Array<{ name: string }>
    assert.deepEqual(fields.map((field) => field.name), ['kind', 'content'])
  })

  it('validates the config', async () => {
    const result = await run(['schema', 'validate'], deps())
    assert.equal(result.code, 0)
    assert.match(result.out[0]!, /minter\.yaml: valid — format md, 2 entities/)
  })

  describe('validate', () => {
    const broken = config.replace('        default: final\n', '        default: unlisted\n')

    it('answers machines with JSON when the config is sound', async () => {
      const result = await run(['schema', 'validate', '--json'], deps())
      assert.equal(result.code, 0, result.err.join('\n'))
      assert.deepEqual(JSON.parse(result.out.join('')),
        { file: '/project/minter.yaml', format: 'md', entities: ['log', 'person'], problems: [] })
    })

    it('answers machines with JSON and code 1 when it is not', async () => {
      const result = await run(['schema', 'validate', '--json'], deps('', { '/project/minter.yaml': broken }))
      assert.equal(result.code, 1)
      assert.deepEqual(result.err, [])
      assert.deepEqual(JSON.parse(result.out.join('')).problems,
        [{ at: 'schema.log.properties.kind.default', problem: '"unlisted" is not one of draft | final' }])
    })

    it('tells people the same in lines', async () => {
      const result = await run(['schema', 'validate'], deps('', { '/project/minter.yaml': broken }))
      assert.equal(result.code, 1)
      assert.deepEqual(result.err, ['schema.log.properties.kind.default: "unlisted" is not one of draft | final', '\n1 problem'])
    })
  })

  it('refuses an entity that is not there', async () => {
    const result = await run(['schema', 'ghost'], deps())
    assert.equal(result.code, 1)
    assert.match(result.err.join(''), /no schema for "ghost" — have log, person/)
  })
})

describe('minter help', () => {
  it('lists once a field the location also takes, and says it is part of the location', async () => {
    const named = bare({ '/project/minter.yaml': `
format: md
schema:
  thing:
    description: one thing
    x-location: "things/\${name}.md"
    type: object
    properties:
      name: { type: string, description: what it is called }
` })
    for (const argv of [['help', 'thing'], ['new', 'thing', '--help']]) {
      const text = (await run(argv, named)).out.join('\n')
      assert.equal(text.match(/--name/g)?.length, 1, text)
      assert.match(text, /--name\s+what it is called \(required; part of the location\)/)
    }
  })

  it('explains a command', async () => {
    const result = await run(['help', 'new'], deps())
    assert.match(result.out.join(''), /minter new <entity> \[<content> \| -\] \[options\]/)
  })

  it('explains an entity, with the options its location needs', async () => {
    const result = await run(['help', 'person'], deps())
    const text = result.out.join('')
    assert.match(text, /--title\s+job title \(required\)/)
    assert.match(text, /--name\s+part of the location \(required\)/)
  })

  it('does not ask for a field its default fills, while --json keeps both', async () => {
    const text = (await run(['help', 'log'], deps())).out.join('\n')
    assert.match(text, /--kind\s+which kind it is \(draft \| final; default final\)/)
    const json = JSON.parse((await run(['help', 'log', '--json'], deps())).out.join('')) as
      { fields: Array<{ name: string, required?: boolean, default?: string }> }
    const kind = json.fields.find((field) => field.name === 'kind')
    assert.equal(kind?.required, true)
    assert.equal(kind?.default, 'final')
  })

  it('opens with what the entity is for', async () => {
    const result = await run(['help', 'person'], deps())
    assert.match(result.out.join(''), /^person\n\none card per person\n\nfields\n/)
  })

  it('marks the body as the default argument', async () => {
    const result = await run(['help', 'log'], deps())
    assert.match(result.out.join(''), /--content\s+the entry itself \(default argument\)/)
  })
})

describe('names every object has, such as toString', () => {
  const written = (context: TestDeps): string[] =>
    [...context.fs.files.keys()].filter((path) => path.startsWith('/project/') && path !== '/project/minter.yaml')

  for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
    it(`takes "${name}" for no command and no entity`, async () => {
      const context = deps()
      const command = await run([name, '--json'], context)
      assert.deepEqual(JSON.parse(command.out.join('')),
        { error: `no such command "${name}" — have new, validate, schema, skill, help` })
      for (const args of [['new', name], ['validate', name], ['schema', name], ['help', name]]) {
        const result = await run([...args, '--json'], context)
        assert.equal(result.code, 1, args.join(' '))
        assert.match((JSON.parse(result.out.join('')) as { error: string }).error, new RegExp(`(entity|schema for) "${name}"`), args.join(' '))
      }
      assert.deepEqual(written(context), [])
    })
  }

  const named = `
format: md
schema:
  thing:
    description: a thing
    x-location: "things/\${slug}.md"
    type: object
    additionalProperties: false
    properties:
      constructor:
        type: string
        description: who made it
      toString:
        type: string
        description: how it reads
        x-content: true
`

  it('works with fields named after them, as with any other', async () => {
    const context = deps('', { '/project/minter.yaml': named })
    const help = await run(['help', 'thing'], context)
    assert.doesNotMatch(help.out.join('\n'), /required for/)
    const bare = await run(['new', 'thing', '--slug', 'a', '--json'], context)
    assert.equal(bare.code, 0, bare.out.join(''))
    assert.equal(context.fs.files.get('/project/things/a.md'), '---\nconstructor:\n---\n')
    const filled = await run(['new', 'thing', 'it reads well', '--slug', 'b', '--constructor', 'me', '--json'], context)
    assert.deepEqual((JSON.parse(filled.out.join('')) as { fields: object }).fields, { constructor: 'me', toString: 'it reads well' })
    const checked = await run(['validate', '--json'], context)
    assert.deepEqual(JSON.parse(checked.out.join('')), { checked: 2, problems: [], strays: [] })
  })

  it('takes one in a location for an option, as any other name', async () => {
    const context = deps('', { '/project/minter.yaml': named.replace('things/\${slug}.md', 'things/\${toString}.md').replace(/\n {8}x-content: true/, '') })
    const result = await run(['new', 'thing', '--toString', 'a', '--json'], context)
    assert.equal((JSON.parse(result.out.join('')) as { path: string }).path, '/project/things/a.md')
    const missing = await run(['new', 'thing', '--json'], context)
    assert.deepEqual(JSON.parse(missing.out.join('')), { error: 'missing --toString, the location needs it' })
  })

  it('refuses one for a format', async () => {
    const result = await run(['new', 'log', '--json'], deps('', { '/project/minter.yaml': config.replace('format: md', 'format: toString') }))
    assert.deepEqual(JSON.parse(result.out.join('')), { error: 'unknown format "toString" — have md' })
  })
})

describe('characters that steer a terminal', () => {
  const steering = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/

  it('are shown as escapes in text, never sent', async () => {
    const result = await run(['new', '\u001b[31mghost\u007f'], deps())
    assert.deepEqual(result.err, ['minter new: no schema for "\\u001b[31mghost\\u007f" — have log, person'])
  })

  it('are escapes in JSON too, which read back as the same text', async () => {
    const result = await run(['new', '\u009b31mghost', '--json'], deps())
    const text = result.out.join('')
    assert.doesNotMatch(text, steering)
    assert.equal((JSON.parse(text) as { error: string }).error, 'no schema for "\u009b31mghost" — have log, person')
  })

  it('leave line breaks and tabs as they are', async () => {
    const result = await run(['new', 'log', 'a\tb\nc', '--dry-run'], deps())
    assert.match(result.out.join('\n'), /\n\na\tb\nc\n/)
  })
})
