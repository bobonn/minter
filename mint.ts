#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { nodeDeps } from './src/adapters/node.ts'
import { run } from './src/cli/run.ts'

const result = await run(process.argv.slice(2), nodeDeps())
for (const line of result.out) console.log(line)
for (const line of result.err) console.error(line)
process.exit(result.code)
