import { isAbsolute, relative, sep } from 'node:path'
import { parseArgs, type ParseArgsConfig } from 'node:util'
import { stringify } from 'yaml'
import { entities, entity, findConfig, whyNoConfig } from '../app/config.ts'
import { createEntry } from '../app/createEntry.ts'
import type { Deps } from '../app/ports.ts'
import { sourcesFor } from '../app/sources.ts'
import { validateConfig } from '../app/validateConfig.ts'
import { AGENTS, installSkill, type Outcome } from '../app/installSkill.ts'
import { validateEntries } from '../app/validateEntries.ts'
import { contentField, fieldsOf, locationOf } from '../domain/schema.ts'
import { placeholders } from '../domain/template.ts'
import type { Config, Given } from '../domain/types.ts'
import { fail, ok, type Result } from './result.ts'
import { CONFIG_HELP, fieldHelp, plural, type Extra } from './text.ts'

/** Loads the config on first call. Commands call it only when they need it: help works without. */
export type LoadConfig = () => Config

export interface Command {
  summary: string
  help (deps: Deps, config: LoadConfig, name?: string): string
  run (deps: Deps, config: LoadConfig, argv: string[]): Promise<Result>
}

/** The flags that ask for help, wherever a command takes flags. */
export const HELP = ['--help', '-h']

const NO_CONFIG = 'no config here yet'
const GET_CONFIG = 'create minter.yaml (minter help config shows how), or pass --config <path>'

/**
 * The entity names for help text, or why there are none: no config found, or one that does not load.
 * Told where to look, by --config or $MINTER_DIR, the why says what went wrong there; otherwise how to
 * get a config at all.
 */
function entityNames (deps: Deps, config: LoadConfig): { names: string[] } | { missing: string, why: string } {
  if (!findConfig(deps)) {
    return { missing: NO_CONFIG, why: deps.config || deps.env.MINTER_DIR ? whyNoConfig(deps) : GET_CONFIG }
  }
  try {
    return { names: entities(config()) }
  } catch (error) {
    return { missing: 'the config does not load', why: (error as Error).message }
  }
}

/** The `<entity>` line of a command's help. */
function entityLine (deps: Deps, config: LoadConfig): string {
  const found = entityNames(deps, config)
  return 'names' in found ? `one of: ${found.names.join(', ')}` : `${found.missing}: ${found.why.replaceAll('\n', ' ')}`
}

/**
 * parseArgs, with its refusals in minter's words: what was wrong, and what the command takes. Any
 * other refusal is passed on as it is.
 */
function parse<T extends ParseArgsConfig> (config: T): ReturnType<typeof parseArgs<T>> {
  try {
    return parseArgs(config)
  } catch (error) {
    const { message } = error as Error
    const unknown = /^Unknown option '([^']+)'/.exec(message)?.[1]
    if (unknown) {
      const have = Object.keys(config.options ?? {}).map((name) => `--${name}`).join(', ')
      throw new Error(`unknown option "${unknown}" — have ${have}`)
    }
    const valueless = /^Option '(?:-\w, )?(--[^ ']+) <value>' argument missing/.exec(message)?.[1]
    if (valueless) throw new Error(`${valueless} needs a value: ${valueless} <value>`)
    throw error
  }
}

/** Placeholders of an entity's location: each becomes a required option of its own. */
const locationParams = (deps: Deps, config: Config, name: string): string[] =>
  placeholders(locationOf(entity(config, name), name), sourcesFor(deps))

/** The options a location takes besides the fields: a field the location also takes is listed as a field. */
const locationExtras = (deps: Deps, config: Config, name: string): Extra[] => {
  const fields = fieldsOf(entity(config, name)).map((field) => field.name)
  return locationParams(deps, config, name).filter((param) => !fields.includes(param))
    .map((param): Extra => [`--${param}`, 'part of the location (required)'])
}

/** The fields of an entity as its help lists them, each one the location takes among them. */
const fieldLines = (deps: Deps, config: Config, name: string, extra: Extra[] = []): string =>
  fieldHelp(fieldsOf(entity(config, name)), [...locationExtras(deps, config, name), ...extra], locationParams(deps, config, name))

