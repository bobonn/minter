import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  contentField, converted, fieldsOf, locationOf, locationRoot, withoutEmpty
} from '../../src/domain/schema.ts'
import type { EntitySchema, Given } from '../../src/domain/types.ts'

const entry: EntitySchema = {
  'x-location': 'log/${now:YYYYMMDD}.md',
  type: 'object',
  required: ['kind', 'content'],
  properties: {
    kind: { type: 'string', description: 'which kind it is', enum: ['draft', 'final'], default: 'final' },
    url: { type: 'string', description: 'permalink' },
    captured: { type: 'string', description: 'when filed', minLength: 1 },
    via: { type: 'string', description: 'what brought it', enum: ['', 'inbox'] },
    tags: { type: 'array', items: { type: 'string' }, description: 'areas' },
    content: { type: 'string', description: 'the entry itself', 'x-content': true }
  },
  allOf: [{
    if: { required: ['kind'], properties: { kind: { enum: ['draft'] } } },
    then: { required: ['url'] }
  }]
}

describe('fieldsOf', () => {
  const fields = fieldsOf(entry)
  const by = (name: string) => fields.find((field) => field.name === name)!

  it('keeps every property, in order', () => {
    assert.deepEqual(fields.map((field) => field.name), ['kind', 'url', 'captured', 'via', 'tags', 'content'])
  })

  it('takes the description as written', () => {
    assert.equal(by('url').description, 'permalink')
  })

  it('reads an enum as the allowed values', () => {
    assert.deepEqual(by('kind').values, ['draft', 'final'])
  })

  it('takes only required as required: a minLength checks a value that is there', () => {
    assert.equal(by('captured').required, undefined)
  })

  it('takes a key in required as required, and an enum alone as not', () => {
    assert.equal(by('kind').required, true)
    assert.equal(by('via').required, undefined)
    const listed: EntitySchema = { type: 'object', properties: { mood: { type: 'string', description: 'm', enum: ['ok', 'bad'] } } }
    assert.equal(fieldsOf(listed)[0]?.required, undefined)
  })

  it('hides the empty string from the offered values', () => {
    assert.deepEqual(by('via').values, ['inbox'])
  })

  it('turns if/then into a conditional requirement', () => {
    assert.deepEqual(by('url').requiredIf, { kind: ['draft'] })
  })

  it('reads a condition written with const', () => {
    const constant: EntitySchema = {
      ...entry,
      allOf: [{
        if: { required: ['kind'], properties: { kind: { const: 'draft' } } },
        then: { required: ['url'] }
      }]
    }
    assert.deepEqual(fieldsOf(constant).find((field) => field.name === 'url')?.requiredIf, { kind: ['draft'] })
  })

  it('marks as required every key in required, whatever its type', () => {
    const keys: EntitySchema = {
      type: 'object',
      required: ['done', 'note'],
      properties: {
        status: { type: 'string', description: 's' },
        done: { type: 'boolean', description: 'd' },
        note: { type: 'string', description: 'n' },
        pages: { type: 'integer', description: 'p' },
        finished: { type: 'string', description: 'f' }
      },
      allOf: [{
        if: { required: ['status'], properties: { status: { const: 'finished' } } },
        then: { required: ['pages', 'finished'] }
      }]
    }
    const of = (name: string) => fieldsOf(keys).find((field) => field.name === name)
    // An empty value is no value, whatever the type: requiring the key requires a value.
    assert.equal(of('done')?.required, true)
    assert.equal(of('note')?.required, true)
    assert.deepEqual(of('pages')?.requiredIf, { status: ['finished'] })
    assert.deepEqual(of('finished')?.requiredIf, { status: ['finished'] })
    assert.equal(of('status')?.required, undefined)
  })

  it('reads a condition written on the entity itself, without allOf', () => {
    const { allOf: _none, ...bare } = entry
    const direct: EntitySchema = {
      ...bare,
      if: { required: ['kind'], properties: { kind: { enum: ['draft'] } } },
      then: { required: ['url'] }
    }
    assert.deepEqual(fieldsOf(direct).find((field) => field.name === 'url')?.requiredIf, { kind: ['draft'] })
  })

  it('leaves out a condition it cannot name the values of', () => {
    const patterned: EntitySchema = {
      ...entry,
      allOf: [{
        if: { required: ['kind'], properties: { kind: { pattern: '^d' } } },
        then: { required: ['url'] }
      }]
    }
    assert.equal(fieldsOf(patterned).find((field) => field.name === 'url')?.requiredIf, undefined)
  })

  it('takes a rule in then as a rule on the value, not as a requirement', () => {
    const ruled: EntitySchema = {
      ...entry,
      allOf: [{
        if: { required: ['kind'], properties: { kind: { enum: ['draft'] } } },
        then: { properties: { url: { type: 'string', minLength: 1 } } }
      }]
    }
    assert.equal(fieldsOf(ruled).find((field) => field.name === 'url')?.requiredIf, undefined)
  })

  it('marks the body', () => {
    assert.equal(by('content').isContent, true)
    assert.equal(by('url').isContent, undefined)
  })

  it('marks a list', () => {
    assert.equal(by('tags').type, 'array')
  })

  it('carries the default over', () => {
    assert.equal(by('kind').default, 'final')
  })
})

