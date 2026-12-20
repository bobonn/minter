/** One value of a field: text, a number or a boolean. */
export type Scalar = string | number | boolean

/** A JSON Schema of one field, plus the annotations minter adds. */
export interface JsonSchema {
  type?: string
  description?: string
  enum?: Scalar[]
  default?: Scalar | Scalar[]
  minLength?: number
  maxLength?: number
  pattern?: string
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  minItems?: number
  maxItems?: number
  format?: string
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
  if?: JsonSchema
  then?: JsonSchema
  'x-content'?: boolean
  [keyword: string]: unknown
}

/** A JSON Schema of one entry, plus the annotations minter adds. */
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
  /** `array` takes its flag more than once; the others turn its text into a value. Unset is text. */
  type?: 'array' | Typed
  /** What the items of an `array` are; unset is text. */
  items?: Typed
  values?: string[]
  /** A format of JSON Schema the value, or each item, is written in, such as `date`. */
  format?: string
  default?: Scalar | Scalar[]
  /** Bounds of a number, or of each number of a list. */
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  /** Bounds of the length of a text, or of each text of a list; a length of one says nothing: every value has one. */
  minLength?: number
  maxLength?: number
  /** A regular expression a text, or each text of a list, matches. */
  pattern?: string
  /** Bounds of how many items a list holds; one item says nothing: every list that is there has one. */
  minItems?: number
  maxItems?: number
  /** Must be filled in, always. */
  required?: boolean
  /** Must be filled in when another field holds one of these values. */
  requiredIf?: Record<string, string[]>
  isContent?: boolean
}

/** The types besides text a field may declare, each read from the text of an option. */
export type Typed = 'integer' | 'number' | 'boolean'

export type Value = Scalar | Scalar[]
export type Given = Record<string, Value>

/** A problem of the config: where it is, as a dotted path, and what it is. */
export interface ConfigProblem {
  at: string
  problem: string
}

export interface Problem {
  entity: string
  path: string
  problem: string
}
