import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formats, markdown, storage } from '../../src/domain/document.ts'
import type { Field } from '../../src/domain/types.ts'
import { warned } from '../helpers/warned.ts'

const fields: Field[] = [
  { name: 'kind', description: '' },
  { name: 'channel', description: '' },
  { name: 'tags', description: '', type: 'array' },
  { name: 'content', description: '', isContent: true }
]

describe('markdown render', () => {
  it('writes frontmatter and body', () => {
    const text = markdown.render(fields, { kind: 'draft', channel: '', tags: [], content: 'the body' })
    assert.equal(text, '---\nkind: draft\nchannel:\ntags: []\n---\n\nthe body\n')
  })

  it('writes an empty list as an empty array, so it reads back as one', () => {
    const text = markdown.render(fields, { kind: '', channel: '', tags: [], content: '' })
    const { fields: back } = markdown.parse(text)
    assert.deepEqual(back.tags, [])
  })

  it('writes a list indented under its key', () => {
    const text = markdown.render(fields, { kind: '', channel: '', tags: ['android', 'kmp'], content: '' })
    assert.match(text, /tags:\n {2}- android\n {2}- kmp/)
  })

  it('quotes a value YAML would read as something else', () => {
    const text = markdown.render(fields, { kind: '', channel: '#general', tags: [], content: '' })
    assert.match(text, /channel: "#general"/)
  })

  it('leaves out the body when there is none', () => {
    const text = markdown.render(fields, { kind: 'final', channel: '', tags: [], content: '' })
    assert.equal(text, '---\nkind: final\nchannel:\ntags: []\n---\n')
  })

  it('never writes the body into the frontmatter', () => {
    const text = markdown.render(fields, { kind: '', channel: '', tags: [], content: 'the body' })
    assert.ok(!text.split('---')[1]!.includes('content'))
  })

  it('writes the body exactly as given, formatting and all', () => {
    const body = '# Heading\n\n- item\n\nA very long line that nobody should wrap to fit any particular width.'
    const text = markdown.render(fields, { kind: '', channel: '', tags: [], content: body })
    assert.ok(text.endsWith(`${body}\n`))
  })
})

describe('markdown parse', () => {
  it('reads back what render wrote', () => {
    const given = { kind: 'draft', channel: '#general', tags: ['a', 'b'], content: 'the body' }
    const { fields: back, content } = markdown.parse(markdown.render(fields, given))
    assert.deepEqual(back, { kind: 'draft', channel: '#general', tags: ['a', 'b'] })
    assert.equal(content, 'the body')
  })

  it('turns an empty key into an empty string', () => {
    const { fields: back } = markdown.parse('---\nkind:\n---\n')
    assert.deepEqual(back, { kind: '' })
  })

  const unix = '---\ntitle: fine\ntags:\n  - a\n---\n\nthe body\n'
  for (const [saved, text] of [
    ['with Windows line endings', unix.replaceAll('\n', '\r\n')],
    ['behind a byte order mark', `\uFEFF${unix}`],
    ['with both', `\uFEFF${unix.replaceAll('\n', '\r\n')}`]
  ]) {
    it(`reads a file saved ${saved} as it reads one saved with \\n`, () => {
      assert.deepEqual(markdown.parse(text!), { fields: { title: 'fine', tags: ['a'] }, content: 'the body' })
    })
  }

  it('reads --- right after --- as front matter with nothing in it', () => {
    assert.deepEqual(markdown.parse('---\n---\n\nthe body\n'), { fields: {}, content: 'the body' })
    assert.deepEqual(markdown.parse('---\r\n---\r\n'), { fields: {}, content: '' })
    assert.deepEqual(markdown.parse('---\n---'), { fields: {}, content: '' })
    assert.deepEqual(markdown.parse('---\n---\ntitle: x\n---\n'), { fields: {}, content: 'title: x\n---' })
  })

  const none = 'no front matter — the file must start with a line ---, then the fields, then a line ---'
  const open = 'front matter is not closed — add a line --- after the last field'
  for (const [what, text, message] of [
    ['plain text', 'plain text\n', none],
    ['an empty file', '', none],
    ['a heading before the front matter', '# Heading\n---\ntitle: x\n---\n', none],
    ['an opening --- never closed', '---\ntitle: x\n\nforgot to close\n', open],
    ['a lone ---', '---', open],
    ['an unclosed one saved on Windows', '\uFEFF---\r\ntitle: x\r\n', open]
  ]) {
    it(`refuses ${what}, saying what the file lacks`, () => {
      assert.throws(() => markdown.parse(text!), { message: message! })
    })
  }
})

