import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  contentField, fieldsOf, frontmatterSchema, isRequired, locationOf, locationRoot
} from '../../src/domain/schema.ts'
import type { EntitySchema } from '../../src/domain/types.ts'

const entry: EntitySchema = {
  'x-location': 'log/${now:YYYYMMDD}.md',
  type: 'object',
  required: ['kind', 'url', 'content'],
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
    then: { properties: { url: { type: 'string', minLength: 1 } } }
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

  it('treats minLength as required', () => {
    assert.equal(by('captured').required, true)
  })

  it('treats an enum without an empty string as required', () => {
    assert.equal(by('kind').required, true)
    assert.equal(by('via').required, undefined)
  })

  it('hides the empty string from the offered values', () => {
    assert.deepEqual(by('via').values, ['inbox'])
  })

  it('turns if/then into a conditional requirement', () => {
    assert.deepEqual(by('url').requiredIf, { kind: ['draft'] })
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

describe('isRequired', () => {
  const fields = fieldsOf(entry)
  const url = fields.find((field) => field.name === 'url')!
  const captured = fields.find((field) => field.name === 'captured')!

  it('is true for an unconditional requirement', () => {
    assert.equal(isRequired(captured, {}), true)
  })

  it('is true only when the condition holds', () => {
    assert.equal(isRequired(url, { kind: 'draft' }), true)
    assert.equal(isRequired(url, { kind: 'final' }), false)
    assert.equal(isRequired(url, {}), false)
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

describe('frontmatterSchema', () => {
  const stripped = frontmatterSchema(entry)

  it('drops the body property', () => {
    assert.ok(!('content' in (stripped.properties ?? {})))
  })

  it('drops the body from required', () => {
    assert.deepEqual(stripped.required, ['kind', 'url'])
  })

  it('leaves the original alone', () => {
    assert.ok('content' in (entry.properties ?? {}))
  })

  it('finds the body field', () => {
    assert.equal(contentField(fieldsOf(entry))?.name, 'content')
  })
})
