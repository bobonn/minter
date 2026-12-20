import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadConfig } from '../../src/app/config.ts'
import { entryPaths, validateEntries } from '../../src/app/validateEntries.ts'
import { testDeps } from '../helpers/memory.ts'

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
      content:
        type: string
        description: body
        x-content: true
  task:
    x-location: "groups/\${group}/items/\${item}/README.md"
    description: a unit of work
    type: object
    additionalProperties: false
    required: [status]
    properties:
      status:
        type: string
        description: state
        minLength: 1
      content:
        type: string
        description: body
        x-content: true
`

const entry = (kind: string): string => `---\nkind: ${kind}\n---\n\nthe body\n`

const files = {
  '/project/minter.yaml': config,
  '/project/log/20260928T173045123Z.md': entry('draft'),
  '/project/log/20260928T173045124Z.md': entry('final'),
  '/project/log/README.md': '# Log\n',
  '/project/log/_template.md': '---\nsource:\n---\n',
  '/project/log/notes.md': entry('draft'),
  '/project/groups/first/items/second/README.md': '---\nstatus: in progress\n---\n\nthe body\n'
}

describe('entryPaths', () => {
  const deps = testDeps(files)
  const loaded = loadConfig(deps)

  it('takes the files the location would have written', () => {
    assert.deepEqual(entryPaths(deps, loaded, 'log').files, [
      '/project/log/20260928T173045123Z.md',
      '/project/log/20260928T173045124Z.md'
    ])
  })

  it('ignores a file whose name the location could not produce', () => {
    assert.ok(!entryPaths(deps, loaded, 'log').files.includes('/project/log/notes.md'))
  })

  it('ignores README and templates, because the location could not have named them', () => {
    const found = entryPaths(deps, loaded, 'log').files
    assert.ok(!found.some((path) => path.endsWith('README.md') || path.includes('_template')))
  })

  it('walks into nested locations', () => {
    assert.deepEqual(entryPaths(deps, loaded, 'task').files, ['/project/groups/first/items/second/README.md'])
  })

  it('finds entries a location points to outside the config directory', () => {
    const outside = config.replace('x-location: "log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"',
      'x-location: "../vault/log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"')
    const deps = testDeps({
      '/project/minter.yaml': outside,
      '/vault/log/20260928T173045123Z.md': entry('draft')
    })
    assert.deepEqual(entryPaths(deps, loadConfig(deps), 'log').files, ['/vault/log/20260928T173045123Z.md'])
  })

  it('is empty when the location does not exist yet', () => {
    const bare = testDeps({ '/project/minter.yaml': config })
    assert.deepEqual(entryPaths(bare, loadConfig(bare), 'log').files, [])
  })
})

describe('validateEntries', () => {
  it('counts what it checked and finds nothing wrong', () => {
    const deps = testDeps(files)
    const report = validateEntries(deps, loadConfig(deps))
    assert.equal(report.checked, 3)
    assert.deepEqual(report.problems, [])
  })

  it('checks one entity when asked', () => {
    const deps = testDeps(files)
    assert.equal(validateEntries(deps, loadConfig(deps), 'task').checked, 1)
  })

  it('reports a bad value with its path', () => {
    const broken = { ...files, '/project/log/20260928T173045125Z.md': entry('unlisted') }
    const deps = testDeps(broken)
    const report = validateEntries(deps, loadConfig(deps))
    assert.equal(report.problems.length, 1)
    assert.deepEqual(report.problems[0], {
      entity: 'log',
      path: '/project/log/20260928T173045125Z.md',
      problem: '"kind": not one of draft | final'
    })
  })

  it('takes an empty body where the schema allows one', () => {
    const empty = { ...files, '/project/log/20260928T173045126Z.md': '---\nkind: draft\n---\n' }
    const deps = testDeps(empty)
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'log').problems, [])
  })

  describe('the body', () => {
    const strict = config.replace('required: [kind]', 'required: [kind, content]')
    const check = (text: string, schema = strict): string[] => {
      const deps = testDeps({ '/project/minter.yaml': schema, '/project/log/20260928T173045125Z.md': text })
      return validateEntries(deps, loadConfig(deps), 'log').problems.map((one) => one.problem)
    }

    it('is checked by the rules of its field, as minter new checks it', () => {
      assert.deepEqual(check('---\nkind: draft\n---\n'), ['"content": must not be empty'])
      assert.deepEqual(check('---\nkind: draft\n---\n\nthe body\n'), [])
    })

    it('is checked under the conditions that name it', () => {
      const conditional = config.replace('    properties:\n      kind:', [
        '    allOf:',
        '      - if: { properties: { kind: { const: final } } }',
        '        then: { required: [content] }',
        '    properties:',
        '      kind:'
      ].join('\n'))
      assert.deepEqual(check('---\nkind: final\n---\n', conditional), ['"content": must not be empty'])
      assert.deepEqual(check('---\nkind: draft\n---\n', conditional), [])
    })

    it('is not a field of the front matter', () => {
      assert.deepEqual(check('---\nkind: draft\ncontent: in the wrong place\n---\n\nthe body\n'), [
        '"content" is the body of the entry: write it after the front matter, not as a field in it'
      ])
    })
  })

  it('reports a file it cannot read as a problem of that file, and checks the rest', () => {
    const deps = testDeps({
      ...files,
      '/project/log/20260928T173045125Z.md': '---\nkind: [unclosed\n---\n',
      '/project/log/20260928T173045126Z.md': entry('unlisted')
    })
    const report = validateEntries(deps, loadConfig(deps), 'log')
    assert.equal(report.checked, 4)
    assert.deepEqual(report.problems, [
      {
        entity: 'log',
        path: '/project/log/20260928T173045125Z.md',
        problem: 'front matter does not parse at line 2, column 16: ' +
          'Flow sequence in block collection must be sufficiently indented and end with a ]'
      },
      { entity: 'log', path: '/project/log/20260928T173045126Z.md', problem: '"kind": not one of draft | final' }
    ])
  })

  it('reports a file the disk refuses to hand over, and checks the rest', () => {
    const deps = testDeps({ ...files, '/project/log/20260928T173045125Z.md': entry('unlisted') })
    const read = deps.fs.read
    deps.fs.read = (path) => {
      if (path === '/project/log/20260928T173045123Z.md') throw new Error(`EACCES: permission denied, open '${path}'`)
      return read(path)
    }
    const report = validateEntries(deps, loadConfig(deps), 'log')
    assert.deepEqual(report.problems.map(({ path, problem }) => `${path}: ${problem}`), [
      "/project/log/20260928T173045123Z.md: cannot read: EACCES: permission denied, open '/project/log/20260928T173045123Z.md'",
      '/project/log/20260928T173045125Z.md: "kind": not one of draft | final'
    ])
  })

  it('reports a folder the disk refuses to list, and checks the rest', () => {
    const deps = testDeps({ ...files, '/project/log/locked/x.txt': '', '/project/log/20260928T173045126Z.md': entry('unlisted') })
    const list = deps.fs.list
    deps.fs.list = (dir) => {
      if (dir === '/project/log/locked') throw new Error(`EACCES: permission denied, scandir '${dir}'`)
      return list(dir)
    }
    const report = validateEntries(deps, loadConfig(deps), 'log')
    assert.equal(report.checked, 3)
    assert.deepEqual(report.problems.map(({ path, problem }) => `${path}: ${problem}`), [
      '/project/log/20260928T173045126Z.md: "kind": not one of draft | final',
      "/project/log/locked: cannot read the folder: EACCES: permission denied, scandir '/project/log/locked'"
    ])
    assert.deepEqual(report.unreadable, ['/project/log/locked'])
  })

  it('finds in a file saved on Windows what it finds in one saved with \\n', () => {
    const unix = '---\nkind: unlisted\ncolour: red\n---\n'
    const deps = testDeps({
      ...files,
      '/project/log/20260928T173045125Z.md': unix,
      '/project/log/20260928T173045126Z.md': unix.replaceAll('\n', '\r\n'),
      '/project/log/20260928T173045127Z.md': `\uFEFF${unix}`
    })
    const found = validateEntries(deps, loadConfig(deps), 'log').problems
    const of = (path: string): string[] => found.filter((one) => one.path === path).map((one) => one.problem)
    const expected = ['unknown field "colour"', '"kind": not one of draft | final']
    assert.deepEqual(of('/project/log/20260928T173045125Z.md'), expected)
    assert.deepEqual(of('/project/log/20260928T173045126Z.md'), expected)
    assert.deepEqual(of('/project/log/20260928T173045127Z.md'), expected)
  })

  it('reports a file without front matter, or with one left open, even where nothing is required', () => {
    const loose = config.replace('    required: [kind]\n', '')
    const deps = testDeps({
      '/project/minter.yaml': loose,
      '/project/log/20260928T173045125Z.md': 'just text\n',
      '/project/log/20260928T173045126Z.md': '---\nkind: unlisted\n\nforgot to close\n'
    })
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'log').problems.map((one) => one.problem), [
      'no front matter — the file must start with a line ---, then the fields, then a line ---',
      'front matter is not closed — add a line --- after the last field'
    ])
  })

  it('reports a field the schema does not declare', () => {
    const extra = { ...files, '/project/log/20260928T173045127Z.md': '---\nkind: draft\ncolour: red\n---\n' }
    const deps = testDeps(extra)
    const report = validateEntries(deps, loadConfig(deps), 'log')
    assert.deepEqual(report.problems.map((problem) => problem.problem), ['unknown field "colour"'])
  })
})

describe('files that fit no location', () => {
  it('lists the files of the format in the folder of an entity that no location could name', () => {
    const deps = testDeps({
      ...files,
      '/project/log/cover.jpg': 'an image',
      '/project/log/.hidden.md': 'hidden',
      '/project/log/.drafts/old.md': 'in a hidden folder',
      '/project/groups/first/stray.md': 'outside any item'
    })
    assert.deepEqual(validateEntries(deps, loadConfig(deps)).strays, [
      '/project/groups/first/stray.md',
      '/project/log/README.md',
      '/project/log/_template.md',
      '/project/log/notes.md'
    ])
  })

  it('lists only those in the folder of the entity asked about', () => {
    const deps = testDeps({ ...files, '/project/groups/first/stray.md': 'outside any item' })
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'task').strays, ['/project/groups/first/stray.md'])
  })

  it('takes a file another entity names as that entity\'s', () => {
    const shared = `
