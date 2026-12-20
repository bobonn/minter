import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyDefaults, expand, finest, formatDate, pattern, placeholders, type Sources } from '../../src/domain/template.ts'
import type { Field } from '../../src/domain/types.ts'

const sources: Sources = {
  now: (format) => formatDate(new Date('2026-09-28T17:30:45.123Z'), format),
  uuid: () => '00000000-0000-4000-8000-000000000001'
}

describe('formatDate', () => {
  const date = new Date('2026-09-28T17:30:45.123Z')

  it('reads the clock in UTC, never locally', () => {
    const shifted = new Date('2026-09-28T23:30:45.123Z')
    assert.equal(formatDate(shifted, 'YYYY-MM-DD'), '2026-09-28')
    assert.equal(formatDate(shifted, 'HH:mm'), '23:30')
  })

  it('fills every token', () => {
    assert.equal(formatDate(date, 'YYYY-MM-DD HH:mm:ss.SSS'), '2026-09-28 17:30:45.123')
  })

  it('accepts dd as a day, the way moment users write it', () => {
    assert.equal(formatDate(date, 'YYYY-MM-dd'), '2026-09-28')
  })

  it('keeps text in brackets literal', () => {
    assert.equal(formatDate(date, 'YYYYMMDD[T]HHmmssSSS[Z]'), '20260928T173045123Z')
  })

  it('without a format gives ISO to the second', () => {
    assert.equal(formatDate(date), '2026-09-28T17:30:45Z')
  })
})

describe('expand', () => {
  it('asks a known source', () => {
    assert.equal(expand('log/${now:YYYY-MM-DD}.md', sources), 'log/2026-09-28.md')
  })

  it('takes anything else from the params', () => {
    assert.equal(expand('people/${name}.md', sources, { name: 'someone' }), 'people/someone.md')
  })

  it('fills several templates in one value', () => {
    const out = expand('${project}/tasks/${task}/README.md', sources, { project: 'a', task: 'b' })
    assert.equal(out, 'a/tasks/b/README.md')
  })

  it('refuses what nothing supplies', () => {
    assert.throws(() => expand('${nope}', sources), /unknown template "\$\{nope\}"/)
  })

  it('leaves plain values alone', () => {
    assert.equal(expand('plain', sources), 'plain')
  })
})

describe('placeholders', () => {
  it('names only what the caller must fill', () => {
    assert.deepEqual(placeholders('${project}/x/${now:YYYY}/${task}.md', sources), ['project', 'task'])
  })

  it('reports each name once', () => {
    assert.deepEqual(placeholders('${a}/${a}.md', sources), ['a'])
  })

  it('is empty when every template answers itself', () => {
    assert.deepEqual(placeholders('log/${now:YYYY}-${uuid}.md', sources), [])
  })
})

describe('pattern', () => {
  it('recognises what a timestamp location writes', () => {
    const regex = pattern('log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md')
    assert.ok(regex.test('log/20260928T173045123Z.md'))
    assert.ok(!regex.test('log/README.md'))
    assert.ok(!regex.test('log/2026.md'))
  })

  it('recognises a uuid location', () => {
    const regex = pattern('things/${uuid}.md')
    assert.ok(regex.test('things/00000000-0000-4000-8000-000000000001.md'))
    assert.ok(!regex.test('things/plain.md'))
  })

  it('lets a free placeholder be anything but a slash', () => {
    const regex = pattern('people/${name}.md')
    assert.ok(regex.test('people/jane-doe.md'))
    assert.ok(!regex.test('people/nested/card.md'))
  })

  it('keeps the fixed parts fixed', () => {
    const regex = pattern('groups/${group}/items/${item}/README.md')
    assert.ok(regex.test('groups/first/items/second/README.md'))
    assert.ok(!regex.test('groups/first/items/second/other.md'))
  })
})

describe('applyDefaults', () => {
  it('fills only what is empty', () => {
    const fields = [
      { name: 'a', description: '', default: 'from default' },
      { name: 'b', description: '', default: 'unused' }
    ]
    const given = applyDefaults(fields, { a: '', b: 'kept' }, sources)
    assert.deepEqual(given, { a: 'from default', b: 'kept' })
  })

  it('takes a default that is not text as it is, and never replaces 0 or false', () => {
    const fields: Field[] = [
      { name: 'priority', description: '', type: 'integer', default: 2 },
      { name: 'done', description: '', type: 'boolean', default: true },
      { name: 'zero', description: '', type: 'integer', default: 5 }
    ]
    assert.deepEqual(applyDefaults(fields, { priority: '', done: false, zero: 0 }, sources), { priority: 2, done: false, zero: 0 })
  })

  it('fills an empty list with the list it defaults to, templates expanded', () => {
    const fields: Field[] = [{ name: 'tags', description: '', type: 'array', default: ['inbox', '${now:YYYY}'] }]
    assert.deepEqual(applyDefaults(fields, { tags: [] }, sources), { tags: ['inbox', '2026'] })
    assert.deepEqual(applyDefaults(fields, {}, sources), { tags: ['inbox', '2026'] })
    assert.deepEqual(applyDefaults(fields, { tags: ['mine'] }, sources), { tags: ['mine'] })
  })

  it('expands templates in the default', () => {
    const fields = [{ name: 'captured', description: '', default: '${now:YYYY-MM-DD}' }]
    assert.deepEqual(applyDefaults(fields, { captured: '' }, sources), { captured: '2026-09-28' })
  })
})

describe('names every object has, such as toString', () => {
  it('are names the caller fills, as any other', () => {
    assert.deepEqual(placeholders('${toString}/${constructor}/${__proto__}.md', sources), ['toString', 'constructor', '__proto__'])
  })

  it('are taken from the params, and refused when nothing supplies them', () => {
    assert.equal(expand('${toString}.md', sources, { toString: 'a' }), 'a.md')
    assert.throws(() => expand('${constructor}.md', sources), /unknown template "\$\{constructor\}"/)
  })

  it('get their defaults when the caller left them out', () => {
    const fields = [{ name: 'toString', description: '', default: 'from default' }]
    assert.deepEqual(applyDefaults(fields, {}, sources), { toString: 'from default' })
  })
})

describe('finest', () => {
  const cases: Array<[string, string | undefined]> = [
    ['log/${now:YYYYMMDD[T]HHmmssSSS[Z]}.md', 'millisecond'],
    ['notes/${now:YYYYMMDD-HHmmss}.md', 'second'],
    ['notes/${now}.md', 'second'],
    ['${now:YYYY-MM-DD[T]HH:mm}', 'minute'],
    ['${now:YYYY-MM-DD HH}', 'hour'],
    ['days/${now:YYYY-MM-DD}.md', 'day'],
    ['days/${now:YYYY-MM-dd}.md', 'day'],
    ['${now:YYYY-MM}', 'month'],
    ['${now:YYYY}', 'year'],
    ['${now:[ss]YYYY}', 'year'],
    ['${now:YYYY}/${now:YYYY-MM-DD}.md', 'day'],
    ['people/${name}.md', undefined]
  ]
  for (const [location, unit] of cases) {
    it(`reads ${location} as one name a ${unit ?? 'nothing'}`, () => {
      assert.equal(finest(location), unit)
    })
  }
})
