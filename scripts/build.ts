/**
 * Builds the package npm publishes. Node strips types only outside node_modules, so an installed
 * copy has to be JavaScript. dist/ mirrors the repository root — dist/minter.js, dist/src/…,
 * dist/schemas/, dist/skill/SKILL.md — so src/adapters/node.ts finds the shipped files from either
 * one. The evals beside SKILL.md test the skill and stay out of the package.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')

rmSync(dist, { recursive: true, force: true })
execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.build.json')], { stdio: 'inherit' })
cpSync(join(root, 'schemas'), join(dist, 'schemas'), { recursive: true })
cpSync(join(root, 'skill', 'SKILL.md'), join(dist, 'skill', 'SKILL.md'))

// The source shebang silences the type-stripping warning; the built file has no types to strip,
// and a plain `env node` is the one every platform's npm shim understands.
const entry = join(dist, 'minter.js')
writeFileSync(entry, readFileSync(entry, 'utf8').replace(/^#!.*\n/, '#!/usr/bin/env node\n'))
chmodSync(entry, 0o755)