/** What `minter help <entity>` says, as data: everything minter new needs to be called right. */
function entityAbout (deps: Deps, config: Config, name: string): object {
  const found = entity(config, name)
  return {
    entity: name,
    description: String(found.description ?? '').trim(),
    location: locationOf(found, name),
    options: locationParams(deps, config, name).map((param) => ({ name: param, description: 'part of the location', required: true })),
    fields: fieldsOf(found)
  }
}

/** What the overview says, as data: the commands, and the entities or why there are none. */
function overviewAbout (deps: Deps, config: LoadConfig): object {
  const found = entityNames(deps, config)
  return {
    commands: Object.entries(COMMANDS).map(([name, command]) => ({ name, summary: command.summary })),
    entities: 'names' in found ? found.names : [],
    ...('names' in found ? {} : { problem: `${found.missing}: ${found.why}` })
  }
}

const asJson = (data: object): Result => ok(JSON.stringify(data, null, 2))

/** A path as people read it: from the working directory when the file is under it, else whole. */
function shown (deps: Deps, path: string): string {
  const near = relative(deps.cwd, path)
  const outside = !near || near === '..' || near.startsWith(`..${sep}`) || isAbsolute(near)
  return outside ? path : near
}

/** A command's help: its text, or under --json the text as `usage`, or an entity described in full. */
function helped (command: string, deps: Deps, config: LoadConfig, json: boolean | undefined, name?: string): Result {
  if (!json) return ok((COMMANDS[command] as Command).help(deps, config, name))
  return asJson(name ? entityAbout(deps, config(), name) : { command, usage: (COMMANDS[command] as Command).help(deps, config) })
}

