import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formats, markdown, storage } from '../../src/domain/document.ts'
import type { Field } from '../../src/domain/types.ts'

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

  it('survives a file without frontmatter', () => {
    const { fields: back, content } = markdown.parse('plain text')
    assert.deepEqual(back, {})
    assert.equal(content, 'plain text')
  })
})

describe('storage registry', () => {
  it('knows md', () => {
    assert.equal(storage('md').ext, 'md')
    assert.deepEqual(formats(), ['md'])
  })

  it('refuses an unknown format by name', () => {
    assert.throws(() => storage('json'), /unknown format "json" — have md/)
  })
})
