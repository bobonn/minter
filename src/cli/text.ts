import type { Field } from '../domain/types.ts'

export type Extra = [flags: string, description: string]

/** Field lines plus any extra flags of the command itself, all aligned to one column. */
export function fieldHelp (fields: Field[], extra: Extra[] = []): string {
  const flags = (field: Field): string => `  --${field.name}`
  const width = Math.max(...fields.map((field) => flags(field).length), ...extra.map(([f]) => f.length + 2)) + 2
  const lines = fields.map((field) => {
    const notes = [
      field.isContent ? 'default argument' : null,
      field.required ? 'required' : null,
      field.requiredIf ? `required for ${Object.values(field.requiredIf).flat().join(', ')}` : null,
      field.type === 'array' ? 'repeatable' : null,
      field.values ? field.values.join(' | ') : null,
      field.default ? (field.default.includes('\n') ? 'has a default' : `default ${field.default}`) : null
    ].filter(Boolean)
    return flags(field).padEnd(width) + field.description + (notes.length ? ` (${notes.join('; ')})` : '')
  })
  return [...lines, ...extra.map(([flag, description]) => `  ${flag}`.padEnd(width) + description)].join('\n')
}

export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`
