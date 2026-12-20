/**
 * What `record` holds under `key` itself. Every object inherits names such as `toString`,
 * `constructor` and `__proto__`; a name a person gives is looked up with this, so it never finds one
 * of those.
 */
export const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined
