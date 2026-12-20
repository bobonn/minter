import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { checkVersion } from '../../scripts/checkVersion.ts'

describe('checkVersion', () => {
  it('accepts a higher version and drops a leading v', () => {
    assert.equal(checkVersion('0.1.0', '0.1.1'), '0.1.1')
    assert.equal(checkVersion('0.1.0', 'v1.0.0'), '1.0.0')
    assert.equal(checkVersion('0.9.9', '0.10.0'), '0.10.0')
  })

  it('orders prereleases below their release and by identifier', () => {
    assert.equal(checkVersion('0.1.0', '0.2.0-beta.0'), '0.2.0-beta.0')
    assert.equal(checkVersion('0.2.0-beta.0', '0.2.0-beta.1'), '0.2.0-beta.1')
    assert.equal(checkVersion('0.2.0-beta.9', '0.2.0-beta.10'), '0.2.0-beta.10')
    assert.equal(checkVersion('0.2.0-alpha.1', '0.2.0-beta'), '0.2.0-beta')
    assert.equal(checkVersion('0.2.0-beta', '0.2.0-beta.0'), '0.2.0-beta.0')
    assert.equal(checkVersion('0.2.0-1', '0.2.0-beta'), '0.2.0-beta')
    assert.equal(checkVersion('0.2.0-beta.1', '0.2.0'), '0.2.0')
  })

  it('refuses the same or a lower version, saying which is current', () => {
    assert.throws(() => checkVersion('0.2.0', '0.2.0'), /version 0\.2\.0 is not above the current 0\.2\.0/)
    assert.throws(() => checkVersion('0.2.0', '0.1.9'), /not above the current 0\.2\.0/)
    assert.throws(() => checkVersion('0.2.0', '0.2.0-beta.3'), /not above/)
    assert.throws(() => checkVersion('0.2.0-beta.1', '0.2.0-beta.0'), /not above/)
  })

  it('refuses what is not a plain MAJOR.MINOR.PATCH version, saying what it accepts', () => {
    for (const wanted of ['1.0', 'abc', '01.0.0', '1.0.0+build.1', '1.0.0-', ' 1.0.0', '1.0.0-beta..1']) {
      assert.throws(() => checkVersion('0.1.0', wanted), /not a version — expected MAJOR\.MINOR\.PATCH/, wanted)
    }
  })
})
