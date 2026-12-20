import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { validator } from '../../src/domain/validation.ts'
import type { EntitySchema } from '../../src/domain/types.ts'

const schema: EntitySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'captured'],
  properties: {
    kind: { type: 'string', description: 'kind', enum: ['draft', 'final'] },
    url: { type: 'string', description: 'permalink' },
    captured: { type: 'string', description: 'when', minLength: 1 }
  },
  allOf: [{
    if: { required: ['kind'], properties: { kind: { enum: ['draft'] } } },
    then: { required: ['url'] }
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

describe('an empty value is no value', () => {
  const check = validator()
  const book: EntitySchema = {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'tags'],
    properties: {
      title: { type: 'string', description: 'title' },
      tags: { type: 'array', description: 'tags', items: { type: 'string' } },
      status: { type: 'string', description: 'status', enum: ['want', 'finished'] },
      finished: { type: 'string', description: 'date', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
      author: { type: 'string', description: 'author', minLength: 1 },
      shelves: { type: 'array', description: 'shelves', items: { type: 'string' }, minItems: 1 }
    },
    allOf: [{
      if: { required: ['status'], properties: { status: { const: 'finished' } } },
      then: { required: ['finished'] }
    }]
  }
  const full = { title: 'Dune', tags: ['sf'], author: 'Herbert', shelves: ['home'] }

  it('passes a record whose optional fields are empty, whatever their rules', () => {
    assert.deepEqual(check.entry(book, { ...full, status: '', finished: '' }), [])
  })

  it('asks a required text or list to be filled in', () => {
    assert.deepEqual(check.entry(book, { ...full, title: '', tags: [] }), ['"title": must not be empty', '"tags": must not be empty'])
  })

  it('takes a minLength or a minItems as a rule on a value that is there, not as required', () => {
    assert.deepEqual(check.entry(book, { ...full, author: '', shelves: [] }), [])
  })

  it('asks a field required by a condition to be filled in', () => {
    assert.deepEqual(check.entry(book, { ...full, status: 'finished', finished: '' }), ['"finished": must not be empty'])
  })

  it('still checks a value that is there', () => {
    assert.deepEqual(check.entry(book, { ...full, finished: 'soon' }), ['"finished": must match pattern "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"'])
  })

  it('still names an empty field the schema does not declare', () => {
    assert.deepEqual(check.entry(book, { ...full, colour: '' }), ['unknown field "colour"'])
  })
})

describe('formats', () => {
  const check = validator()
  const dated: EntitySchema = {
    type: 'object',
    properties: {
      day: { type: 'string', description: 'd', format: 'date' },
      at: { type: 'string', description: 'a', format: 'date-time' },
      mail: { type: 'string', description: 'm', format: 'email' },
      site: { type: 'string', description: 's', format: 'uri' }
    }
  }

  it('passes a value of its format, and an empty one', () => {
    assert.deepEqual(check.entry(dated, { day: '2026-12-18', at: '2026-12-18T10:00:00Z', mail: 'a@example.com', site: 'https://example.com' }), [])
    assert.deepEqual(check.entry(dated, { day: '', at: '' }), [])
  })

  it('names a value not of its format, and how to write it', () => {
    assert.deepEqual(check.entry(dated, { day: 'tomorrow', at: '2026-12-18 10:00' }), [
      '"day": "tomorrow" is not a date — write it as YYYY-MM-DD',
      '"at": "2026-12-18 10:00" is not a date and time — write it as YYYY-MM-DDTHH:MM:SSZ'
    ])
    assert.deepEqual(check.entry(dated, { day: '2026-02-30' }), ['"day": "2026-02-30" is not a date — write it as YYYY-MM-DD'])
    assert.deepEqual(check.entry(dated, { mail: 'nobody' }), ['"mail": "nobody" is not an email address'])
  })
})

describe('entry validation, when the type is wrong', () => {
  const check = validator()
  const typedSchema: EntitySchema = {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'code' },
      priority: { type: 'integer', description: 'urgency' },
      estimate: { type: 'number', description: 'hours' },
      done: { type: 'boolean', description: 'finished' }
    }
  }

  it('says a number or a boolean that should be text needs quotes', () => {
    assert.deepEqual(check.entry(typedSchema, { code: 1 }), ['"code": read as the number 1, not as text — put the value in quotes'])
    assert.deepEqual(check.entry(typedSchema, { code: true }), ['"code": read as the boolean true, not as text — put the value in quotes'])
  })

  it('says text that should be a number or a boolean is text', () => {
    assert.deepEqual(check.entry(typedSchema, { priority: '3' }), ['"priority": must be an integer, not the text "3"'])
    assert.deepEqual(check.entry(typedSchema, { priority: 1.5 }), ['"priority": must be an integer, not 1.5'])
    assert.deepEqual(check.entry(typedSchema, { estimate: 'soon' }), ['"estimate": must be a number, not the text "soon"'])
    assert.deepEqual(check.entry(typedSchema, { done: 'yes' }), ['"done": must be true or false, not the text "yes"'])
  })

  it('takes an empty field that is not text as holding no value', () => {
    assert.deepEqual(check.entry(typedSchema, { code: '', priority: '', estimate: '', done: '' }), [])
    const required = { ...typedSchema, required: ['priority', 'done'] }
    assert.deepEqual(check.entry(required, { priority: '', done: '' }), ['"priority": must not be empty', '"done": must not be empty'])
    assert.deepEqual(check.entry(required, { done: false }), ['no key "priority"'])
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

  it('names a format it does not know, and the ones it does', () => {
    const problems = check.schema({ type: 'object', properties: { phone: { type: 'string', format: 'phone' } } })
    assert.equal(problems.length, 1)
    assert.equal(problems[0]?.at, 'properties.phone.format')
    assert.match(problems[0]?.problem ?? '', /^unknown format "phone" — have date, time, date-time, .*email/)
  })

  it('takes a field named format as a field', () => {
    assert.deepEqual(check.schema({ type: 'object', properties: { format: { type: 'string', description: 'f' } } }), [])
  })

  it('names a key it does not know, and the one that was likely meant', () => {
    const typos = {
      type: 'object',
      'x-body': 'notes',
      properties: {
        title: { type: 'string', description: 't', requried: true },
        notes: { type: 'string', description: 'n', 'x-contnet': true }
      },
      allOf: [{ if: { properties: { status: { const: 'done' } } }, then: { properties: { finished: { minLenght: 1 } } } }]
    } as unknown as EntitySchema
    assert.deepEqual(check.schema(typos), [
      { at: 'x-body', problem: 'unknown key — minter\'s own keys are x-location and x-content' },
      { at: 'properties.title.requried', problem: 'unknown key — did you mean required?' },
      { at: 'properties.notes.x-contnet', problem: 'unknown key — did you mean x-content?' },
      { at: 'allOf.0.then.properties.finished.minLenght', problem: 'unknown key — did you mean minLength?' }
    ])
  })

  it('knows the annotations of JSON Schema, and fields named as keywords', () => {
    const annotated: EntitySchema = {
      type: 'object',
      title: 'Task',
      $comment: 'kept by hand',
      'x-location': 'tasks/${id}.md',
      properties: {
        required: { type: 'string', description: 'r', examples: ['a'], deprecated: true },
        format: { type: 'string', description: 'f', default: 'x', 'x-content': true },
        tags: { type: 'array', description: 't', items: { type: 'string', enum: ['a', 'b'] } }
      }
    }
    assert.deepEqual(check.schema(annotated), [])
  })
})

describe('a value out of its bounds', () => {
  const check = validator()
  const bounded: EntitySchema = {
    type: 'object',
    properties: {
      nick: { type: 'string', description: 'n', minLength: 3, maxLength: 4 },
      rating: { type: 'integer', description: 'r', minimum: 1, maximum: 5 },
      share: { type: 'number', description: 's', exclusiveMinimum: 0, exclusiveMaximum: 1 },
      tags: { type: 'array', description: 't', items: { type: 'integer', minimum: 0 }, minItems: 2, maxItems: 3 }
    }
  }

  it('says the least a value may be, and what it is', () => {
    assert.deepEqual(check.entry(bounded, { nick: 'ab', rating: 0, share: 0, tags: [-1] }), [
      '"nick": must be at least 3 characters, not "ab"',
      '"rating": must be at least 1, not 0',
      '"share": must be above 0, not 0',
      '"tags": must hold at least 2 items, not 1',
      '"tags/0": must be at least 0, not -1'
    ])
  })

  it('says the most a value may be, and what it is', () => {
    assert.deepEqual(check.entry(bounded, { nick: 'abcde', rating: 7, share: 1, tags: [1, 2, 3, 4] }), [
      '"nick": must be at most 4 characters, not "abcde"',
      '"rating": must be at most 5, not 7',
      '"share": must be below 1, not 1',
      '"tags": must hold at most 3 items, not 4'
    ])
  })
})

describe('validation and the console', () => {
  it('prints nothing for a rule written without its type', (t) => {
    const untyped: EntitySchema = {
      type: 'object',
      properties: { status: { type: 'string', description: 's' }, finished: { type: 'string', description: 'f' } },
      allOf: [{
        if: { required: ['status'], properties: { status: { enum: ['done'] } } },
        then: { required: ['finished'], properties: { finished: { minLength: 1 } } }
      }]
    }
    const printed = ['warn', 'log', 'error', 'info'].map((name) => t.mock.method(console, name as 'warn', () => {}))
    const check = validator()
    assert.deepEqual(check.schema(untyped), [])
    assert.deepEqual(check.entry(untyped, { status: 'done', finished: '' }), ['"finished": must not be empty'])
    assert.deepEqual(printed.flatMap((method) => method.mock.calls.map((call) => call.arguments)), [])
  })
})

describe('config validation', () => {
  it('reads the metaschema without warning on the console', (t) => {
    const metaschema = JSON.parse(readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../schemas/config.schema.json'), 'utf8'
    )) as object
    const warn = t.mock.method(console, 'warn', () => {})
    const log = t.mock.method(console, 'log', () => {})
    validator().config(metaschema, { format: 'md', schema: {} })
    assert.deepEqual([...warn.mock.calls, ...log.mock.calls].map((call) => call.arguments), [])
  })
})

describe('fields named as what every object has', () => {
  const check = validator()
  const named: EntitySchema = {
    type: 'object',
    properties: { toString: { type: 'string', description: 'x' }, constructor: { type: 'string', description: 'y' } }
  }

  it('are missing when the entry does not hold them', () => {
    assert.deepEqual(check.entry(named, {}), [])
    assert.deepEqual(check.entry({ ...named, required: ['toString'] }, {}), ['no key "toString"'])
  })
})
