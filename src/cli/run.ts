import { loadConfig } from '../app/config.ts'
import type { Deps } from '../app/ports.ts'
import { COMMANDS, overview } from './commands.ts'

/** `--config <path>` works with every command, so it is taken out before anything else parses. */
function takeConfig (argv: string[]): { config?: string, args: string[] } {
  const args: string[] = []
  let config: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i] as string
    if (argument === '--config') { config = argv[++i]; continue }
    if (argument.startsWith('--config=')) { config = argument.slice('--config='.length); continue }
    args.push(argument)
  }
  return { config, args }
}
import { fail, ok, type Result } from './result.ts'

/**
 * One invocation, start to finish, as data: no printing, no exiting. The entry point turns the
 * result into streams and a status code, and tests read it directly.
 */
export async function run (argv: string[], deps: Deps): Promise<Result> {
  const { config, args } = takeConfig(argv)
  const [name, ...rest] = args
  if (config) deps = { ...deps, config }
  const command = name && name !== '--help' ? COMMANDS[name] : COMMANDS.help

  try {
    const config = loadConfig(deps)
    if (!command) return { out: [overview(config)], err: [`mint: no such command "${name}"`], code: 1 }
    return await command.run(deps, config, rest)
  } catch (error) {
    return fail(`mint${name ? ` ${name}` : ''}: ${(error as Error).message}`)
  }
}

export { ok, fail, type Result }