describe('markdown parse of frontmatter that does not read', () => {
  it('says where in the file YAML stopped, counting the opening ---', () => {
    assert.throws(() => markdown.parse('---\ntitle: [unclosed\n---\n'), {
      message: 'front matter does not parse at line 2, column 17: ' +
        'Flow sequence in block collection must be sufficiently indented and end with a ]'
    })
    assert.throws(() => markdown.parse('---\na: 1\na: 2\n---\n'), {
      message: 'front matter does not parse at line 3, column 1: Map keys must be unique'
    })
  })

  it('says what is wrong when YAML gives no place', () => {
    assert.throws(() => markdown.parse('---\nk: *nope\n---\n'), {
      message: 'front matter does not parse: Unresolved alias (the anchor must be set before the alias): nope'
    })
  })

  it('refuses front matter that is not keys with values', () => {
    assert.throws(() => markdown.parse('---\n- a\n- b\n---\n'), {
      message: 'front matter is a list, not keys with values'
    })
    assert.throws(() => markdown.parse('---\njust text\n---\n'), {
      message: 'front matter is text, not keys with values'
    })
  })
})

describe('markdown parse of what YAML only warns about', () => {
  const cases: Array<[string, string, Record<string, unknown>]> = [
    ['an unknown tag', 'title: !foo hello', { title: 'hello' }],
    ['a tag that does not fit', 'title: !!map hello', { title: 'hello' }],
    ['an anchor ending in :', 'a: &x: 1', { a: 1 }],
    ['a key that is a list', '[a, b]: x', { '[ a, b ]': 'x' }],
    ['escape codes beside a tag', 'title: !foo\u001b[2J hello', {}]
  ]
  for (const [what, line, fields] of cases) {
    it(`reads ${what} and prints nothing`, () => {
      let parsed: { fields: Record<string, unknown> } | undefined
      const printed = warned(() => {
        try { parsed = markdown.parse(`---\n${line}\n---\n`) } catch { /* only the printing is checked here */ }
      })
      assert.deepEqual(printed, [])
      if (Object.keys(fields).length) assert.deepEqual(parsed?.fields, fields)
    })
  }
})

describe('markdown round trip', () => {
  const tricky: Record<string, string[]> = {
    'a # after a space, which YAML reads as a comment': ['C# and F# notes #2', 'see #1', 'a #b', 'fixes #12'],
    'what YAML reads as null, a boolean or a number': ['null', '~', 'Null', 'true', 'no', '1e3', '0x10', '0o17', '.inf', '.NaN', '01', '1.50', '12345678901234567890'],
    'what YAML cannot read unquoted': ['ends with colon:', 'key: value', '? q', '`x`', '- x', '-', '{a}', '[a]', '*ref', '&anchor', '!tag', '%x', '|', '>', '@me', '"quoted"', "'single'"],
    'a line break, which could end the frontmatter early': ['line one\nline two', 'hello\n---\n# injected', 'hello\nlayout: evil', 'crlf\r\nline'],
    'space at either end': ['  indented', 'trailing  ', '\tleading tab', ' '],
    'everything else': ['tab\there', "it's", 'back\\slash', 'кириллица', 'emoji 🙂', 'a\u2028b', '2026-12-18']
  }

  const titled: Field[] = [
    { name: 'title', description: '' },
    { name: 'tags', description: '', type: 'array' },
    { name: 'content', description: '', isContent: true }
  ]

  for (const [what, values] of Object.entries(tricky)) {
    it(`reads back ${what}, as a value and in a list`, () => {
      for (const value of values) {
        const text = markdown.render(titled, { title: value, tags: [value], content: 'the body' })
        const { fields: back, content } = markdown.parse(text)
        assert.deepEqual(back, { title: value, tags: [value] }, `${JSON.stringify(value)} was written as:\n${text}`)
        assert.equal(content, 'the body')
      }
    })
  }

  it('leaves a value unquoted wherever YAML reads it back unchanged', () => {
    for (const value of ['draft', 'Dev', 'hello world', "it's", 'C#', 'кириллица', '2026-12-18', 'a: b']) {
      const text = markdown.render(titled, { title: value, tags: [], content: '' })
      const plain = !value.includes(': ')
      assert.equal(text.includes(`title: ${value}\n`), plain, text)
    }
  })
})