export const newEntry: Command = {
  summary: 'create a new entry of an entity',

  help (deps, config, name) {
    if (!name) {
      return `minter new <entity> [<content> | -] [options]

Creates one entry: fields come from the entity's schema, the body from the content field. A field
left unset stays empty. An entry whose file is already there is refused, not overwritten.

  <entity>             ${entityLine(deps, config)}
  <content>            the body; - reads it from stdin
  --<field> <value>    a field; repeat it for each item of a list
  --json               print the result as JSON
  --dry-run            print the entry instead of writing it

minter new <entity> --help for the fields of one entity`
    }
    return `minter new ${name} [<content> | -] [options]

The body is read from its flag or the positional argument; a lone - reads it from stdin. Fields left
unset stay empty. An entry whose file is already there is refused, not overwritten.

${fieldLines(deps, config(), name, [
  ['--json', 'print the result as JSON'],
  ['--dry-run', 'print the entry instead of writing it']
])}`
  },

  async run (deps, config, argv) {
    const [name, ...rest] = argv
    if (!name || name.startsWith('-')) return helped('new', deps, config, argv.includes('--json'))

    const loaded = config()
    const fields = fieldsOf(entity(loaded, name))
    const params = locationParams(deps, loaded, name)
    const { values, positionals } = parse({
      args: rest,
      allowPositionals: true,
      options: {
        ...Object.fromEntries(fields.map((field) => [
          field.name,
          { type: 'string' as const, ...(field.type === 'array' ? { multiple: true } : {}) }
        ])),
        ...Object.fromEntries(params.map((param) => [param, { type: 'string' as const }])),
        json: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const flags = values as Record<string, string | string[] | boolean | undefined>
    if (values.help) return helped('new', deps, config, values.json, name)

    // Only what was passed: createEntry gives the rest their defaults, or leaves them empty.
    let given: Given = Object.fromEntries(fields.flatMap((field): Array<[string, string | string[]]> => {
      const passed = flags[field.name]
      if (passed === undefined || typeof passed === 'boolean') return []
      if (field.type === 'array') return [[field.name, Array.isArray(passed) ? passed : [passed]]]
      return [[field.name, Array.isArray(passed) ? String(passed.at(-1)) : passed]]
    }))

    const body = contentField(fields)
    if (positionals.length) {
      if (!body) {
        throw new Error(`unexpected argument "${positionals.join(' ')}" — ${name} has no body field; give fields as --<field> <value>`)
      }
      if (flags[body.name] !== undefined) {
        throw new Error(`the body is given twice, as an argument and as --${body.name} — give it once`)
      }
      // stdin only when asked for: a pipe nobody closes would otherwise keep minter waiting for
      // good.
      const fromStdin = positionals.length === 1 && positionals[0] === '-'
      given = { ...given, [body.name]: fromStdin ? (await deps.readStdin()).trim() : positionals.join(' ').trim() }
    }

    const filled: Record<string, string> = {}
    for (const param of params) {
      const passed = flags[param]
      if (!passed || typeof passed !== 'string') throw new Error(`missing --${param}, the location needs it`)
      filled[param] = passed
    }

    const dryRun = Boolean(values['dry-run'])
    const { path, text, fields: written } = createEntry(deps, loaded, { entity: name, given, params: filled, dryRun })

    if (values.json) return ok(JSON.stringify({ entity: name, path, dryRun, fields: written }))
    return ok(dryRun ? `${shown(deps, path)}\n\n${text}` : shown(deps, path))
  }
}

export const validate: Command = {
  summary: 'check stored entries against their schema',

  help: (deps, config) => `minter validate [<entity>] [--json]

Checks the entries of every entity, or of one: each file whose path fits its x-location. Reports
what does not match the schema and exits 1 when something does not. Files of the format under a
location's folder that fit no location are listed and not checked.

  <entity>    ${entityLine(deps, config)}
  --json      print the problems as JSON`,

  async run (deps, config, argv) {
    const { values, positionals } = parse({
      args: argv,
      allowPositionals: true,
      options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } }
    })
    if (values.help) return helped('validate', deps, config, values.json)

    const [name] = positionals
    const loaded = config()
    const { checked, problems, strays, unreadable } = validateEntries(deps, loaded, name)

    if (values.json) {
      const text = JSON.stringify({ checked, problems, strays }, null, 2)
      return problems.length ? { out: [text], err: [], code: 1 } : ok(text)
    }
    const unchecked = strays.length
      ? [`\n${plural(strays.length, 'file fits', 'files fit')} no location and ${strays.length === 1 ? 'was' : 'were'} not checked:\n` +
          strays.map((path) => `  ${shown(deps, path)}`).join('\n')]
      : []
    if (!problems.length) {
      const where = (name ? [name] : entities(loaded)).join(', ')
      return ok(`${where}: ${plural(checked, 'entry', 'entries')}, all valid`, ...unchecked)
    }
    const files = new Set(problems.map(({ path }) => path).filter((path) => !unreadable.includes(path))).size
    const folders = unreadable.length ? ` and in ${plural(unreadable.length, 'folder', 'folders')} it could not read` : ''
    return fail(
      ...problems.map(({ path, problem }) => `${shown(deps, path)}: ${problem}`),
      `\n${plural(problems.length, 'problem', 'problems')} in ${files} of ${plural(checked, 'entry', 'entries')}${folders}`,
      ...unchecked
    )
  }
}

export const schema: Command = {
  summary: 'print or validate the schema',

  help: (deps, config) => `minter schema <entity> [--json]
minter schema validate [--json]

Prints the schema of one entity, or checks the whole config for syntax and values.

  <entity>    ${entityLine(deps, config)}
  validate    report every problem in the config; exits 1 when there is one
  --json      print the parsed fields instead of the YAML, or the problems as JSON`,

  async run (deps, config, argv) {
    const { values, positionals } = parse({
      args: argv,
      allowPositionals: true,
      options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } }
    })
    const [name] = positionals
    if (values.help || !name) return helped('schema', deps, config, values.json)

    const loaded = config()
    if (name === 'validate') {
      const problems = validateConfig(deps, loaded)
      if (values.json) {
        const report = { file: loaded.file, format: loaded.format, entities: entities(loaded), problems }
        const text = JSON.stringify(report, null, 2)
        return problems.length ? { out: [text], err: [], code: 1 } : ok(text)
      }
      if (!problems.length) {
        const count = plural(entities(loaded).length, 'entity', 'entities')
        return ok(`${loaded.file}: valid — format ${loaded.format}, ${count}`)
      }
      return fail(...problems.map(({ at, problem }) => `${at}: ${problem}`), `\n${plural(problems.length, 'problem', 'problems')}`)
    }

    const found = entity(loaded, name)
    return ok(values.json
      ? JSON.stringify(fieldsOf(found), null, 2)
      : stringify({ [name]: found }, { lineWidth: 0 }).trimEnd())
  }
}

