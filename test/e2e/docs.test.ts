import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const BIN = join(ROOT, 'minter.ts')

/** process.env without MINTER_DIR, so a developer's own shell cannot point minter elsewhere. */
const { MINTER_DIR: _unused, ...ENV } = process.env

const temps: string[] = []
const temp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'minter-docs-'))
  temps.push(dir)
  return dir
}
after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }) })

/** A `minter` on PATH that runs this checkout, so the examples run as they are written. */
const bin = temp()
writeFileSync(join(bin, 'minter'), `#!/bin/sh\nexec "${process.execPath}" "${BIN}" "$@"\n`)
chmodSync(join(bin, 'minter'), 0o755)
const env = { ...ENV, PATH: `${bin}${delimiter}${ENV.PATH ?? ''}` }

interface Block { lang: string, text: string }

/** The fenced blocks of a markdown file, in order. */
const blocks = (markdown: string): Block[] =>
  [...markdown.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].map(([, lang, text]) => ({ lang: lang ?? '', text: text ?? '' }))

/** A yaml block that is a whole config, rather than a piece of one. */
const isConfig = (block: Block): boolean => block.lang === 'yaml' && /^schema:/m.test(block.text)

/** The commands of an sh block, without their comments, leaving out what installs software. */
const commands = (block: Block): string[] =>
  block.text.split('\n')
    .map((line) => line.replace(/\s+#\s.*$/, '').trim())
    .filter((line) => line && !line.startsWith('npm ') && !line.includes('skill install'))

async function sh (cwd: string, line: string): Promise<{ code: number, stdout: string, stderr: string }> {
  try {
    const { stdout, stderr } = await exec('sh', ['-c', line], { cwd, env })
    return { code: 0, stdout, stderr }
  } catch (error) {
    const failed = error as { code: number, stdout: string, stderr: string }
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr }
  }
}

/**
 * Every config in a document is written to a folder of its own and checked; every command of the
 * sh blocks after it runs in that folder, as a reader following along would run it.
 */
function runs (file: string): void {
  describe(file, () => {
    const found = blocks(readFileSync(join(ROOT, file), 'utf8'))
    let folder: string | undefined
    let config = 0
    for (const block of found) {
      if (isConfig(block)) {
        const dir = temp()
        folder = dir
        config++
        it(`config ${config} is valid`, async () => {
          writeFileSync(join(dir, 'minter.yaml'), block.text)
          const result = await sh(dir, 'minter schema validate')
          assert.equal(result.code, 0, result.stdout + result.stderr)
          assert.equal(result.stderr, '')
        })
      } else if (block.lang === 'sh' && folder) {
        const dir = folder
        for (const line of commands(block)) {
          it(`runs: ${line}`, async () => {
            const result = await sh(dir, line)
            assert.equal(result.code, 0, result.stdout + result.stderr)
            assert.equal(result.stderr, '')
          })
        }
      }
    }
    it('has a config to run against', () => assert.ok(config > 0))
  })
}

runs('README.md')
runs('skill/SKILL.md')

describe('minter help config', () => {
  it('gives an example that is valid and makes an entry', async () => {
    const dir = temp()
    const help = await sh(dir, 'minter help config')
    assert.equal(help.code, 0, help.stderr)
    const lines = help.stdout.split('\n')
    const start = lines.indexOf('  format: md')
    assert.ok(start >= 0, 'no example starting with "  format: md"')
    const end = lines.findIndex((line, index) => index > start && !line.startsWith('  '))
    writeFileSync(join(dir, 'minter.yaml'), lines.slice(start, end).map((line) => line.slice(2)).join('\n') + '\n')
    for (const line of ['minter schema validate', 'minter new note --title "Buy milk" "Two litres."', 'minter validate']) {
      const result = await sh(dir, line)
      assert.equal(result.code, 0, `${line}: ${result.stdout}${result.stderr}`)
      assert.equal(result.stderr, '')
    }
  })
})
