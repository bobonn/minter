import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv'
import type { EntitySchema, Given } from './types.ts'

/** ajv errors as lines a person reads, with the wrapper errors of if/then dropped. */
export function messages (errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).flatMap((error) => {
    const field = error.instancePath.replace(/^\//, '')
    switch (error.keyword) {
      case 'required': return [`no key "${String(error.params.missingProperty)}"`]
      case 'additionalProperties': return [`unknown field "${String(error.params.additionalProperty)}"`]
      case 'minLength': return [`"${field}": must not be empty`]
      case 'enum': return [`"${field}": not one of ${(error.params.allowedValues as string[]).join(' | ')}`]
      case 'if': return []
      default: return [`"${field}": ${error.message ?? 'invalid'}`]
    }
  })
}

/** Where a problem with the config sits, as a dotted path. */
const at = (instancePath: string): string => instancePath.replace(/^\//, '').replaceAll('/', '.') || 'config'

export interface Validator {
  /** Problems of one record against one entity schema. */
  entry (schema: EntitySchema, data: Given): string[]
  /** Problems of the config against the metaschema, as `where: what` lines. */
  config (metaschema: object, data: unknown): string[]
  /** Problems of a schema taken as a JSON Schema in its own right. */
  schema (schema: EntitySchema): string[]
}

/** `x-` keywords are ours, not JSON Schema's; declaring them keeps ajv from guessing. */
export function validator (): Validator {
  const ajv = new Ajv({ allErrors: true, strictSchema: false })
  for (const keyword of ['x-content', 'x-location']) ajv.addKeyword(keyword)
  const compiled = new Map<EntitySchema, ValidateFunction>()

  const compile = (schema: EntitySchema): ValidateFunction => {
    const hit = compiled.get(schema)
    if (hit) return hit
    const made = ajv.compile(schema)
    compiled.set(schema, made)
    return made
  }

  return {
    entry (schema, data) {
      const check = compile(schema)
      return check(data) ? [] : messages(check.errors)
    },
    config (metaschema, data) {
      const check = ajv.compile(metaschema)
      if (check(data)) return []
      return (check.errors ?? []).map((error) => `${at(error.instancePath)}: ${error.message ?? 'invalid'}`)
    },
    schema (schema) {
      if (ajv.validateSchema(schema)) return []
      return (ajv.errors ?? []).map((error) => `${at(error.instancePath)}: ${error.message ?? 'invalid'}`)
    }
  }
}
