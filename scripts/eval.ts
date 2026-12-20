/**
 * Runs the evals of the skill, skill/evals/, against this checkout: packs it, installs the package
 * into .eval/, and runs `claude plugin eval` with that minter first on the PATH. Arguments go on to
 * claude plugin eval, after the defaults here, so they win: `npm run eval -- --runs 1 --case create`.
 *
 * The sandbox of the runs shows an agent its workspace and the folders on the PATH, and nothing
 * else of this machine: the folder put on the PATH holds the whole install, and the link to the
 * binary points inside it. The temporary folders of the runs go under .eval/ as well: the sandbox
 * does not let an agent write in a folder under /tmp.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const work = join(root, '.eval')
const prefix = join(work, 'npm')
const temp = join(work, 'tmp')

rmSync(work, { recursive: true, force: true })
mkdirSync(temp, { recursive: true })
const packed = execFileSync('npm', ['pack', '--silent', '--pack-destination', work], { cwd: root, encoding: 'utf8' })
const tarball = join(work, packed.trim().split('\n').at(-1) ?? '')
execFileSync('npm', ['install', '--silent', '--global', '--prefix', prefix, tarball], { stdio: 'inherit' })

if (process.platform !== 'win32') symlinkSync(join('bin', 'minter'), join(prefix, 'minter'))
const run = spawnSync('claude', [
  'plugin', 'eval', join(root, 'skill'),
  '--scaffold',
  '--allow-tools', 'Bash', 'Write', 'Edit',
  '--trust-plugin',
  '--no-publish',
  '--model', 'sonnet',
  '--judge-model', 'sonnet',
  '--max-cost-usd', '20',
  ...process.argv.slice(2)
], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PATH: `${prefix}${delimiter}${process.env.PATH ?? ''}`, TMPDIR: temp }
})
process.exit(run.status ?? 1)
