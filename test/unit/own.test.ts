import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { own } from '../../src/domain/own.ts'

describe('own', () => {
  const record: Record<string, number> = { a: 1 }

  it('gives what the record holds under the key', () => {
    assert.equal(own(record, 'a'), 1)
  })

  it('gives nothing for a key every object has, such as toString', () => {
    for (const key of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      assert.equal(own(record, key), undefined, key)
    }
  })

  it('gives what the record holds under such a key when it holds one', () => {
    const odd = JSON.parse('{"__proto__": 1, "toString": 2}') as Record<string, number>
    assert.equal(own(odd, '__proto__'), 1)
    assert.equal(own(odd, 'toString'), 2)
  })
})
