/** A JSON Schema of one field, plus the annotations mint adds. */
export interface JsonSchema {
  type?: string
  description?: string
  enum?: string[]
  default?: string
  minLength?: number
  minItems?: number
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
  if?: JsonSchema
  then?: JsonSchema
  'x-content'?: boolean
  [keyword: string]: unknown
}

/** A JSON Schema of one entry, plus the annotations mint adds. */
export interface EntitySchema extends JsonSchema {
  allOf?: JsonSchema[]
  /** Path of an entry relative to the project root; may hold `${templates}`. */
  'x-location'?: string
}

export interface Config {
  /** Directory the config was found in; every location is relative to it. */
  root: string
  /** Full path of the config file itself. */
  file: string
  format: string
  schema: Record<string, EntitySchema>
}

/** One field of an entry, as the CLI needs to see it. */
export interface Field {
  name: string
  description: string
  /** `array` takes its flag more than once; anything else is a single string. */
  type?: string
  values?: string[]
  default?: string
  /** Must be filled in, always. */
  required?: boolean
  /** Must be filled in when another field holds one of these values. */
  requiredIf?: Record<string, string[]>
  isContent?: boolean
}

export type Value = string | string[]
export type Given = Record<string, Value>

export interface Problem {
  entity: string
  path: string
  problem: string
}
