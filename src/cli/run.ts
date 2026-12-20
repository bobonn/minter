import { loadConfig } from '../app/config.ts'
import type { Deps } from '../app/ports.ts'
import type { Config } from '../domain/types.ts'
import { COMMANDS, HELP, overview } from './commands.ts'
import { Problems } from '../domain/problems.ts'
import { own } from '../domain/own.ts'
import { fail, ok, shownSafely, type Result } from './result.ts'

const NO_PATH = '--config needs a path: --config <path> or --config=<path>'

/**
 * `--config <path>` works with every command, so it is taken out before anything else parses. What
 * follows `--` is the command's text, not options, and is left as it is. A `--config` with no path
 * is refused rather than ignored: the config it would have named is not the one found instead.
 */
function takeConfig (argv: string[]): { config?: string, args: string[] } | { problem: string } {
  const args: string[] = []
  let config: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i] as string
    if (argument === '--') { args.push(...argv.slice(i)); break }
    if (argument === '--config' || argument.startsWith('--config=')) {
      const path = argument === '--config' ? argv[++i] : argument.slice('--config='.length)
      if (!path || path.startsWith('-')) return { problem: NO_PATH }
      config = path
      continue
    }
    args.push(argument)
  }
  return { config, args }
}

/** `--json` before `--`: the caller reads stdout as JSON, failures included. */
function wantsJson (argv: string[]): boolean {
  const end = argv.indexOf('--')
  return (end < 0 ? argv : argv.slice(0, end)).includes('--json')
}

/**
 * One invocation, start to finish, as data: no printing, no exiting. The entry point turns the
 * result into streams and a status code, and tests read it directly.
 */
export async function run (argv: string[], deps: Deps): Promise<Result> {
  return shownSafely(await answer(argv, deps))
}

async function answer (argv: string[], deps: Deps): Promise<Result> {
  const json = wantsJson(argv)
  // One JSON object on stdout and nothing on stderr: a caller that reads both as one still parses it.
  const failed = (who: string, message: string): Result =>
    json ? { out: [JSON.stringify({ error: message })], err: [], code: 1 } : fail(`${who}: ${message}`)
  // Several problems: a list under what they are about. One alone reads best on its own line.
  const listed = (who: string, { about, problems }: Problems): Result => {
    if (json) return { out: [JSON.stringify({ error: about, problems })], err: [], code: 1 }
    return problems.length === 1 ? fail(`${who}: ${problems[0]}`) : fail(`${who}: ${about}:`, ...problems.map((one) => `  ${one}`))
  }

  const taken = takeConfig(argv)
  if ('problem' in taken) return failed('minter', taken.problem)
  const { config: path, args } = taken
  const [name, ...rest] = args
  if (path) deps = { ...deps, config: path }
  if (name === '--version' || name === '-v') {
    return ok(rest.includes('--json') ? JSON.stringify({ version: deps.version }) : deps.version)
  }
  // Bare minter, --help and --json alone are all the overview, which is help's to give.
  const overviewAsked = name === undefined || HELP.includes(name) || name === '--json'
  const command = overviewAsked ? COMMANDS.help : own(COMMANDS, name)
  const commandArgs = overviewAsked ? args.filter((arg) => !HELP.includes(arg)) : rest

  // Loaded when a command first asks, so that help and skill work where there is no config.
  let loaded: Config | undefined
  const config = (): Config => (loaded ??= loadConfig(deps))

  try {
    if (!command && json) return failed('minter', `no such command "${name}" — have ${Object.keys(COMMANDS).join(', ')}`)
    if (!command) return { out: [overview(deps, config)], err: [`minter: no such command "${name}"`], code: 1 }
    return await command.run(deps, config, commandArgs)
  } catch (error) {
    const who = `minter${name ? ` ${name}` : ''}`
    return error instanceof Problems ? listed(who, error) : failed(who, (error as Error).message)
  }
}

export { ok, fail, type Result }
