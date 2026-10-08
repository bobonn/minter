import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { validator } from '../../src/domain/validation.ts'
import type { EntitySchema } from '../../src/domain/types.ts'

const schema: EntitySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'url', 'captured'],
  properties: {
    kind: { type: 'string', description: 'kind', enum: ['draft', 'final'] },
    url: { type: 'string', description: 'permalink' },
    captured: { type: 'string', description: 'when', minLength: 1 }
  },
  allOf: [{
    if: { required: ['kind'], properties: { kind: { enum: ['draft'] } } },
    then: { properties: { url: { type: 'string', minLength: 1 } } }
  }]
}

describe('entry validation', () => {
  const check = validator()

  it('passes a complete record', () => {
    assert.deepEqual(check.entry(schema, { kind: 'final', url: '', captured: '2026-09-28' }), [])
  })

  it('names a missing key', () => {
    assert.deepEqual(check.entry(schema, { kind: 'final', url: '' }), ['no key "captured"'])
  })

  it('names a value outside the enum', () => {
    const problems = check.entry(schema, { kind: 'unlisted', url: '', captured: '2026-09-28' })
    assert.deepEqual(problems, ['"kind": not one of draft | final'])
  })

  it('names an empty value that must be filled', () => {
    const problems = check.entry(schema, { kind: 'final', url: '', captured: '' })
    assert.deepEqual(problems, ['"captured": must not be empty'])
  })

  it('applies a conditional requirement', () => {
    const problems = check.entry(schema, { kind: 'draft', url: '', captured: '2026-09-28' })
    assert.deepEqual(problems, ['"url": must not be empty'])
  })

  it('does not apply it when the condition is false', () => {
    assert.deepEqual(check.entry(schema, { kind: 'final', url: '', captured: '2026-09-28' }), [])
  })

  it('names a field the schema does not declare', () => {
    const problems = check.entry(schema, { kind: 'final', url: '', captured: '2026-09-28', colour: 'red' })
    assert.deepEqual(problems, ['unknown field "colour"'])
  })

  it('reports every problem at once, not just the first', () => {
    const problems = check.entry(schema, { kind: 'unlisted', url: '', captured: '' })
    assert.equal(problems.length, 2)
  })
})

describe('schema validation', () => {
  const check = validator()

  it('accepts our annotations as keywords of our own', () => {
    assert.deepEqual(check.schema({ type: 'object', 'x-location': 'log', properties: {} }), [])
  })

  it('catches a broken JSON Schema', () => {
    assert.ok(check.schema({ type: 'object', properties: { a: { minLength: 'many' } } } as unknown as EntitySchema).length > 0)
  })
})
