/**
 * Keeps the Claude Code plugin in plugin/ in step with the package: its version is the version of
 * minter its hooks install, and its skill is skill/SKILL.md. npm runs this as the `version`
 * script, so the Release workflow's version commit carries both; test/e2e/plugin.test.ts fails
 * when they drift apart between releases.
 *
 *   node scripts/syncPlugin.ts
 */
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = join(root, 'plugin/.claude-plugin/plugin.json')

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
const plugin = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>
writeFileSync(manifest, `${JSON.stringify({ ...plugin, version }, null, 2)}\n`)
cpSync(join(root, 'skill/SKILL.md'), join(root, 'plugin/skills/minter/SKILL.md'))