export const skill: Command = {
  summary: 'install the agent skill for this CLI',

  help: () => `minter skill install [options]

Puts the skill where agents read skills from. Running it again writes the newer copy, so this is
also how it is updated.

  --agents <list>  comma separated: ${Object.keys(AGENTS).join(', ')} (default: those already here)
  --global         install under the home directory instead of the working directory
  --dry-run        say what would happen without writing
  --json           print the placements as JSON`,

  async run (deps, config, argv) {
    const { values, positionals } = parse({
      args: argv,
      allowPositionals: true,
      options: {
        agents: { type: 'string' },
        global: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const [action] = positionals
    if (values.help || action !== 'install') return helped('skill', deps, config, values.json)

    const dryRun = Boolean(values['dry-run'])
    const placements = installSkill(deps, deps.skill, {
      agents: values.agents ? values.agents.split(',').map((agent) => agent.trim()) : [],
      global: Boolean(values.global),
      dryRun
    })

    if (values.json) return ok(JSON.stringify(placements.map((placement) => ({ ...placement, dryRun })), null, 2))
    return ok(...placements.map(({ agent, path, outcome }) => `${dryRun ? WOULD[outcome] : outcome}: ${path} (${agent})`))
  }
}

/** What a dry run says in place of what was done. */
const WOULD: Record<Outcome, string> = { installed: 'would install', updated: 'would update', unchanged: 'unchanged' }

export const help: Command = {
  summary: 'explain a command or an entity',

  help: (deps, config) => `minter help [<command> | config | <entity>]

Without an argument, lists the commands. With a command, prints its options; with config, how to
write minter.yaml; with an entity, prints its fields and what each one means.

  <entity>    ${entityLine(deps, config)}`,

  async run (deps, config, argv) {
    const { values, positionals } = parse({
      args: argv,
      allowPositionals: true,
      options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } }
    })
    const [name] = positionals
    if (values.help) return helped('help', deps, config, values.json)
    if (!name) return values.json ? asJson(overviewAbout(deps, config)) : ok(overview(deps, config))
    if (Object.hasOwn(COMMANDS, name)) return helped(name, deps, config, values.json)
    if (name === 'config') return values.json ? asJson({ topic: 'config', usage: CONFIG_HELP }) : ok(CONFIG_HELP)
    const loaded = config()
    if (!entities(loaded).includes(name)) throw new Error(`no command or entity "${name}"`)
    if (values.json) return asJson(entityAbout(deps, loaded, name))

    const found = entity(loaded, name)
    const about = String(found.description ?? '').trim()
    const head = about ? `${name}\n\n${about}\n\nfields\n` : `${name} fields\n`
    return ok(`${head}\n${fieldLines(deps, loaded, name)}`)
  }
}

export const COMMANDS: Record<string, Command> = { new: newEntry, validate, schema, skill, help }

/** The entity line of the overview: the names, or why there are none and what to do. */
function overviewEntities (deps: Deps, config: LoadConfig): string {
  const found = entityNames(deps, config)
  return 'names' in found
    ? `minter help <entity> for the fields of one entity: ${found.names.join(', ')}`
    : `minter help <entity> for the fields of one entity — ${found.missing}:\n${found.why}`
}

export const overview = (deps: Deps, config: LoadConfig): string => `minter <command> [arguments]

${Object.entries(COMMANDS).map(([name, command]) => `  ${name.padEnd(10)}${command.summary}`).join('\n')}

minter help <command> for the options of one command
minter help config for how to write minter.yaml
minter --version prints the version
${overviewEntities(deps, config)}

--config <path> works with any command. Without it minter reads $MINTER_DIR/minter.yaml when
MINTER_DIR is set, and otherwise ./minter.yaml, then ~/.minter/minter.yaml.`