describe('markdown with values that are not text', () => {
  const typedFields: Field[] = [
    { name: 'priority', description: '', type: 'integer' },
    { name: 'estimate', description: '', type: 'number' },
    { name: 'done', description: '', type: 'boolean' },
    { name: 'points', description: '', type: 'array', items: 'integer' },
    { name: 'content', description: '', isContent: true }
  ]

  it('writes numbers and booleans bare, and reads them back as such', () => {
    const given = { priority: 3, estimate: 1.5, done: true, points: [1, 2], content: '' }
    const text = markdown.render(typedFields, given)
    assert.equal(text, '---\npriority: 3\nestimate: 1.5\ndone: true\npoints:\n  - 1\n  - 2\n---\n')
    assert.deepEqual(markdown.parse(text).fields, { priority: 3, estimate: 1.5, done: true, points: [1, 2] })
  })

  it('reads a value the way YAML does, whatever the field', () => {
    const { fields: back } = markdown.parse('---\ncode: 01\nquoted: "01"\nflag: true\nnone: null\nempty:\nlist: [1, null, "x"]\n---\n')
    assert.deepEqual(back, { code: 1, quoted: '01', flag: true, none: '', empty: '', list: [1, '', 'x'] })
  })
})

describe('storage registry', () => {
  it('knows md', () => {
    assert.equal(storage('md'), markdown)
    assert.deepEqual(formats(), ['md'])
  })

  it('refuses an unknown format by name', () => {
    assert.throws(() => storage('json'), /unknown format "json" — have md/)
  })
})

describe('names every object has, such as toString', () => {
  it('are no format', () => {
    assert.throws(() => storage('toString'), /unknown format "toString" — have md/)
  })

  it('leave a field of that name empty when it is not given', () => {
    const named: Field[] = [{ name: 'constructor', description: '' }, { name: 'toString', description: '', isContent: true }]
    assert.equal(markdown.render(named, {}), '---\nconstructor:\n---\n')
  })
})

describe('markdown locations', () => {
  it('keeps an entry at a location that ends in .md', () => {
    for (const location of ['notes/${id}.md', 'notes/${now:YYYY}/${uuid}.md', 'a.md']) {
      assert.equal(markdown.refuses(location), undefined, location)
    }
  })

  it('takes for entries of its own only files that end in .md', () => {
    assert.equal(markdown.holds('/project/notes/a.md'), true)
    for (const path of ['/project/notes/a.txt', '/project/notes/a.MD', '/project/notes/md', '/project/notes/a.md.bak']) {
      assert.equal(markdown.holds(path), false, path)
    }
  })

  it('refuses a location that leads out of the folder of minter.yaml', () => {
    for (const location of ['../shared/${uuid}.md', '/srv/notes/${id}.md', 'notes/../../x.md', 'notes/../x.md',
      '..\\x.md', '\\\\server\\x.md', 'C:/notes/x.md', 'c:x.md']) {
      assert.equal(markdown.refuses(location), 'leads out of the folder of minter.yaml — format md keeps each entry in that folder or below', location)
    }
  })

  it('refuses any other location, and says it must end in .md', () => {
    for (const location of ['../../.zshenv', 'notes/${id}', 'notes/${id}.markdown', 'notes/${id}.md.sh', 'notes/${id}.MD']) {
      assert.equal(markdown.refuses(location), 'does not end in .md — format md keeps each entry in a .md file', location)
    }
  })
})
