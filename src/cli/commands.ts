import { parseArgs } from 'node:util'
import { stringify } from 'yaml'
import { entities, entity } from '../app/config.ts'
import { createEntry } from '../app/createEntry.ts'
import type { Deps } from '../app/ports.ts'
import { sourcesFor } from '../app/sources.ts'
import { validateConfig } from '../app/validateConfig.ts'
import { AGENTS, installSkill } from '../app/installSkill.ts'
import { validateEntries } from '../app/validateEntries.ts'
import { contentField, fieldsOf, locationOf } from '../domain/schema.ts'
import { applyDefaults, placeholders } from '../domain/template.ts'
import type { Config, Given } from '../domain/types.ts'
import { fail, ok, type Result } from './result.ts'
import { fieldHelp, plural, type Extra } from './text.ts'

export interface Command {
  summary: string
  help (deps: Deps, config: Config, name?: string): string
  run (deps: Deps, config: Config, argv: string[]): Promise<Result>
}

/** Placeholders of an entity's location: each becomes a required option of its own. */
const locationParams = (deps: Deps, config: Config, name: string): string[] =>
  placeholders(locationOf(entity(config, name), name), sourcesFor(deps))

const locationExtras = (deps: Deps, config: Config, name: string): Extra[] =>
  locationParams(deps, config, name).map((param): Extra => [`--${param}`, 'part of the location (required)'])

export const newEntry: Command = {
  summary: 'create a new entry of an entity',

  help (deps, config, name) {
    if (!name) {
      return `mint new <entity> <content> [options]

Creates one entry: fields come from the entity's schema, the body from the content field.

  <entity>    one of: ${entities(config).join(', ')}

mint new <entity> --help for the fields of one entity`
    }
    return `mint new ${name} <content> [options]

The body is read from its flag, the positional argument or stdin. Fields left unset stay empty.

${fieldHelp(fieldsOf(entity(config, name)), [
  ...locationExtras(deps, config, name),
  ['--json', 'print the result as JSON'],
  ['--dry-run', 'print the entry instead of writing it']
])}`
  },

  async run (deps, config, argv) {
    const [name, ...rest] = argv
    if (!name || name.startsWith('-')) return ok(this.help(deps, config))

    const fields = fieldsOf(entity(config, name))
    const params = locationParams(deps, config, name)
    const { values, positionals } = parseArgs({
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
        help: { type: 'boolean' }
      }
    })
    const flags = values as Record<string, string | string[] | boolean | undefined>
    if (values.help) return ok(this.help(deps, config, name))

    const given: Given = Object.fromEntries(fields.map((field) => {
      const passed = flags[field.name]
      if (field.type === 'array') return [field.name, Array.isArray(passed) ? passed : passed ? [String(passed)] : []]
      return [field.name, Array.isArray(passed) ? String(passed.at(-1)) : String(passed ?? '')]
    }))

    const body = contentField(fields)
    if (body && !given[body.name]) given[body.name] = positionals.join(' ').trim() || (await deps.readStdin()).trim()
    applyDefaults(fields, given, sourcesFor(deps))

    const filled: Record<string, string> = {}
    for (const param of params) {
      const passed = flags[param]
      if (!passed || typeof passed !== 'string') throw new Error(`missing --${param}, the location needs it`)
      filled[param] = passed
    }

    const dryRun = Boolean(values['dry-run'])
    const { path, text } = createEntry(deps, config, { entity: name, given, params: filled, dryRun })

    if (values.json) return ok(JSON.stringify({ entity: name, path, dryRun, fields: given }))
    return ok(dryRun ? `${path}\n\n${text}` : path)
  }
}

export const validate: Command = {
  summary: 'check stored entries against their schema',

  help: (_deps, config) => `mint validate [<entity>] [--json]

Walks the entries of every entity, or of one, and reports what does not match the schema.
Exits 1 when something does not.

  <entity>    one of: ${entities(config).join(', ')}
  --json      print the problems as JSON`,

  async run (deps, config, argv) {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { json: { type: 'boolean' }, help: { type: 'boolean' } }
    })
    if (values.help) return ok(this.help(deps, config))

    const [name] = positionals
    const { checked, problems } = validateEntries(deps, config, name)

    if (values.json) {
      const text = JSON.stringify({ checked, problems }, null, 2)
      return problems.length ? { out: [text], err: [], code: 1 } : ok(text)
    }
    if (!problems.length) {
      const where = (name ? [name] : entities(config)).join(', ')
      return ok(`${where}: ${plural(checked, 'entry', 'entries')}, all valid`)
    }
    return fail(
      ...problems.map(({ path, problem }) => `${path}: ${problem}`),
      `\n${plural(problems.length, 'problem', 'problems')}`
    )
  }
}