format: md
schema:
  book:
    x-location: "shelf/book-\${slug}.md"
    description: a book
    type: object
    properties:
      title: { type: string, description: t }
  film:
    x-location: "shelf/film-\${slug}.md"
    description: a film
    type: object
    properties:
      title: { type: string, description: t }
`
    const deps = testDeps({ '/project/minter.yaml': shared, '/project/shelf/film-solaris.md': '---\ntitle: S\n---\n' })
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'book').strays, [])
  })

  it('looks for none when a location starts in the folder of minter.yaml', () => {
    const top = config.replace('x-location: "log/\${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"', 'x-location: "\${now:YYYYMMDD[T]HHmmssSSS[Z]}.md"')
    const deps = testDeps({ '/project/minter.yaml': top, '/project/README.md': '# Project\n' })
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'log').strays, [])
  })
})

describe('folders behind a link', () => {
  const broken = '---\nstatus:\n---\n\nthe body\n'
  const fine = '---\nstatus: done\n---\n\nthe body\n'

  it('checks the entries behind a link to a folder, by the path through the link', () => {
    const deps = testDeps({ '/project/minter.yaml': config, '/shared/second/README.md': broken }, '',
      { '/project/groups/first/items': '/shared' })
    const report = validateEntries(deps, loadConfig(deps), 'task')
    assert.equal(report.checked, 1)
    assert.deepEqual(report.problems, [
      { entity: 'task', path: '/project/groups/first/items/second/README.md', problem: '"status": must not be empty' }
    ])
  })

  it('lists a stray behind such a link', () => {
    const deps = testDeps({ '/project/minter.yaml': config, '/shared/second/README.md': fine, '/shared/stray.md': fine }, '',
      { '/project/groups/first/items': '/shared' })
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'task').strays, ['/project/groups/first/items/stray.md'])
  })

  it('walks each folder once, so a link back up ends, and a folder is named by its own path', () => {
    const deps = testDeps({ '/project/minter.yaml': config, '/project/groups/first/items/second/README.md': fine }, '', {
      '/project/groups/first/items/second/loop': '/project/groups',
      '/project/groups/again': '/project/groups/first'
    })
    assert.deepEqual(entryPaths(deps, loadConfig(deps), 'task').files, ['/project/groups/first/items/second/README.md'])
    assert.deepEqual(validateEntries(deps, loadConfig(deps), 'task'), { checked: 1, problems: [], strays: [], unreadable: [] })
  })
})