describe('fields with a type other than text', () => {
  const task: EntitySchema = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'what' },
      priority: { type: 'integer', description: 'how urgent', default: 2 },
      estimate: { type: 'number', description: 'hours' },
      done: { type: 'boolean', description: 'finished', default: false },
      points: { type: 'array', items: { type: 'integer' }, description: 'story points' },
      tags: { type: 'array', items: { type: 'string' }, description: 'areas' }
    }
  }
  const fields = fieldsOf(task)
  const by = (name: string) => fields.find((field) => field.name === name)!

  it('keeps the type of each field, and of the items of a list', () => {
    assert.equal(by('title').type, undefined)
    assert.equal(by('priority').type, 'integer')
    assert.equal(by('estimate').type, 'number')
    assert.equal(by('done').type, 'boolean')
    assert.equal(by('points').type, 'array')
    assert.equal(by('points').items, 'integer')
    assert.equal(by('tags').items, undefined)
  })

  it('carries a default that is not text, false included', () => {
    assert.equal(by('priority').default, 2)
    assert.equal(by('done').default, false)
  })

  const given = (data: Given): Given => converted(fields, data).given
  const wrong = (data: Given): string[] => converted(fields, data).wrong

  it('turns the text of each option into its type', () => {
    assert.deepEqual(
      given({ title: '01', priority: '-3', estimate: '1.5', done: 'true', points: ['1', '20'], tags: ['01'] }),
      { title: '01', priority: -3, estimate: 1.5, done: true, points: [1, 20], tags: ['01'] }
    )
    assert.deepEqual(given({ done: 'false', estimate: '1e3' }), { done: false, estimate: 1000 })
  })

  it('leaves empty what was left empty, whatever its type', () => {
    assert.deepEqual(given({ title: '', priority: '', done: '', points: [] }), { title: '', priority: '', done: '', points: [] })
  })

  it('passes a value that already has a type through', () => {
    assert.deepEqual(given({ priority: 2, done: false }), { priority: 2, done: false })
  })

  it('refuses text that is not of the type, saying what it must be', () => {
    assert.deepEqual(wrong({ priority: 'high' }), ['"priority": must be an integer, not the text "high"'])
    assert.deepEqual(wrong({ priority: '1.5' }), ['"priority": must be an integer, not the text "1.5"'])
    assert.deepEqual(wrong({ estimate: 'soon' }), ['"estimate": must be a number, not the text "soon"'])
    assert.deepEqual(wrong({ done: 'yes' }), ['"done": must be true or false, not the text "yes"'])
    assert.deepEqual(wrong({ points: ['1', 'x'] }), ['"points": must be an integer, not the text "x"'])
  })

  it('names every value of the wrong type at once, and the fields they belong to', () => {
    const result = converted(fields, { title: 'x', priority: 'high', estimate: 'soon', points: ['x', '2', 'y'] })
    assert.deepEqual(result.wrong, [
      '"priority": must be an integer, not the text "high"',
      '"estimate": must be a number, not the text "soon"',
      '"points": must be an integer, not the text "x"',
      '"points": must be an integer, not the text "y"'
    ])
    assert.deepEqual([...result.fields], ['priority', 'estimate', 'points'])
  })

  it('keeps a value of the wrong type as it was given', () => {
    assert.deepEqual(given({ priority: 'high' }), { priority: 'high' })
  })

  it('drops what was left empty, whatever its type, and keeps a field it does not know', () => {
    assert.deepEqual(
      withoutEmpty(fields, { title: '', priority: '', done: '', estimate: 2, points: [], tags: ['a'], extra: '' }),
      { estimate: 2, tags: ['a'], extra: '' }
    )
  })
})