export const schema: Command = {
  summary: 'print or validate the schema',

  help: (_deps, config) => `mint schema <entity> [--json]
mint schema validate

Prints the schema of one entity, or checks the whole config for syntax and values.

  <entity>    one of: ${entities(config).join(', ')}
  validate    report every problem in the config; exits 1 when there is one
  --json      print the parsed fields instead of the YAML`,

  async run (deps, config, argv) {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { json: { type: 'boolean' }, help: { type: 'boolean' } }
    })
    const [name] = positionals
    if (values.help || !name) return ok(this.help(deps, config))

    if (name === 'validate') {
      const problems = validateConfig(deps, config)
      if (!problems.length) {
        const count = plural(entities(config).length, 'entity', 'entities')
        return ok(`${config.file}: valid — format ${config.format}, ${count}`)
      }
      return fail(...problems, `\n${plural(problems.length, 'problem', 'problems')}`)
    }

    const found = entity(config, name)
    return ok(values.json
      ? JSON.stringify(fieldsOf(found), null, 2)
      : stringify({ [name]: found }, { lineWidth: 0 }).trimEnd())
  }
}

export const skill: Command = {
  summary: 'install the agent skill for this CLI',

  help: () => `mint skill install [options]

Puts the skill where agents read skills from. Running it again writes the newer copy, so this is
also how it is updated.

  --agents <list>  comma separated: ${Object.keys(AGENTS).join(', ')} (default: those already here)
  --global         install under the home directory instead of the working directory
  --dry-run        say what would happen without writing
  --json           print the placements as JSON`,

  async run (deps, config, argv) {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        agents: { type: 'string' },
        global: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        json: { type: 'boolean' },
        help: { type: 'boolean' }
      }
    })
    const [action] = positionals
    if (values.help || action !== 'install') return ok(this.help(deps, config))

    const placements = installSkill(deps, deps.skill, {
      agents: values.agents ? values.agents.split(',').map((agent) => agent.trim()) : [],
      global: Boolean(values.global),
      dryRun: Boolean(values['dry-run'])
    })

    if (values.json) return ok(JSON.stringify(placements, null, 2))
    return ok(...placements.map(({ agent, path, outcome }) => `${outcome}: ${path} (${agent})`))
  }
}

export const help: Command = {
  summary: 'explain a command or an entity',

  help: (_deps, config) => `mint help [<command> | <entity>]

Without an argument, lists the commands. With a command, prints its options; with an entity,
prints its fields and what each one means.

  <entity>    one of: ${entities(config).join(', ')}`,

  async run (deps, config, argv) {
    const [name] = argv
    if (!name) return ok(overview(config))
    const command = COMMANDS[name]
    if (command) return ok(command.help(deps, config))
    if (!entities(config).includes(name)) throw new Error(`no command or entity "${name}"`)

    const found = entity(config, name)
    const about = String(found.description ?? '').trim()
    const head = about ? `${name}\n\n${about}\n\nfields\n` : `${name} fields\n`
    return ok(`${head}\n${fieldHelp(fieldsOf(found), locationExtras(deps, config, name))}`)
  }
}

export const COMMANDS: Record<string, Command> = { new: newEntry, validate, schema, skill, help }

export const overview = (config: Config): string => `mint <command> [arguments]

${Object.entries(COMMANDS).map(([name, command]) => `  ${name.padEnd(10)}${command.summary}`).join('\n')}

mint help <command> for the options of one command
mint help <entity> for the fields of one entity: ${entities(config).join(', ')}

--config <path> works with any command; without it mint reads $MINT_DIR/mint.yaml,
then ./mint.yaml, then ~/.mint/mint.yaml`