describe('the bounds a field keeps to', () => {
  const bounded: EntitySchema = {
    type: 'object',
    properties: {
      rating: { type: 'integer', description: 'stars', minimum: 1, maximum: 5 },
      share: { type: 'number', description: 'part', exclusiveMinimum: 0, exclusiveMaximum: 1 },
      code: { type: 'string', description: 'a code', minLength: 3, maxLength: 8, pattern: '^[a-z]+$' },
      name: { type: 'string', description: 'a name', minLength: 1 },
      scores: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 10 }, description: 'scores', minItems: 2, maxItems: 4 },
      labels: { type: 'array', items: { type: 'string' }, description: 'labels', minItems: 1 }
    }
  }
  const fields = fieldsOf(bounded)
  const by = (name: string) => fields.find((field) => field.name === name)!

  it('carries the bounds of a number', () => {
    assert.equal(by('rating').minimum, 1)
    assert.equal(by('rating').maximum, 5)
    assert.equal(by('share').exclusiveMinimum, 0)
    assert.equal(by('share').exclusiveMaximum, 1)
  })

  it('carries the length and the pattern of a text', () => {
    assert.equal(by('code').minLength, 3)
    assert.equal(by('code').maxLength, 8)
    assert.equal(by('code').pattern, '^[a-z]+$')
  })

  it('carries the bounds of each item of a list, and of how many items it holds', () => {
    assert.equal(by('scores').minimum, 0)
    assert.equal(by('scores').maximum, 10)
    assert.equal(by('scores').minItems, 2)
    assert.equal(by('scores').maxItems, 4)
  })

  it('leaves out a length or a count of one: an empty value is no value, so any value has one', () => {
    assert.equal(by('name').minLength, undefined)
    assert.equal(by('labels').minItems, undefined)
  })
})

describe('locations', () => {
  it('falls back to the entity name', () => {
    assert.equal(locationOf({}, 'log'), 'log')
  })

  it('starts the search at the fixed part', () => {
    assert.equal(locationRoot('log/${now:YYYY}.md'), 'log')
    assert.equal(locationRoot('groups/${group}/items/${item}/README.md'), 'groups')
    assert.equal(locationRoot('people'), '')
    assert.equal(locationRoot('people/${name}.md'), 'people')
  })
})

describe('contentField', () => {
  it('finds the body field', () => {
    assert.equal(contentField(fieldsOf(entry))?.name, 'content')
  })
})

describe('fields named as what every object has', () => {
  it('are required under a condition only when one says so', () => {
    const fields = fieldsOf({
      type: 'object',
      properties: { toString: { type: 'string', description: 'x' }, constructor: { type: 'string', description: 'y' } }
    })
    assert.deepEqual(fields.map((field) => Object.hasOwn(field, 'requiredIf')), [false, false])
  })

  it('keep a condition on a field named __proto__ to that field, and leave every other object alone', () => {
    const schema = JSON.parse(`{
      "type": "object",
      "properties": { "__proto__": { "type": "string", "description": "odd" }, "kind": { "type": "string", "description": "k" } },
      "allOf": [{ "if": { "required": ["kind"], "properties": { "kind": { "enum": ["a"] } } }, "then": { "required": ["__proto__"] } }]
    }`) as EntitySchema
    const field = fieldsOf(schema).find((one) => one.name === '__proto__')
    assert.deepEqual(field?.requiredIf, { kind: ['a'] })
    assert.equal(({} as Record<string, unknown>).kind, undefined)
  })

  it('keep a value under __proto__ as a value', () => {
    const given = JSON.parse('{"__proto__": {"status": "done"}}') as Given
    const out = converted([], given).given
    assert.deepEqual(Object.keys(out), ['__proto__'])
    assert.equal(Object.getPrototypeOf(out), Object.prototype)
  })
})
